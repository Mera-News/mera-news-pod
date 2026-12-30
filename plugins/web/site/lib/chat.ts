'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, sessionToken, useApi, usePost } from '@/components/session';
import type { ChatAct, ChatMessageView, ChatOlder, ChatOpen, ChatSent, ChatView } from './chat-types';
import { readNdjson } from './ndjson';

// Which chat the panel shows: null while it is closed. A tiny store so any component can open it.
let request: ChatOpen | null = null;
const listeners = new Set<() => void>();
const set = (next: ChatOpen | null) => {
  request = next;
  listeners.forEach((l) => l());
};

/** Opens the chat panel for this page, article or follow box. */
export const openChat = (open: ChatOpen & { draft?: string }) => set(open);
/** Closes the panel and tells the page (an article's Following state may have changed). */
export const closeChat = () => {
  if (request === null) return;
  set(null);
  window.dispatchEvent(new Event('mera:chat-closed'));
};
/** What the panel is open for, or null. */
export const useChatRequest = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => request,
    () => null,
  );

// Requests whose seed (follow, feedback, note, draft) the pod already took: a remount opens the same chat without it.
const seeded = new WeakSet<ChatOpen>();
const unseeded = (o: ChatOpen): ChatOpen => (seeded.has(o) ? ('article' in o ? { article: o.article } : 'followStory' in o ? { followStory: true } : { page: o.page, ...(o.subject ? { subject: o.subject } : {}) }) : o);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** No line, not even a heartbeat (every 15 s), for this long: the stream is dead. */
const SILENT_MS = 40_000;

/** Cards that changed the profile: a saved fact, a removal or an update. */
const profileChanges = (v: ChatView) =>
  v.messages.flatMap((m) => m.cards).flatMap((c) =>
    c.kind === 'factChange' || (c.kind === 'facts' && c.status === 'saved') || (c.kind === 'delete' && c.status === 'removed') || (c.kind === 'follow' && c.status === 'addedToProfile') ? [c.id] : [],
  );
const doneFollows = (v: ChatView) => v.messages.flatMap((m) => m.cards).flatMap((c) => (c.kind === 'follow' && (c.status === 'followed' || c.status === 'addedToProfile') ? [c.id] : []));

export interface ChatState {
  view: ChatView | null;
  /** Messages loaded by View previous messages, oldest first, shown before the view's own. */
  earlier: ChatMessageView[];
  /** False once the pod has no older messages to give. */
  more: boolean;
  /** The pod cannot be reached; the stream keeps retrying. */
  offline: boolean;
  /** The last action or open the pod refused. */
  problem: ApiError | null;
  /** True when the pod took the text. */
  send: (text: string) => Promise<boolean>;
  stop: () => void;
  retry: () => void;
  newChat: () => void;
  older: () => void;
  /** False when the pod refused, so the card can be pressed again. */
  act: (a: ChatAct) => Promise<boolean>;
  reopen: () => void;
}

/** The live conversation: opens it, follows the pod's stream, and sends the person's actions. */
export function useChat(open: ChatOpen | null): ChatState {
  const post = usePost();
  const get = useApi();
  const [view, setView] = useState<ChatView | null>(null);
  const [offline, setOffline] = useState(false);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [earlier, setEarlier] = useState<ChatMessageView[]>([]);
  const [more, setMore] = useState(true);
  const cursor = useRef<string | null>(null);
  const done = useRef<Set<string> | null>(null);
  const changes = useRef<Set<string> | null>(null);
  const loadingOlder = useRef(false);

  const take = useCallback((v: ChatView) => {
    const now = doneFollows(v);
    // A follow card that just turned done: the article's Following state is stale.
    if (done.current && now.some((id) => !done.current!.has(id))) window.dispatchEvent(new Event('mera:chat-closed'));
    done.current = new Set(now);
    const changed = profileChanges(v);
    // A fact saved or removed in chat: the Feed's lanes and the profile are stale.
    if (changes.current && changed.some((id) => !changes.current!.has(id))) window.dispatchEvent(new Event('mera:profile-changed'));
    changes.current = new Set(changed);
    setView(v);
  }, []);

  const call = useCallback(
    async (path: string, body: object = {}) => {
      try {
        take(await post<ChatView>(path, body));
        setProblem(null);
        return true;
      } catch (e) {
        setProblem(e instanceof ApiError ? e : new ApiError('Mera could not do that.', 'Try again.'));
        return false;
      }
    },
    [post, take],
  );

  const resetOlder = () => {
    setEarlier([]);
    setMore(true);
    cursor.current = null;
  };

  useEffect(() => {
    if (!open) return;
    done.current = null;
    setView(null);
    setProblem(null);
    resetOlder();
    void call('/api/chat/open/', unseeded(open)).then((ok) => ok && seeded.add(open));
  }, [open, attempt, call]);

  useEffect(() => {
    if (!open) return;
    let ended = false;
    let ctl: AbortController | null = null;
    let kicked = false;
    // A tab coming back to the front may have a dead connection: start over at once.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      kicked = true;
      ctl?.abort();
    };
    document.addEventListener('visibilitychange', onVisible);
    void (async () => {
      let failures = 0;
      while (!ended) {
        ctl = new AbortController();
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        const arm = () => {
          clearTimeout(watchdog);
          watchdog = setTimeout(() => ctl?.abort(), SILENT_MS);
        };
        try {
          arm();
          const res = await fetch('/api/chat/stream/', { headers: { authorization: `Bearer ${sessionToken() ?? ''}` }, signal: ctl.signal });
          if (res.status === 401) {
            // Signed out: a call through the session helper does the same sign-out handling.
            ended = true;
            void get('/api/chat/').catch(() => {});
            return;
          }
          if (!res.ok || !res.body) throw new Error(String(res.status));
          setOffline(false);
          failures = 0;
          for await (const v of readNdjson<ChatView>(res.body, arm)) take(v);
        } catch {
          // Dropped, refused or silent: fall through to the retry.
        } finally {
          clearTimeout(watchdog);
        }
        if (ended) return;
        if (kicked) kicked = false;
        else {
          setOffline(true);
          await sleep(Math.min(1000 * 2 ** failures++, 15_000));
        }
      }
    })();
    return () => {
      ended = true;
      ctl?.abort();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [open, attempt, take, get]);

  return {
    view,
    earlier,
    more,
    offline,
    problem,
    send: async (text) => {
      try {
        const r = await post<ChatSent>('/api/chat/send/', { text });
        take(r.view);
        setProblem(null);
        return r.accepted;
      } catch (e) {
        setProblem(e instanceof ApiError ? e : new ApiError('Mera could not do that.', 'Try again.'));
        return false;
      }
    },
    stop: () => void call('/api/chat/stop/'),
    retry: () => void call('/api/chat/retry/'),
    newChat: () => {
      resetOlder();
      void call('/api/chat/new/');
    },
    older: () => {
      if (loadingOlder.current) return;
      loadingOlder.current = true;
      void post<ChatOlder>('/api/chat/older/', cursor.current ? { before: cursor.current } : {})
        .then(
          (r) => {
            cursor.current = r.cursor;
            setEarlier((e) => {
              const ids = new Set(e.map((m) => m.id));
              return [...r.messages.filter((m) => !ids.has(m.id)), ...e];
            });
            setMore(r.more);
            setProblem(null);
          },
          (e) => setProblem(e instanceof ApiError ? e : new ApiError('Mera could not do that.', 'Try again.')),
        )
        .finally(() => (loadingOlder.current = false));
    },
    act: (a) => call('/api/chat/act/', a),
    reopen: () => setAttempt((n) => n + 1),
  };
}
