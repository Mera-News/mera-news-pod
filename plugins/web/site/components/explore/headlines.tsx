'use client';

import { useEffect, useRef, useState } from 'react';
import { ArticleRow } from '@/components/article/card';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { WorkBar } from '@/components/motion/work-bar';
import { FirstFetchLine, MissingPublications } from '@/components/news-server/sign';
import { useFirstRead, useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { More } from '@/components/ui/more';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useWrite, type ArticleView, type ExploreList, type ExploreTab } from '@/lib/api';
import { inSentence } from '@/lib/format';
import { t } from '@/lib/i18n';
import { alpha3For } from '@/lib/key-request';
import { useSetup } from '@/lib/setup';
import { usePaged, type Paged } from './use-paged';

export type Sort = 'headlines' | 'latest';
const GATHER_MS = 5000;
const GATHER_TRIES = 6;

export interface Headlines extends Paged<ExploreList> {
  items: ExploreList['items'];
  /** A reload that also waits anew for a first fetch. */
  refresh(): void;
}

/** The open tab's list. The tab's id goes in the body, so a town is in no address. */
export function useHeadlines(id: string | null, sort: Sort): Headlines {
  const post = useWrite();
  const read = (after: string | null) =>
    post<ExploreList>('/api/explore/list/', { id, sort, after }).then((r) => {
      // A later page that failed keeps the rows and offers Retry.
      if (after && r.state !== 'ok') throw new Error(r.state);
      return r;
    });
  const paged = usePaged(id && `${id} ${sort}`, read);
  const items = paged.page?.items ?? [];
  const [round, setRound] = useState(0);
  const refresh = () => {
    setRound((n) => n + 1);
    void paged.reload();
  };

  // A first fetch of the person's own publications fills the list by itself.
  useFirstRead(paged.page ? items.length : null, id && `${id} ${sort} ${round}`, async () => {
    const first = await read(null);
    return first.items.length ? () => void paged.reload() : null;
  });

  // "Gathering today's news": asked again a few times.
  const tries = useRef(0);
  useEffect(() => void (tries.current = 0), [id, round]);
  useEffect(() => {
    if (paged.page?.state !== 'gathering' || tries.current >= GATHER_TRIES) return;
    const timer = setTimeout(() => {
      tries.current++;
      void paged.reload();
    }, GATHER_MS);
    return () => clearTimeout(timer);
  }, [paged.page]); // eslint-disable-line react-hooks/exhaustive-deps

  return { ...paged, items, refresh };
}

export function HeadlineList({
  tab,
  sort,
  list,
  selected,
  preview,
  onOpen,
}: {
  tab: ExploreTab;
  sort: Sort;
  list: Headlines;
  selected: string | null;
  preview: string | null;
  onOpen(a: ArticleView): void;
}) {
  const setup = useSetup();
  const { page, items, error } = list;
  const gathering = !items.length && page?.state === 'gathering';

  if (gathering || (!page && !error))
    return (
      <div className="relative">
        {tab.kind === 'country' && (
          <div className="relative h-0.5">
            <WorkBar on />
            <span role="status" className="sr-only">
              {t('world.gathering', { country: inSentence(tab.label) })}
            </span>
          </div>
        )}
        <RowSkeleton count={5} />
      </div>
    );

  if (!items.length) {
    // The pod itself did not answer, or the news server behind it.
    if (error || page?.state === 'unreachable') return <Failed tab={tab} sort={sort} detail={error && `${error.message} ${error.next}`} onRetry={list.refresh} />;
    return (
      <>
        <FirstFetchLine />
        <Nothing tab={tab} sort={sort} sortable={!!page?.sortable} hours={page?.hours ?? null} />
        {tab.kind === 'country' && <MissingPublications alpha3={alpha3For(tab.id.slice('country:'.length)) ?? ''} />}
      </>
    );
  }

  return (
    // A row's words start where the pane's title does.
    <div className="px-1 md:px-2">
      {items.map((a) => (
        <ArticleRow
          key={a.id}
          a={a}
          surface="explore"
          sources={a.sources ?? undefined}
          // The pane's title already names the publication.
          showPublication={tab.kind !== 'publication'}
          // In setup no page opens.
          publicationOpens={!setup.on}
          selected={selected === a.id ? true : preview === a.id ? 'preview' : undefined}
          onOpen={() => {
            if (!setup.blocked('article')) onOpen(a);
          }}
        />
      ))}
      {page?.cursor && <More loading={list.moreBusy} failed={list.moreFailed} onMore={list.more} />}
    </div>
  );
}

function Failed({ tab, sort, detail, onRetry }: { tab: ExploreTab; sort: Sort; detail: string | null; onRetry(): void }) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const articles = tab.kind === 'publication' || (tab.kind === 'country' && sort === 'latest');
  const title = offline ? t('world.offline') : articles ? t('publicationPage.newsLoadError') : t('explore.serverUnavailable');
  return (
    <div role="alert" className="flex flex-1 flex-col">
      <Empty
        scene="failed"
        title={title}
        body={detail}
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        }
      />
    </div>
  );
}

function Nothing({ tab, sort, sortable, hours }: { tab: ExploreTab; sort: Sort; sortable: boolean; hours: number | null }) {
  // A town kept from another news server: this one says why it shows nothing.
  const countriesOnly = useOwnSources() && (tab.kind === 'town' || tab.kind === 'region');
  if (tab.kind === 'publication') return <Empty icon="newspaper" title={t(sort === 'headlines' && sortable ? 'publicationPage.noTopHeadlines' : 'publicationPage.noLatest')} />;
  if (hours !== null && sort === 'headlines' && (tab.kind === 'world' || tab.kind === 'country'))
    return <Empty icon="newspaper" title={tab.kind === 'world' ? t('world.emptyWindowWorld', { hours }) : t('world.emptyWindow', { country: inSentence(tab.label), hours })} />;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <EmptyScene kind="quiet" />
      <p className="text-title">{t(countriesOnly ? 'web.explore.countriesOnly' : 'explore.placeEmpty')}</p>
    </div>
  );
}
