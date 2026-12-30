'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { useRead, useWrite, type NewsHealth, type PublicationList } from '@/lib/api';
import { countryName, inSentence, number } from '@/lib/format';
import { firstReadPending } from '@/lib/first-read';
import { t } from '@/lib/i18n';
import { first20, sets } from '@/lib/publications';
import { useSources, useVisibleEvery } from './screen-data';
import { ago, problemText, serverName } from './screen-words';

export interface NewsSign {
  text: string;
  /** No new news arrives because of it: the Settings item gets its dot. */
  alert: boolean;
  action: { label: string; href?: string; run?: () => Promise<void> } | null;
}

const SERVER = '/settings/?page=server';

/** What the Feed's bar and the Settings item say about the news server; null when there is nothing to say. */
export function useNewsSign(): NewsSign | null {
  const { data: health, reload } = useRead<NewsHealth>('/api/news-health/');
  useVisibleEvery(60_000, reload);
  const post = useWrite();
  // The fetch that was asked for: its line goes until a newer fetch has ended.
  const [asked, setAsked] = useState<string | null>(null);
  if (!health) return null;

  const stops = health.problems.find((p) => p.stops);
  if (stops) return { text: problemText(health, stops), alert: true, action: { label: t('web.newsServer.sign.open'), href: SERVER } };

  const line = (text: string, action: NonNullable<NewsSign['action']>): NewsSign => ({ text, alert: false, action });
  const run = (route: string, after?: () => void) => async () => {
    await post(route, {});
    after?.();
    await reload();
  };
  const found = (code: NewsHealth['problems'][number]['code']) => health.problems.find((p) => p.code === code);
  const fetched = health.own?.lastFetch?.endedAt ?? null;
  const fetch = (at: string) =>
    asked === at
      ? null
      : line(t('web.newsServer.sign.lastFetch', { ago: ago(at) }), { label: t('web.newsServer.sign.fetchNow'), run: run('/api/sources/fetch/', () => setAsked(at)) });

  const late = found('late');
  if (late) return fetch(String(late.vars.at));
  const stale = found('stale');
  if (stale) return line(t('web.newsServer.sign.stale', { name: serverName(health), ago: ago(String(stale.vars.at)) }), { label: t('web.newsServer.sign.open'), href: SERVER });
  const unread = found('not_read');
  if (unread) {
    if (health.read?.paused) return line(t('web.newsServer.sign.paused'), { label: t('web.newsServer.sign.openReading'), href: '/settings/?page=reading' });
    const at = String(unread.vars.at);
    return line(at ? t('web.newsServer.sign.notRead', { ago: ago(at) }) : t('web.newsServer.sign.notReadYet'), { label: t('web.newsServer.sign.readNow'), run: run('/api/reading/now/') });
  }
  // "Only when you ask": without this line nobody would know why the Feed stands still.
  return health.kind === 'own' && health.everyMinutes === null && fetched ? fetch(fetched) : null;
}

/**
 * On a page that has no stories yet: the problem that stops news, or "Fetching your first news: 12 of 20
 * publications"; else nothing.
 */
export function FirstFetchLine(): ReactNode {
  const sign = useNewsSign();
  const sources = useSources(useOwnSources());
  const data = sources.data;
  const ingest = data && firstReadPending(data) ? data.status.ingest : null;
  if (sign?.alert)
    return (
      <p role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-6 py-3 text-center text-body text-ink-2">
        {sign.text}
        {sign.action?.href && (
          <Link href={sign.action.href} className="font-semibold text-ink underline">
            {sign.action.label}
          </Link>
        )}
      </p>
    );
  if (!ingest) return null;
  return (
    <p role="status" className="px-6 py-3 text-center text-body text-ink-2 tabular-nums">
      {t('web.newsServer.sign.firstFetch', { done: number(ingest.feedsDone), count: ingest.feedsTotal, formatted: number(ingest.feedsTotal) })}
    </p>
  );
}

/** "Your news server has no publications from Portugal." with "Add 20"; nothing when it has some, or is not on this computer. */
export function MissingPublications({ alpha3 }: { alpha3: string }): ReactNode {
  const own = useOwnSources();
  const sources = useSources(own);
  const list = useRead<PublicationList>(own ? '/api/sources/list/' : null).data;
  const post = useWrite();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feeds = sources.error ? null : sources.data?.feeds;
  if (!alpha3 || !feeds || !list?.id || feeds.some((f) => f.countryCode === alpha3)) return null;
  const set = sets(list, 'country').find((s) => s.code === alpha3);
  const rows = set ? first20(list, set, [alpha3]) : [];
  if (!rows.length) return null;
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await post('/api/sources/change/', { list: list.id, add: rows });
      // A change fetches nothing by itself.
      await post('/api/sources/fetch/', {});
      await sources.reload();
      // An empty list waits for them.
      window.dispatchEvent(new Event('mera:publications'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.tryAgain'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-4 text-center">
      <p className="text-body text-ink-2">{t('web.newsServer.sign.missing', { country: inSentence(countryName(alpha3)) })}</p>
      <Button variant="outline" size="sm" busy={busy} onClick={() => void add()}>
        {t('web.newsServer.sign.add', { count: rows.length })}
      </Button>
      {error && (
        <p role="alert" className="text-small text-negative">
          {error}
        </p>
      )}
    </div>
  );
}
