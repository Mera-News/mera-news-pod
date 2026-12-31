'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, sessionToken, useApi, usePost } from '@/components/session';
import type { ChatAction, ChatMessageView, ChatView, PodServices, Reads, Writes } from './api';
import { readNdjson } from './ndjson';

export type ChatOpen = Parameters<PodServices['chat']['open']>[0];
/** `draft`: the text the box starts with, never sent. */
export type ChatRequest = ChatOpen & { draft?: string };

// One store for the tab: the panel and the button are never mounted together, so what both need lives here.
interface Store {
  /** What the panel is open for; null while it is closed. */
  request: ChatRequest | null;
  /** The last one, to go back to a turn that runs or an answer that waits. */
  last: ChatRequest | null;
  /** The one the pod's conversation is open for: a view that came for another is not drawn. */
  landed: ChatRequest | null;
  view: ChatView | null;
  /** What is typed and not sent: it outlives the panel, never the page. */
  draft: string;
  /** A turn ended with the panel closed and it was not opened since. */
  ready: boolean;
  /** The panel just closed, so focus goes back to the button. */
  refocus: boolean;
}
const EMPTY: Store = { request: null, last: null, landed: null, view: null, draft: '', ready: false, refocus: false };
/** The typed text is kept for this tab, so a page load (an update makes one) brings it back. */
const DRAFT = 'mera-chat-draft';
const keptDraft = () => {
  try {
    return sessionStorage.getItem(DRAFT) ?? '';
  } catch {
    return '';
  }
};
let store: Store = { ...EMPTY, draft: keptDraft() };
const listeners = new Set<() => void>();
const set = (patch: Partial<Store>) => {
  if (patch.draft !== undefined) {
    try {
      if (patch.draft) sessionStorage.setItem(DRAFT, patch.draft);
      else sessionStorage.removeItem(DRAFT);
    } catch {
      // Storage can be blocked; the text then lasts until the page is left.
    }
  }
  store = { ...store, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const useStore = <T>(pick: (s: Store) => T) =>
  useSyncExternalStore(
    subscribe,
    () => pick(store),
    () => pick(EMPTY),
  );

/** Opens the chat panel for this page, article or follow box. */
export const openChat = (request: ChatRequest) =>
  // Another context starts from nothing; the same one keeps what is on screen.
  set({ request, last: request, ready: false, view: request === store.last ? store.view : null });
export const closeChat = () => {
  if (store.request) set({ request: null, refocus: true });
};
/** What the panel is open for, or null. */
export const useChatRequest = () => useStore((s) => s.request);
export const useChatView = () => useStore((s) => s.view);
export const useDraft = () => useStore((s) => s.draft);
export const setDraft = (draft: string) => set({ draft });
/** Puts a text the pod refused back, unless something was typed since. */
export const keepDraft = (draft: string) => store.draft || set({ draft });
export const useAnswerReady = () => useStore((s) => s.ready);
export const lastRequest = () => store.last;
/** For a test: what the panel would draw now. */
export const peek = (): Readonly<Store> => store;
/** True once after the panel closed. */
export function takeRefocus() {
  const was = store.refocus;
  store = { ...store, refocus: false };
  return was;
}
export function takeView(view: ChatView) {
  // Until the open panel's own conversation is there, the pod still tells of the one before.
  if (store.request && store.landed !== store.request) return;
  set({ view, ready: store.ready || (!store.request && !!store.view?.busy && !view.busy) });
}

// Requests whose seed (follow, feedback, note, draft) the pod already took: opening again must not send it twice.
const seeded = new WeakSet<ChatRequest>();
/** The text to start the box with, until the pod has taken the request once. */
export const draftOf = (o: ChatRequest) => (seeded.has(o) ? undefined : o.draft);
function unseeded(o: ChatRequest): ChatRequest {
  if (!seeded.has(o)) return o;
  if ('article' in o) return { article: o.article };
  if ('followStory' in o) return { followStory: true };
  return { page: o.page, ...(o.subject ? { subject: o.subject } : {}) };
}

/** An answer that belongs to one request: dropped once the reader went on to another. */
function takeFor(request: ChatRequest, view: ChatView, opened = false) {
  if ((store.request ?? store.last) !== request) return;
  if (opened) set({ landed: request });
  takeView(view);
}

let opening: Promise<unknown> = Promise.resolve();
/** Opens a conversation once the open before it has ended: the pod holds one, so a slow one must not land on top of a later one. */
export function openIn(request: ChatRequest, ask: () => Promise<ChatView>, wanted: () => boolean): Promise<void> {
  const turn = opening.then(async () => {
    if (wanted()) takeFor(request, await ask(), true);
  });
  opening = turn.catch(() => undefined);
  return turn;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** No line, not even a heartbeat (every 15 s), for this long: the stream is dead. */
const SILENT_MS = 40_000;

/**
 * Follows the pod's chat stream while the tab is seen: a browser allows one address only a few
 * connections, shared by all tabs, so a hidden tab holds none. Returns the function that stops it.
 */
export function followChat(signedOut: () => void, setOffline: (offline: boolean) => void): () => void {
  let ended = false;
  let ctl: AbortController | null = null;
  let kicked = false;
  let changed = () => {};
  // Hidden: let go. Back: start over at once.
  const onVisibility = () => {
    kicked = true;
    ctl?.abort();
    changed();
  };
  document.addEventListener('visibilitychange', onVisibility);
  void (async () => {
    let failures = 0;
    while (!ended) {
      if (document.visibilityState !== 'visible') {
        await new Promise<void>((done) => (changed = done));
        continue;
      }
      kicked = false;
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
          ended = true;
          signedOut();
          return;
        }
        if (!res.ok || !res.body) throw new Error(String(res.status));
        setOffline(false);
        failures = 0;
        for await (const v of readNdjson<ChatView>(res.body, arm)) if (!ended) takeView(v);
      } catch {
        // Dropped, refused or silent: fall through to the retry.
      } finally {
        clearTimeout(watchdog);
      }
      if (!ended && !kicked) {
        setOffline(true);
        await sleep(Math.min(1000 * 2 ** failures++, 15_000));
      }
    }
  })();
  return () => {
    ended = true;
    ctl?.abort();
    changed();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Follows the pod's chat stream while `on`. Returns true while the pod cannot be reached. */
export function useChatStream(on: boolean) {
  const get = useApi();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!on) return;
    setOffline(false);
    // Signed out: a call through the session helper does the same sign-out handling.
    return followChat(() => void get('/api/chat/').catch(() => {}), setOffline);
  }, [on, get]);
  return offline;
}

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

