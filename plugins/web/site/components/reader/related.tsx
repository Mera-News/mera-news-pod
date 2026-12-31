'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '@/components/session';
import { ArticleRow } from '@/components/article/card';
import { Button } from '@/components/ui/button';
import { ChipMenu } from '@/components/ui/chip-menu';
import { More } from '@/components/ui/more';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type ArticleView, type Prefs, type RelatedPage, type RelatedSort } from '@/lib/api';
import { relatedRows } from '@/lib/article';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';

// The rows opened from a related list in this visit, as the app marks them.
const opened = new Set<string>();

interface Found extends RelatedPage {
  busy: boolean;
  failed: boolean;
}
const START: Found = { items: [], cursor: null, restarted: false, subscribed: null, count: null, busy: true, failed: false };

/** "Related coverage": the card's other reports first, then the server's, a page at a time as the reader scrolls. */
export function Related({ id, moreReports, from }: { id: string; moreReports: ArticleView[]; from: string | null }) {
  const get = useApi();
  const post = useWrite();
  const { go } = useAddress();
  const prefs = useRead<Prefs>('/api/prefs/');
  const [chosen, setChosen] = useState<RelatedSort | null>(null);
  // Not asked until the kept order is known, so the list is not fetched twice.
  const sort = chosen ?? prefs.data?.relatedSort ?? (prefs.error ? 'best' : null);
  const [found, setFound] = useState<Found>(START);
  const asked = useRef(0);
  const last = useRef<string | null>(null);

  const load = useCallback(
    (by: RelatedSort, after: string | null) => {
      const n = ++asked.current;
      last.current = after;
      setFound((f) => (after === null ? START : { ...f, busy: true, failed: false }));
      const q = new URLSearchParams({ id, sort: by, ...(after !== null && { after }), ...(from && { from }) });
      get<RelatedPage>(`/api/article/related/?${q}`).then(
        (page) => {
          if (n !== asked.current) return;
          setFound((f) => ({
            ...page,
            items: after === null || page.restarted ? page.items : [...f.items, ...page.items],
            subscribed: page.subscribed ?? f.subscribed,
            count: page.count ?? f.count,
            busy: false,
            failed: false,
          }));
        },
        () => n === asked.current && setFound((f) => ({ ...f, busy: false, failed: true })),
      );
    },
    [get, id, from],
  );
  useEffect(() => {
    if (sort) load(sort, null);
    return () => void asked.current++;
  }, [sort, load]);

  const rows = relatedRows(moreReports, found.items, id, from);
  const { subscribed } = found;
  // With every page here the rows are the count; before that it is the server's own sum.
  const count = found.busy || found.failed ? null : found.cursor === null ? rows.length : found.count;
  const covered = rows.length > 0 || found.busy || found.failed;
  if (!covered && !subscribed) return null;

  const openRow = (a: ArticleView) => {
    if (a.id === from) return go({ article: from, from: null }, { replace: true });
    opened.add(a.id);
    go({ article: a.id, from: id, publication: null, name: null, country: null });
  };
  const resort = (by: RelatedSort) => {
    setChosen(by);
    // The order is kept for every article; the list sorts even when saving it fails.
    void post('/api/prefs/', { relatedSort: by }).catch(() => {});
  };

  return (
    <aside className="flex min-w-0 flex-col gap-3">
      {subscribed && (
        <section>
          <h2 className="text-title text-ink">{t('articleDetail.relatedFromSubscriptions')}</h2>
          <div className="-mx-3">
            <ArticleRow a={subscribed} surface="story" onOpen={() => openRow(subscribed)} />
          </div>
        </section>
      )}
      {covered && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="text-title text-ink">
              {t('articleDetail.relatedArticles')}
              {!!count && <span className="ms-2 font-normal text-ink-3">{number(count)}</span>}
            </h2>
            <ChipMenu<RelatedSort>
              label={t('articleDetail.relatedArticles')}
              value={sort ?? 'best'}
              onChange={resort}
              options={[
                { value: 'best', label: t('relatedSort.relevance') },
                { value: 'newest', label: t('relatedSort.newest') },
                { value: 'oldest', label: t('relatedSort.oldest') },
              ]}
            />
          </div>
          {/* The rows' words start where the heading does. */}
          <div className="-mx-3">
            {rows.map((a) => (
              // The app records an open from related coverage as a detail open, which a story's surface is.
              <ArticleRow key={a.id} a={a} surface="story" label={a.id === from ? t('articleDetail.youCameFromHere') : opened.has(a.id) ? t('feed.opened') : undefined} onOpen={() => openRow(a)} />
            ))}
          </div>
          {found.busy && !rows.length && <RowSkeleton count={3} />}
          {found.failed && !found.items.length ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className="text-body text-ink-2">{t('articleDetail.relatedLoadFailed')}</p>
              <Button variant="outline" size="sm" onClick={() => sort && load(sort, last.current)}>
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            (found.cursor !== null || (found.busy && rows.length > 0)) && <More loading={found.busy} failed={found.failed} onMore={() => sort && !found.busy && load(sort, found.cursor ?? last.current)} />
          )}
        </>
      )}
    </aside>
  );
}
