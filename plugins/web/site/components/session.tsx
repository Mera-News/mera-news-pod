'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** The part of the pod's status this site reads. */
export interface Status {
  reading: 'on' | 'pausing' | 'paused';
  everyMinutes: number;
  readingNow: boolean;
  lastRunAt: string | null;
  nextReadAt: string | null;
  counts: { facts: number; topics: number; topicsPending: number; picks: number };
  problems: { code: string; who: 'assistant' | 'person'; fix: string }[];
  /** `model` serves chat and topics, `relevanceModel` rates articles; `reasons` is false while no reason is written for a pick. */
  ai: { host: string; model: string; relevanceModel: string; reasons: boolean } | null;
  dataServer: { host: string };
  /** Present while the first-run setup is unfinished. */
  firstRun?: { step: string; /** An AI agent is connected, and it does the picking. */ agent?: true };
}

export type Connection =
  | { kind: 'connecting' }
  | { kind: 'no-link' }
  | { kind: 'link-refused' }
  | { kind: 'ended' }
  | { kind: 'offline' }
  | { kind: 'unavailable' }
  | { kind: 'restarting' }
  | { kind: 'restart-failed' }
  | { kind: 'ready'; status: Status };

// In localStorage, so every tab of this browser shares it. The pod keeps a session across restarts until 30 days unused, 20 newer sessions, or Sign out.
const KEY = 'mera-news-session';

const stored = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch {
      // Storage can be blocked; the session then lasts until the page is left.
    }
  },
};

const failed = (status: number): Connection => (status === 503 ? { kind: 'unavailable' } : { kind: 'offline' });

/** Swaps the one-time code from the address for a session, then reads the pod's status. */
async function connect(session: string | null): Promise<{ session: string | null; next: Connection }> {
  const code = /^#c=([\w.-]+)$/.exec(location.hash)?.[1];
  if (code) {
    // The code is spent either way: keep it out of the history and of anything copied from the address bar.
    history.replaceState(null, '', location.pathname + location.search);
    let res: Response;
    try {
      res = await fetch('/api/session/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
    } catch {
      return { session, next: { kind: 'offline' } };
    }
    if (res.status === 401) return { session, next: session ? await readStatus(session) : { kind: 'link-refused' } };
    if (!res.ok) return { session, next: failed(res.status) };
    session = ((await res.json()) as { session: string }).session;
  }
  if (!session) return { session, next: { kind: 'no-link' } };
  return { session, next: await readStatus(session) };
}

async function readStatus(session: string): Promise<Connection> {
  let res: Response;
  try {
    res = await fetch('/api/status/', { headers: { authorization: `Bearer ${session}` } });
  } catch {
    return { kind: 'offline' };
  }
  if (res.status === 401) return { kind: 'ended' };
  if (!res.ok) return failed(res.status);
  return { kind: 'ready', status: (await res.json()) as Status };
}

const Context = createContext<Connection>({ kind: 'connecting' });
export const useConnection = () => useContext(Context);
const RestartContext = createContext<() => void>(() => undefined);
/** Call after a change that restarts the pod: the page waits for it, then goes back to ready. */
export const useRestarting = () => useContext(RestartContext);

/** A request the pod could not answer, in words the page can show: what happened and what to do. */
export class ApiError extends Error {
  constructor(
    message: string,
    public next: string,
    /** The pod's own code, such as `unknown_article`; absent when no answer came. */
    public code?: string,
  ) {
    super(message);
  }
}

/** The body of an answer, or an ApiError that says why there is none. `null` is an answer: some routes have nothing to tell. */
export async function replyOf(res: Response): Promise<unknown> {
  const reply = (await res.json().catch(() => undefined)) as { error?: unknown; message?: unknown; next?: unknown } | null | undefined;
  if (res.status === 400 && typeof reply?.message === 'string' && typeof reply.next === 'string') throw new ApiError(reply.message, reply.next, typeof reply.error === 'string' ? reply.error : undefined);
  if (!res.ok || reply === undefined) throw new ApiError('Mera News could not answer.', 'Try again in a minute.');
  return reply;
}

/** The session's token, for a request the helpers below cannot make (a streamed body). */
export const sessionToken = () => stored.get();

type Get = <T>(path: string) => Promise<T>;
type Post = <T>(path: string, body: object) => Promise<T>;
const notConnected = () => Promise.reject(new ApiError('Not connected.', 'Reload the page.'));
const ApiContext = createContext<{ get: Get; post: Post }>({ get: notConnected, post: notConnected });
/** Reads one of the pod's JSON routes with this tab's session. */
export const useApi = () => useContext(ApiContext).get;
/** Sends a change to one of the pod's JSON routes with this tab's session. */
export const usePost = () => useContext(ApiContext).post;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<Connection>({ kind: 'connecting' });

  const refresh = useCallback(async () => {
    const { session, next } = await connect(stored.get());
    stored.set(next.kind === 'ended' ? null : session);
    setConnection(next);
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => document.visibilityState === 'visible' && void refresh();
    // A new link pasted into this tab changes only the hash.
    const onHash = () => /^#c=/.test(location.hash) && void refresh();
    // Signing out in one tab removes the session from storage; the others follow.
    const onStorage = (e: StorageEvent) => e.key === KEY && void refresh();
    // A fact saved or removed in Mera's chat changes the counts every page reads.
    const onProfile = () => void refresh();
    window.addEventListener('mera:profile-changed', onProfile);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('mera:profile-changed', onProfile);
    };
  }, [refresh]);

  const restarting = useCallback(() => {
    setConnection({ kind: 'restarting' });
    const until = Date.now() + 120_000;
    const poll = async () => {
      const session = stored.get();
      const next = session ? await readStatus(session) : { kind: 'offline' as const };
      if (next.kind === 'ready' || next.kind === 'ended') return setConnection(next);
      if (Date.now() >= until) return setConnection({ kind: 'restart-failed' });
      setTimeout(() => void poll(), 1000);
    };
    setTimeout(() => void poll(), 1000);
  }, []);

  const call = useCallback(async (path: string, body?: object) => {
    let res: Response;
    try {
      const auth = { authorization: `Bearer ${stored.get() ?? ''}` };
      res = await fetch(path, body ? { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers: auth });
    } catch {
      throw new ApiError('Mera News is not running.', 'Open your AI app, or start your pod, then try again.');
    }
    if (res.status === 401) {
      stored.set(null);
      setConnection({ kind: 'ended' });
      throw new ApiError('This page needs a new link.', 'Open Mera News from its icon, or ask your assistant to open it.');
    }
    return (await replyOf(res)) as never;
  }, []);
  const api = useMemo(() => ({ get: ((path) => call(path)) as Get, post: ((path, body) => call(path, body)) as Post }), [call]);

  return (
    <Context.Provider value={connection}>
      <RestartContext.Provider value={restarting}>
        <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
      </RestartContext.Provider>
    </Context.Provider>
  );
}
