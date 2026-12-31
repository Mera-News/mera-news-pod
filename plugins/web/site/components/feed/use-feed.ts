'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ApiError, useWrite, type FeedPage, type FeedRow, type FeedSort } from '@/lib/api';
import { onChange } from '@/lib/live';
import { leavers, seenIds, seenLongEnough, type Leaver } from './lines';

const FIRST = 60;
const MOST = 1200;
const AWAY_MS = 5 * 60_000;

// One Feed for the tab: it outlives a visit to Profile, another tab or an article, so the pod's order,
// the scroll place and the cards already drawn come back as they were. A reload starts over.
export const kept = {
  session: null as string | null,
  sort: 'picked' as FeedSort,
  limit: FIRST,
  deepest: null as string | null,
  reset: false,
  page: null as FeedPage | null,
  scroll: 0,
  preview: null as string | null,
};
const onScreen = new Set<string>();

export interface Feed {
  page: FeedPage | null;
  error: ApiError | null;
  gone: Leaver[];
  sort: FeedSort;
  refreshing: boolean;
  /** Goes up each time the order starts over: show it from the top. */
  turn: number;
  refresh(): void;
  setSort(sort: FeedSort): void;
  more(): void;
  retry(): void;
}

export function useFeed(): Feed {
  const post = useWrite();
  const [page, setPage] = useState(kept.page);
  const [error, setError] = useState<ApiError | null>(null);
  const [gone, setGone] = useState<Leaver[]>([]);
  const [sort, setSortState] = useState(kept.sort);
  const [refreshing, setRefreshing] = useState(false);
  const [turn, setTurn] = useState(0);
  const chain = useRef(Promise.resolve());
  const queued = useRef(false);

  // One read at a time and at most one more waiting, which reads what was asked last.
  const ask = useCallback(() => {
    if (queued.current) return chain.current;
    queued.current = true;
    chain.current = chain.current.then(async () => {
      queued.current = false;
      const reset = kept.reset;
      kept.reset = false;
      try {
        const next = await post<FeedPage>('/api/feed/', {
          session: kept.session,
          sort: kept.sort,
          deepest: kept.deepest,
          onScreen: [...onScreen].slice(0, 40),
          limit: kept.limit,
          ...(reset && { reset: true }),
        });
        const before = kept.page?.rows ?? [];
        // An answer with no profile has no session ('' is refused when sent back).
        kept.session = next.session || null;
        kept.page = next;
        if (next.reset) {
          kept.deepest = null;
          kept.scroll = 0;
          setTurn((n) => n + 1);
          setGone([]);
        } else {
          const left = leavers(before, next.rows, onScreen);
          if (left.length) setGone((old) => [...old, ...left]);
        }
        setPage(next);
        setError(null);
      } catch (e) {
        kept.reset ||= reset;
        setError(e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));
      }
    });
    return chain.current;
  }, [post]);

  const restart = useCallback(() => {
    kept.reset = true;
    kept.limit = FIRST;
    return ask();
  }, [ask]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    // A read that fails shows in the bar through the pod's next answer; the list still restarts.
    void post('/api/feed/refresh/', {})
      .catch(() => {})
      .then(restart)
      .finally(() => setRefreshing(false));
  }, [post, restart]);

  useEffect(() => void ask(), [ask]);

  // A card that left has waited 1 s and faded over 150 ms (the list's classes); now it goes.
  useEffect(() => {
    if (!gone.length) return;
    const timer = setTimeout(() => setGone([]), 1150);
    return () => clearTimeout(timer);
  }, [gone]);

  useEffect(() => {
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onChange(() => {
      timer ??= setTimeout(
        () => {
          timer = undefined;
          last = Date.now();
          void ask();
        },
        Math.max(0, last + 2000 - Date.now()),
      );
    });
    let hidden = 0;
    const onVisible = () => {
      if (document.hidden) hidden = Date.now();
      else if (hidden && Date.now() - hidden > AWAY_MS) void restart();
    };
    // The rail's Feed item, clicked again at the top.
    const onRefresh = (e: Event) => (e as CustomEvent).detail === 'feed' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('mera:refresh', onRefresh);
    return () => {
      stop();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('mera:refresh', onRefresh);
    };
  }, [ask, restart, refresh]);

  const running = !!page?.progress;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void ask(), 3000);
    return () => clearInterval(timer);
  }, [running, ask]);

  const setSort = (next: FeedSort) => {
    if (next === kept.sort) return;
    kept.sort = next;
    setSortState(next);
    void restart();
  };
  const more = () => {
    if (kept.limit >= MOST) return;
    kept.limit = Math.min(MOST, kept.limit + FIRST);
    void ask();
  };

  return { page, error, gone, sort, refreshing, turn, refresh, setSort, more, retry: () => void ask() };
}

