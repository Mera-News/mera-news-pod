'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, useApi, usePost } from '@/components/session';
import { inOrder } from './in-order';
import { onChange } from './live';

/** Every reply type, from the pod's own contract. */
export type * from 'mera-news-pod/plugin-api';
/** The routes themselves (`Reads`, `Queries`, `Writes`) and the replies the website's server makes, such as `StatusReply`. */
export type * from '../../src/reply-types';
export { ApiError };

export interface Read<T> {
  /** The newest answer. An answer equal to the last one keeps its identity, and a failed read keeps it too. */
  data: T | null;
  error: ApiError | null;
  /** Nothing to show yet: true until the first answer or failure for this path and body. */
  loading: boolean;
  /** Asks again; settles when that answer is in `data` or `error`. */
  reload(): Promise<void>;
}

/** Reads one of the pod's routes. `null` reads nothing. `live` asks again on every change event. `body` makes it a POST read. */
export function useRead<T>(path: string | null, opts: { live?: boolean; body?: object } = {}): Read<T> {
  const get = useApi();
  const post = usePost();
  const { live = false } = opts;
  const body = opts.body ? JSON.stringify(opts.body) : '';
  const key = `${path}\n${body}`;
  const [kept, setKept] = useState<{ key: string; text: string; data: T | null; error: ApiError | null }>({ key: '', text: '', data: null, error: null });
  const [order] = useState(inOrder);

  const reload = useCallback(async () => {
    if (path === null) return;
    const n = order.ask(key);
    if (n === null) return;
    let data: T | null = null;
    let error: ApiError | null = null;
    try {
      data = await (body ? post<T>(path, JSON.parse(body) as object) : get<T>(path));
    } catch (e) {
      error = e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.');
    }
    if (!order.take(n)) return;
    setKept((old) => {
      const same = old.key === key;
      if (error) return { key, text: same ? old.text : '', data: same ? old.data : null, error };
      const text = JSON.stringify(data);
      if (!same || old.text !== text) return { key, text, data, error };
      return old.error ? { ...old, error } : old;
    });
  }, [path, body, key, get, post, order]);

  useEffect(() => {
    order.open(key);
    void reload();
  }, [order, key, reload]);
  useEffect(() => (live && path !== null ? onChange(() => void reload()) : undefined), [live, path, reload]);

  const mine = path !== null && kept.key === key;
  return { data: mine ? kept.data : null, error: mine ? kept.error : null, loading: path !== null && !mine, reload };
}

/** Sends a change; throws an ApiError whose `message` and `next` the page can show. */
export const useWrite = (): (<T>(path: string, body: object) => Promise<T>) => usePost();
