'use client';

import { useEffect, useRef } from 'react';
import { useRead, type NewsHealth, type Reads, type SourcesReply } from '@/lib/api';
import { everyVisible } from '@/lib/live';

/** Asks again every `ms` while the tab is seen, one question at a time, and once when it is seen again. */
export function useVisibleEvery(ms: number | null, run: () => unknown): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => (ms === null ? undefined : everyVisible(ms, () => latest.current())), [ms]);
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
  // No list is a server that is still starting: ask on, or the page says Checking long after it answers.
  const silent = own && !!read.error;
  useVisibleEvery(!own ? null : silent ? 1000 : fetching ? (long ? 15_000 : 3000) : model ? (long ? 15_000 : 1000) : SLOW, read.reload);
  return { ...read, busy: model || fetching || silent };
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
  // A program that is missing can come by itself.
  const busy = !!server && ((server.inUse && server.state === 'not_downloaded') || server.state === 'downloading' || server.state === 'unpacking' || server.running === 'starting' || !!server.doing);
  useVisibleEvery(busy || sources.busy ? 1000 : SLOW, () => Promise.all([health.reload(), launcher.reload()]));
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