export interface Chat {
  view: ChatView | null;
  offline: boolean;
  /** The last action or open the pod refused. */
  problem: ApiError | null;
  /** Older messages, oldest first; null until the pod said whether there are any. */
  older: ChatMessageView[] | null;
  olderShown: boolean;
  /** Shows the older messages, then loads more of them. */
  showOlder: () => void;
  moreOlder: boolean;
  /** True when the pod took the text. */
  send: (text: string) => Promise<boolean>;
  stop: () => void;
  retry: () => void;
  newChat: () => void;
  /** The refusal, or null when the pod did it. */
  act: (a: ChatAction) => Promise<ApiError | null>;
  reopen: () => void;
}

/** The open conversation. `talk` is false with no AI service: then it is only read. */
export function useChat(request: ChatRequest, talk: boolean): Chat {
  const get = useApi();
  const post = usePost();
  const view = useChatView();
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [older, setOlder] = useState<ChatMessageView[] | null>(null);
  const [olderShown, setOlderShown] = useState(false);
  const [moreOlder, setMoreOlder] = useState(false);
  const cursor = useRef<string | null>(null);
  const loading = useRef(false);
  const offline = useChatStream(talk);

  const call = useCallback(
    async (path: string, body: object) => {
      try {
        takeFor(request, await post<ChatView>(path, body));
        setProblem(null);
        return null;
      } catch (e) {
        const error = asError(e);
        // The card says these itself, or the next view shows what happened.
        if (error.code !== 'card_expired' && error.code !== 'more_failed') setProblem(error);
        return error;
      }
    },
    [post, request],
  );

  // The first page of older messages says whether "View previous messages" shows.
  const loadOlder = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const r = await post<Writes['/api/chat/older/'][1]>('/api/chat/older/', cursor.current ? { before: cursor.current } : {});
      cursor.current = r.cursor;
      setOlder((o) => [...r.messages.filter((m) => !o?.some((x) => x.id === m.id)), ...(o ?? [])]);
      setMoreOlder(r.more);
    } catch (e) {
      setOlder((o) => o ?? []);
      setProblem(asError(e));
    }
    loading.current = false;
  }, [post]);
  const startOver = useCallback(() => {
    cursor.current = null;
    setOlder(null);
    setOlderShown(false);
    void loadOlder();
  }, [loadOlder]);

  useEffect(() => {
    let gone = false;
    setProblem(null);
    void (async () => {
      const ask = async () => {
        if (!talk) return get<Reads['/api/chat/']>('/api/chat/');
        const opened = await post<ChatView>('/api/chat/open/', unseeded(request));
        seeded.add(request);
        return opened;
      };
      await openIn(request, ask, () => !gone).catch((e: unknown) => !gone && setProblem(asError(e)));
      if (!gone) startOver();
    })();
    return () => void (gone = true);
  }, [request, talk, attempt, get, post, startOver]);

  return {
    view,
    offline,
    problem,
    older,
    olderShown,
    moreOlder,
    showOlder: () => {
      if (!olderShown) setOlderShown(true);
      else void loadOlder();
    },
    send: async (text) => {
      try {
        const r = await post<Writes['/api/chat/send/'][1]>('/api/chat/send/', { text });
        takeFor(request, r.view);
        setProblem(null);
        return r.accepted;
      } catch (e) {
        setProblem(asError(e));
        return false;
      }
    },
    stop: () => void call('/api/chat/stop/', {}),
    retry: () => void call('/api/chat/retry/', {}),
    newChat: () => {
      setDraft('');
      void call('/api/chat/new/', {}).then(startOver);
    },
    act: (a) => call('/api/chat/act/', a),
    reopen: () => setAttempt((n) => n + 1),
  };
}
