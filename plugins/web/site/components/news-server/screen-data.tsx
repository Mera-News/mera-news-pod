'use client';

import { useEffect, useRef } from 'react';
import { useRead, type NewsHealth, type Reads, type SourcesReply } from '@/lib/api';

/** Asks again every `ms` while the tab is seen, and once when it is seen again. */
export function useVisibleEvery(ms: number | null, run: () => unknown): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (ms === null) return;
    const tick = () => void (document.hidden || latest.current());
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms]);
}

const SLOW = 30_000;
/** A list of more than this is asked for less often: it is large. */
export const LONG_LIST = 240;

/** The publications of the news server on this computer, asked more often while something is under way. `null` path: any other server. */
export function useSources(own: boolean) {
  const read = useRead<SourcesReply>(own ? '/api/sources/' : null);
  const status = read.data?.status;
  const long = (read.data?.feeds.length ?? 0) > LONG_LIST;
  const model = !!status && ['downloading', 'loading'].includes(status.model.state);
  const fetching = !!status && (status.fetching || !!status.ingest);
  useVisibleEvery(!own ? null : fetching ? (long ? 15_000 : 3000) : model ? (long ? 15_000 : 1000) : SLOW, read.reload);
  return { ...read, busy: model || fetching };
}

/** Everything the News server screen draws from. It keeps itself up to date. */
export function useNewsServer() {
  const health = useRead<NewsHealth>('/api/news-health/');
  const launcher = useRead<Reads['/api/news-server/']>('/api/news-server/');
  const source = useRead<Reads['/api/news-source/']>('/api/news-source/');
  const own = health.data?.kind === 'own';
  // shortcut: this pane and the publications pane each ask for the list, give them one reader if a list of thousands is slow.
  const sources = useSources(own);
  const server = launcher.data?.supervised ? launcher.data : null;
  const busy = !!server && (server.state === 'downloading' || server.state === 'unpacking' || server.running === 'starting' || !!server.doing);
  useVisibleEvery(busy || sources.busy ? 1000 : SLOW, () => {
    void health.reload();
    void launcher.reload();
  });
  const reload = async () => {
    await Promise.all([health.reload(), launcher.reload(), source.reload(), ...(own ? [sources.reload()] : [])]);
  };
  return {
    health: health.data,
    server,
    source: source.data,
    // A refused list is not the last one it gave.
    sources: sources.error ? null : sources.data,
    error: health.error,
    /** Until every first answer is in, so no state shows and is then taken back. */
    loading: health.loading || launcher.loading || source.loading || (own && sources.loading),
    reload,
  };
}
