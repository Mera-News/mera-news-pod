'use client';

import { useEffect, useRef, useState } from 'react';
import { useApi, useConnection } from '@/components/session';
import { cn } from '@/lib/utils';

export interface LocalFeed {
  id: string;
  url: string;
  name: string;
  status: string;
  reason: string | null;
  lastSuccessAt: string | null;
  articles: number;
}

export interface SourcesReply {
  feeds: LocalFeed[];
  status: {
    articles: number;
    ingest: { feedsTotal: number; feedsDone: number; articlesNew: number } | null;
    model: { state: string; doneBytes: number; totalBytes: number | null; message: string | null };
  };
}

const mb = (bytes: number) => Math.round(bytes / 1_000_000);

/** What the store is doing now, as one line, or null when it is idle. */
export function progressLine(s: SourcesReply['status']): string | null {
  const m = s.model;
  if (m.state === 'downloading') return m.totalBytes ? `Downloading reading model ${mb(m.doneBytes)} of ${mb(m.totalBytes)} MB` : 'Downloading reading model';
  if (m.state === 'loading') return 'Loading reading model';
  if (m.state === 'failed') return `The reading model did not load.${m.message ? ` ${m.message}` : ''}`;
  if (s.ingest) return `Read ${s.ingest.feedsDone} of ${s.ingest.feedsTotal} sources, ${s.ingest.articlesNew.toLocaleString('en')} stories`;
  return null;
}

/**
 * Polls the own-sources store every 3 s while its model is not ready or a read is under way, and stops when done.
 * `nonce` restarts the polling after a change; `onData` gets every answer. Renders nothing when the news is not from this computer.
 */
export function SourceProgress({ onData, nonce = 0, className }: { onData?: (d: SourcesReply) => void; nonce?: number; className?: string }) {
  const c = useConnection();
  const get = useApi();
  const own = c.kind === 'ready' && /^127\.0\.0\.1:\d{1,5}$/.test(c.status.dataServer.host);
  const [line, setLine] = useState<string | null>(null);
  const sink = useRef(onData);
  sink.current = onData;

  useEffect(() => {
    if (!own) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const d = await get<SourcesReply>('/api/sources/');
        if (!live) return;
        sink.current?.(d);
        setLine(progressLine(d.status));
        // A failed model never becomes ready on its own; the line stays and the poll stops.
        const m = d.status.model.state;
        if (m === 'failed' || (m === 'ready' && !d.status.ingest)) return;
      } catch {
        // The store may be restarting: ask again.
      }
      if (live) timer = setTimeout(() => void tick(), 3000);
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [own, get, nonce]);

  if (!own || !line) return null;
  return (
    <p role="status" aria-live="polite" className={cn('text-pretty text-muted-foreground tabular-nums', className)}>
      {line}
    </p>
  );
}
