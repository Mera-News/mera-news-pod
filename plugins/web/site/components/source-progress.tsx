'use client';

import { useEffect, useRef, useState } from 'react';
import { useApi, useConnection } from '@/components/session';
import type { Reads, SourcesReply } from '@/lib/api';
import { useRead } from '@/lib/api';
import { awaitFirstStories } from '@/lib/first-read';

/** `undefined` until the pod has said which news server the news comes from. */
function useKind(): Reads['/api/news-source/']['kind'] | null | undefined {
  const ready = useConnection().kind === 'ready';
  const { data, loading } = useRead<Reads['/api/news-source/']>(ready ? '/api/news-source/' : null);
  return !ready || loading ? undefined : (data?.kind ?? null);
}

/** True when the news comes from the news server on this computer, which groups no reports. */
export const useOwnSources = (): boolean => useKind() === 'own';

const NOT_WAITING = { reading: false };

/**
 * While the news server on this computer fetches for the first time, asks an empty `list` again until it
 * has stories, and any list once more at the end. `count` is how many stories show, null before the first
 * answer; `of` names the list, so another one starts anew. For an empty list, null until it is known
 * whether a fetch is under way.
 */
export function useFirstRead(count: number | null, of: string | null, list: () => Promise<(() => void) | null>): { reading: boolean } | null {
  const kind = useKind();
  const own = kind === 'own';
  const loaded = own && count !== null;
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    if (loaded) setSince(of);
  }, [loaded, of]);
  const waits = since !== null && since === of;
  const get = useApi();
  const [first, setFirst] = useState<{ reading: boolean } | null>(null);
  const again = useRef(list);
  again.current = list;
  const shown = useRef(false);
  shown.current = !!count;
  // Publications added from an empty page start the wait again.
  const [added, setAdded] = useState(0);
  useEffect(() => {
    const more = () => setAdded((n) => n + 1);
    window.addEventListener('mera:publications', more);
    return () => window.removeEventListener('mera:publications', more);
  }, []);

  useEffect(() => {
    if (!waits) return;
    setFirst(null);
    return awaitFirstStories({
      sources: () => get<SourcesReply>('/api/sources/'),
      list: () => again.current(),
      onState: (reading) => setFirst({ reading }),
      shown: shown.current,
      page: document,
    });
  }, [waits, get, added]);

  if (count !== 0) return NOT_WAITING;
  return kind === undefined ? null : own ? first : NOT_WAITING;
}
