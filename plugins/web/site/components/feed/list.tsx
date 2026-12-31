'use client';

import { useEffect, useRef, useState } from 'react';
import { ArticleCard } from '@/components/article/card';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { AllRead } from '@/components/motion/all-read';
import { NewPill } from '@/components/motion/new-pill';
import { FirstFetchLine } from '@/components/news-server/sign';
import { useConnection } from '@/components/session';
import { SetupArea } from '@/components/setup/area';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { More } from '@/components/ui/more';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useRead, type AiCase, type PickArticle, type Prefs } from '@/lib/api';
import { useAddress } from '@/lib/address';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { openSheet } from '@/lib/sheets';
import { cn } from '@/lib/utils';
import { useAiCase } from './ai-case';
import { FeedBar } from './bar';
import { firstWork, isScoring, pillCount, withLeavers } from './lines';
import { Minimap } from './minimap';
import { ProcessingCard } from './processing';
import { Shortcuts } from './shortcuts';
import { ForYouSwitch } from './switch';
import { kept, useSeen, type Feed } from './use-feed';

export function FeedList({ feed, picked, preview, onOpen }: { feed: Feed; picked: string | null; preview: string | null; onOpen(a: PickArticle): void }) {
  const { page } = feed;
  const { scroller } = usePane();
  const list = useRef<HTMLDivElement>(null);
  const prefs = useRead<Prefs>('/api/prefs/', { live: true });
  const ai = useAiCase();
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const rows = page ? withLeavers(page.rows, feed.gone) : [];
  const leaving = new Set(feed.gone.map((g) => g.row.key));
  const connection = useConnection();
  const working = !!page && ai === 'ai' && firstWork(page, connection.kind === 'ready' ? connection.status.lastRunAt : null);
  const held = pillCount(page, feed.refreshing);
  const progress = page?.progress ?? null;
  const scoring = isScoring(progress);
  const minimap = !!prefs.data?.minimap && rows.length > 0;
  useSeen(list, scroller, page?.rows ?? [], minimap ? (keys) => setShown(new Set(keys)) : undefined);

  // The reader's place outlives a visit elsewhere; a new order starts at the top.
  const turn = useRef(feed.turn);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = kept.scroll;
    const keep = () => void (kept.scroll = el.scrollTop);
    el.addEventListener('scroll', keep, { passive: true });
    return () => el.removeEventListener('scroll', keep);
  }, [scroller]);
  useEffect(() => {
    if (turn.current !== feed.turn) scroller.current?.scrollTo({ top: 0 });
    turn.current = feed.turn;
  }, [feed.turn, scroller]);

  const jump = (key: string) => list.current?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' });
  const more = !!page && page.rows.length < page.total && kept.limit < 1200;

  return (
    <>
      <div className="sticky top-0 z-10">
        <PaneHeader title={t('feed.forYouTitle')} end={<ForYouSwitch value="feed" />} />
        {scoring && (
          <div role="progressbar" aria-label={t('feedStatus.cloudProgress')} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} className="h-0.5 bg-line">
            <div className="h-full bg-work transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${(100 * progress.done) / progress.total}%` }} />
          </div>
        )}
      </div>
      {!page ? (
        feed.error ? (
          <Empty
            icon="error-outline"
            title={t('errors.failedToLoad')}
            body={feed.error.message}
            action={
              <Button variant="outline" onClick={feed.retry}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : (
          <div role="status" aria-label={t('feed.loadingA11y')} className="mx-auto flex w-full max-w-180 flex-col gap-3 px-4 pt-3 md:px-5">
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )
      ) : (
        <>
          {/* With no one picking and nothing listed the line only repeats the words below; an unreachable news server still says so. */}
          {(rows.length > 0 || ai === 'ai' || page.bar.line === 'news') && <FeedBar page={page} feed={feed} quiet={!rows.length && ai === 'ai' && !working} />}
          {/* Under the line of status at rest, under the header once the list has scrolled. */}
          {held > 0 && (
            <div className="pointer-events-none sticky top-14 z-10 flex h-0 justify-center">
              <NewPill count={held} onClick={feed.refresh} className="pointer-events-auto mt-2" />
            </div>
          )}
          <div className="flex">
            {minimap && <Minimap rows={page.rows} shown={shown} onJump={jump} />}
            <div className={cn('min-w-0 flex-1 pt-3', minimap ? 'pe-4 md:pe-5' : 'px-4 md:px-5')}>
              <SetupArea name="feed.list">
                <div ref={list} className="mx-auto flex w-full max-w-180 flex-col gap-3">
                  {working && <ProcessingCard progress={progress} />}
                  {rows.map((row) =>
                    row.kind === 'divider' ? (
                      <Divider key="divider" count={row.count} />
                    ) : (
                      <div key={row.key} data-key={row.key} className={cn(leaving.has(row.key) && 'opacity-0 transition-opacity delay-1000 duration-150')}>
                        <ArticleCard
                          a={row.article}
                          size={row.compact ? 'compact' : 'large'}
                          onOpen={() => onOpen(row.article)}
                          selected={picked === row.article.id ? true : preview === row.article.id ? 'preview' : false}
                          badge={row.isNew ? 'new' : undefined}
                          reserveNote={row.reserveNote}
                          moreReports={row.moreReports}
                          surface="feed"
                        />
                        <span aria-hidden data-end={row.article.id} className="-mt-px block h-px" />
                      </div>
                    ),
                  )}
                  {rows.length === 0 && ai !== 'ai' && <Waiting ai={ai} />}
                  {rows.length === 0 && <FirstFetchLine />}
                  {more ? (
                    <More loading={page.rows.length < Math.min(kept.limit, page.total)} failed={!!feed.error} onMore={feed.more} />
                  ) : (
                    rows.length > 0 && <EndCard feed={feed} />
                  )}
                  {!more && <Shortcuts reading={!!progress} />}
                </div>
              </SetupArea>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Facts, and nothing picked yet. */
export function Waiting({ ai }: { ai: AiCase }) {
  const address = useAddress();
  const { blocked } = useSetup();
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
      <EmptyScene kind="quiet" size={96} />
      <p className="max-w-[36ch] text-title text-pretty text-ink">{t(ai === 'agent' ? 'web.feed.agentAsk' : 'web.feed.addAiLine')}</p>
      {ai === 'none' && <Button onClick={() => !blocked('tab') && address.go({ page: 'ai' }, { path: '/settings/' })}>{t('web.feed.addAi')}</Button>}
    </div>
  );
}

const CARD = 'rounded-card border border-line bg-surface p-4 text-center';

/** Above the stories Mera has not read. */
function Divider({ count }: { count: number }) {
  return (
    <div className={CARD}>
      <p className="text-title">{count ? t('feed.notRead.upgradeTitle', { count, formatted: number(count) }) : t('feed.show.emptyUnread')}</p>
      {count > 0 && <p className="mt-1 text-small text-ink-2">{t('feed.notRead.divider')}</p>}
    </div>
  );
}

function EndCard({ feed }: { feed: Feed }) {
  return (
    <div className={cn(CARD, 'flex flex-col items-center gap-2')}>
      <AllRead play />
      <h3 className="text-title">{t('feed.fold.endTitle')}</h3>
      <p className="text-small text-ink-2">{t('feed.fold.endBody')}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button icon="add" onClick={() => openSheet({ kind: 'addFact' })}>
          {t('facts.addFact')}
        </Button>
        <Button variant="outline" busy={feed.refreshing} onClick={feed.refresh}>
          {t('feed.refreshFeedAction')}
        </Button>
      </div>
    </div>
  );
}
