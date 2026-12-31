'use client';

// The publication page: who it is, what the person can do about it, then its news and their own visits.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArticleRow } from '@/components/article/card';
import { usePaged } from '@/components/explore/use-paged';
import { Spinner } from '@/components/motion/hex-ring';
import { useApi } from '@/components/session';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { IconButton } from '@/components/ui/icon-button';
import { More } from '@/components/ui/more';
import { PillSwitch } from '@/components/ui/pill-switch';
import { LineSkeleton, RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, type ArticleView, type Page, type PublicationPage, type Visit } from '@/lib/api';
import { day } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { Header } from './header';
import { Preference } from './preference';

export interface PublicationPaneProps {
  /** Set when the pane was reached from inside the reader. */
  onBack?: () => void;
}

/** The publication the address names (`publication`, or `name` and `country`, and `pub`). */
export function PublicationPane({ onBack }: PublicationPaneProps): ReactNode {
  const { get } = useAddress();
  const id = get('publication');
  const name = get('name') ?? '';
  const country = get('country');
  // Another publication starts anew.
  return <Publication key={id ?? `${name}\n${country}`} id={id} name={name} country={country} onBack={onBack} />;
}

type Pill = 'latest' | 'headlines' | 'history';

function Publication({ id, name, country, onBack }: { id: string | null; name: string; country: string | null; onBack?: () => void }) {
  const { get, go } = useAddress();
  const ask = useApi();
  const setup = useSetup();
  const { scroller } = usePane();
  useEffect(() => void scroller.current?.scrollTo(0, 0), [scroller]);

  const which: Record<string, string> = id ? { id } : { name, ...(country && { country }) };
  const { data: page, error, reload } = useRead<PublicationPage>(`/api/publication/?${new URLSearchParams(which)}`);
  const publisher = page?.publisherId ?? null;

  // Headlines goes once a list says the server does not order.
  const sortable = useRef(true);
  const asked = (get('pub') as Pill) || 'latest';
  const pill: Pill = page && !publisher ? 'history' : asked === 'headlines' && !sortable.current ? 'latest' : asked;
  const list = usePaged<Page<ArticleView> & { sortable: boolean }>(publisher && pill !== 'history' ? `${publisher} ${pill}` : null, (after) =>
    ask(`/api/publication/articles/?${new URLSearchParams({ id: publisher!, sort: pill, ...(after !== null && { after }) })}`),
  );
  if (list.page) sortable.current = list.page.sortable;
  const history = useRead<{ visits: Visit[] }>(
    page && pill === 'history'
      ? `/api/publication/history/?${new URLSearchParams({ name: page.name, ...(publisher && { id: publisher }), ...(page.country && { country: page.country }) })}`
      : null,
  );

  const article = get('article');
  const open = (a: ArticleView) => {
    if (!setup.blocked('article')) go({ article: a.id, from: null, publication: null, name: null, country: null, pub: null });
  };
  const refresh = () => {
    void reload();
    if (pill === 'history') void history.reload();
    else void list.reload();
  };

  const header = <PaneHeader onBack={onBack} end={<IconButton icon="refresh" label={t('floatingChat.requestUnblock.refreshButton')} onClick={refresh} />} />;
  const failed = (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-body">
      <span className="min-w-0 flex-1">{t('publicationPage.loadError')}</span>
      <Button variant="outline" size="sm" onClick={() => void reload()}>
        {t('common.retry')}
      </Button>
    </div>
  );

  if (!page)
    return (
      <>
        {header}
        <div className="flex flex-col gap-3 px-4 md:px-5">
          {error ? (
            failed
          ) : (
            <>
              {name && <h2 data-pane-title tabIndex={-1} className="text-page outline-none">{name}</h2>}
              <LineSkeleton />
              <LineSkeleton className="w-1/3" />
            </>
          )}
        </div>
      </>
    );

  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const options: { value: Pill; label: string }[] = [
    ...(publisher ? [{ value: 'latest' as const, label: t('publicationPage.latest') }] : []),
    ...(publisher && sortable.current ? [{ value: 'headlines' as const, label: t('sources.topHeadlines') }] : []),
    { value: 'history' as const, label: t('publicationPage.history') },
  ];

  return (
    <>
      {header}
      <div className="@container">
        {/* From 880 px of content: who it is at the start, its news beside it. */}
        <div className="flex flex-col gap-6 px-4 md:px-5 @min-[880px]:grid @min-[880px]:grid-cols-[320px_minmax(0,1fr)] @min-[880px]:items-start @min-[880px]:gap-8">
          <div className="flex min-w-0 flex-col gap-5">
            <Header page={page} />
            <Preference page={page} reload={reload}>
              {offline ? (
                <p className="text-body text-ink-3">{t('publicationPage.offlineHint')}</p>
              ) : page.failed ? (
                failed
              ) : (
                !page.known && <p className="text-body text-ink-3">{t('publicationPage.notFound')}</p>
              )}
            </Preference>
          </div>
          <div className="min-w-0 max-w-[720px] border-t border-line pt-4 @min-[880px]:border-0 @min-[880px]:pt-0">
            <PillSwitch<Pill> label={page.shownName} value={pill} options={options} onChange={(next) => go({ pub: next === 'latest' ? null : next }, { replace: true })} />
            <div className="mt-3">
              {pill === 'history' ? (
                <>
                  <p className="text-small text-ink-3">{t('publicationPage.visitsLabel')}</p>
                  {history.error && !history.data ? (
                    <Retry title={t('publicationPage.newsLoadError')} onRetry={() => void history.reload()} />
                  ) : !history.data ? (
                    <Spinner label={t('common.loading')} className="p-6" />
                  ) : !history.data.visits.length ? (
                    <p className="py-6 text-body text-ink-3">{t('publicationPage.historyEmpty')}</p>
                  ) : (
                    <div className="-mx-3">
                      {history.data.visits.map((v) => (
                        <ArticleRow key={`${v.article.id} ${v.at}`} a={v.article} surface="explore" showPublication={false} label={openedOn(v.at)} selected={article === v.article.id} onOpen={() => open(v.article)} />
                      ))}
                    </div>
                  )}
                </>
              ) : !list.page ? (
                list.error ? <Retry title={t('publicationPage.newsLoadError')} onRetry={() => void list.reload()} /> : <RowSkeleton count={5} />
              ) : !list.page.items.length ? (
                <Empty icon="article" title={t(pill === 'headlines' ? 'publicationPage.noTopHeadlines' : 'publicationPage.noLatest')} />
              ) : (
                <div className="-mx-3">
                  {list.page.items.map((a) => (
                    <ArticleRow key={a.id} a={a} surface="explore" showPublication={false} selected={article === a.id} onOpen={() => open(a)} />
                  ))}
                  {list.page.cursor && <More loading={list.moreBusy} failed={list.moreFailed} onMore={list.more} />}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** "Opened today", by the reader's calendar day. */
function openedOn(at: string): string {
  const d = day(at);
  if (d === t('common.today')) return t('publicationPage.openedToday');
  if (d === t('common.yesterday')) return t('publicationPage.openedYesterday');
  return t('publicationPage.openedOn', { date: d });
}

function Retry({ title, onRetry }: { title: string; onRetry(): void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
      <p className="text-body">{title}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}