/** Where a card stands on screen: tells the pod what is shown, how far down the reader got, and what was seen. */
export function useSeen(list: RefObject<HTMLElement | null>, scroller: RefObject<HTMLElement | null>, rows: FeedRow[], onShown?: (keys: ReadonlySet<string>) => void): void {
  const post = useWrite();
  const pending = useRef(new Map<string, number>());
  /** Seen, and off the screen before they were sent. */
  const left = useRef(new Set<string>());
  const sent = useRef(new Set<string>());
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tell = useRef(onShown);
  tell.current = onShown;

  const flush = useCallback(
    (leaving = false) => {
      clearTimeout(timer.current);
      timer.current = undefined;
      const ids = seenIds(pending.current, left.current, Date.now());
      if (ids.length) {
        for (const id of ids) {
          pending.current.delete(id);
          left.current.delete(id);
          sent.current.add(id);
        }
        last.current = Date.now();
        // Not marked this time: they are seen again the next time they pass.
        void post('/api/feed/seen/', { ids }).catch(() => ids.forEach((id) => sent.current.delete(id)));
      }
      if ((pending.current.size || left.current.size) && !leaving) timer.current = setTimeout(flush, Math.max(1500, last.current + 5000 - Date.now()));
    },
    [post],
  );

  useEffect(() => {
    const at = list.current;
    if (!at) return;
    // A card that left the list is never reported as leaving the screen.
    const listed = new Set(rows.map((r) => (r.kind === 'card' ? r.key : '')));
    for (const key of onScreen) if (!listed.has(key)) onScreen.delete(key);
    const order = new Map([...at.querySelectorAll<HTMLElement>('[data-key]')].map((el, i) => [el.dataset.key!, i]));
    const watch = new IntersectionObserver(
      (entries) => {
        // A hidden pane, or a hidden tab, is not being read.
        const read = !document.hidden && !!at.closest('[data-shown]');
        for (const e of entries) {
          const { key, end } = (e.target as HTMLElement).dataset;
          if (key) {
            if (!e.isIntersecting) onScreen.delete(key);
            else {
              onScreen.add(key);
              if ((order.get(key) ?? -1) > (kept.deepest ? (order.get(kept.deepest) ?? -1) : -1)) kept.deepest = key;
            }
          } else if (end) {
            const since = pending.current.get(end);
            if (!e.isIntersecting) {
              pending.current.delete(end);
              if (since !== undefined && seenLongEnough(since, Date.now())) left.current.add(end);
            } else if (read && !sent.current.has(end) && !pending.current.has(end)) pending.current.set(end, Date.now());
          }
        }
        tell.current?.(onScreen);
        if (pending.current.size || left.current.size) timer.current ??= setTimeout(flush, Math.max(1500, last.current + 5000 - Date.now()));
      },
      { root: scroller.current },
    );
    at.querySelectorAll('[data-key], [data-end]').forEach((el) => watch.observe(el));
    return () => watch.disconnect();
  }, [list, scroller, rows, flush, !!onShown]);

  useEffect(
    () => () => {
      flush(true);
      onScreen.clear();
    },
    [flush],
  );
}
