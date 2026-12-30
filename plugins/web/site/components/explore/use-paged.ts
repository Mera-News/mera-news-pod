'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type ArticleView } from '@/lib/api';
import { joined } from './logic';

type Listed = { items: ArticleView[]; cursor: string | null };

export interface Paged<P extends Listed> {
  /** The first page's answer with every row read so far; null until one has come. */
  page: P | null;
  error: ApiError | null;
  busy: boolean;
  moreBusy: boolean;
  moreFailed: boolean;
  more(): void;
  /** Starts again from the top; the rows stay until the answer lands. */
  reload(): Promise<P | null>;
}

interface Kept<P> {
  key: string | null;
  page: P | null;
  error: ApiError | null;
  busy: boolean;
  moreBusy: boolean;
  moreFailed: boolean;
}

/** A list the news server pages. `key` names it (null reads nothing); an answer for an older one is dropped. */
export function usePaged<P extends Listed>(key: string | null, load: (after: string | null) => Promise<P>): Paged<P> {
  const fresh = (k: string | null): Kept<P> => ({ key: k, page: null, error: null, busy: false, moreBusy: false, moreFailed: false });
  const [kept, setKept] = useState<Kept<P>>(() => fresh(null));
  const turn = useRef(0);
  const ask = useRef(load);
  ask.current = load;
  const asking = useRef(false);

  const reload = useCallback(async () => {
    if (key === null) return null;
    const n = ++turn.current;
    // A next page still on its way belongs to the old list.
    asking.current = false;
    setKept((old) => ({ ...(old.key === key ? old : fresh(key)), busy: true, moreBusy: false, moreFailed: false }));
    try {
      const page = await ask.current(null);
      if (n !== turn.current) return null;
      setKept({ ...fresh(key), page });
      return page;
    } catch (e) {
      const error = e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.');
      if (n === turn.current) setKept((old) => ({ ...old, busy: false, error }));
      return null;
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void reload();
    return () => void turn.current++;
  }, [reload]);

  const mine = kept.key === key ? kept : fresh(key);
  const more = () => {
    const after = mine.page?.cursor;
    if (!after || asking.current || mine.busy) return;
    asking.current = true;
    const n = turn.current;
    setKept((old) => ({ ...old, moreBusy: true, moreFailed: false }));
    ask.current(after).then(
      (next) => {
        if (n !== turn.current) return;
        asking.current = false;
        // The same cursor again would be asked for ever while the end of the list is on screen.
        setKept((old) => ({ ...old, moreBusy: false, page: old.page && { ...old.page, items: joined(old.page.items, next.items), cursor: next.cursor === after ? null : next.cursor } }));
      },
      () => {
        if (n !== turn.current) return;
        asking.current = false;
        setKept((old) => ({ ...old, moreBusy: false, moreFailed: true }));
      },
    );
  };
  const reading = key !== null && kept.key !== key;
  return { page: mine.page, error: mine.error, busy: mine.busy || reading, moreBusy: mine.moreBusy, moreFailed: mine.moreFailed, more, reload };
}
