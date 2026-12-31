'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ArticleCard } from '@/components/article/card';
import { useAiCase } from '@/components/feed/ai-case';
import { Waiting } from '@/components/feed/list';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { FactSaved } from '@/components/motion/fact-saved';
import { useAddress } from '@/lib/address';
import type { FactPage } from '@/lib/api';
import { age } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { useFactActions } from './actions';
import { cardLines, dayWords, workLine } from './logic';

export type Sort = 'priority' | 'newest';
const SORT_WORDS = { priority: 'facts.page.sortPriority', newest: 'relatedSort.newest' } as const;

/** When this fact's stories were last looked at here; a story that came after it is new. */
export function useLastVisit(id: string, picked: boolean): number {
  const [last] = useState(() => {
    try {
      return Number(localStorage.getItem(`mera-fact-visit:${id}`)) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    // A preview is not a visit.
    if (!picked) return;
    try {
      localStorage.setItem(`mera-fact-visit:${id}`, String(Date.now()));
    } catch {
      // Storage can be blocked; nothing is marked new then.
    }
  }, [id, picked]);
  return last;
}

/** The first words for a story that is on its way, and after a while the honest ones. */
function Finding({ statement, topics }: { statement: string; topics: string[] }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 15_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex flex-col gap-4 py-4">
      <FactSaved state={topics.length ? 'found' : 'finding'} topics={topics} play>
        {statement}
      </FactSaved>
      <div role="status" className="flex flex-col items-center gap-3 py-6 text-center text-body text-ink-2">
        <StateGlyph kind="tray" size={56} moving />
        {t(long ? 'forYou.emptySection.awaiting' : 'interests.findingStories')}
      </div>
    </div>
  );
}

export interface FactArticlesProps {
  page: FactPage;
  sort: Sort;
  onSort: (sort: Sort) => void;
  three: boolean;
  /** The story shown beside the list without being picked. */
  preview: string | null;
  onNext: (id: string) => void;
  lastVisit: number;
}
export function FactArticles({ page, sort, onSort, three, preview, onNext, lastVisit }: FactArticlesProps): ReactNode {
  const { get, go } = useAddress();
  const setup = useSetup();
  const actions = useFactActions();
  const ai = useAiCase();
  const [discardedOn, setDiscarded] = useState(false);
  const { card, articles, discarded } = page;
  const total = articles.length + discarded.length;
  const shown = discardedOn ? discarded : articles;
  const work = card.work && card.step !== 'empty' ? workLine(card.work.kind) : null;
  const coming = card.step === 'finding' || card.step === 'fetching';
  const updated = card.stats?.lastNewAt ? age(card.stats.lastNewAt) : '';
  // The heading above already counts the articles; the discarded ones are counted nowhere else.
  const line = [discardedOn && t('trackedStories.articlesCount', { count: shown.length }), updated && t('trackedStories.updatedAgo', { time: updated.charAt(0).toLowerCase() + updated.slice(1) })].filter(Boolean).join(' · ');
  const status = work
    ? work.words
    : shown.length > 0
      ? line.charAt(0).toUpperCase() + line.slice(1)
      : card.startsAt
        ? t('you.fact.starts.on', { date: dayWords(card.startsAt) })
        : '';
  const open = (id: string) => {
    if (setup.blocked('article')) return;
    go({ article: id, publication: null, name: null, country: null, pub: null, ...(three && { tab: null, topic: null }) });
  };
  const stuck = card.step === 'failed' || card.step === 'unloaded' || card.step === 'noTopics' ? cardLines(card).words : null;
  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <p role="status" className="flex min-w-0 flex-1 items-center gap-2 text-small text-ink-2">
          {work && <StateGlyph kind={work.glyph} size={16} moving />}
          {status}
        </p>
        {!discardedOn && total > 0 && (
          <Menu
            label={t(SORT_WORDS[sort])}
            trigger={
              <button type="button" aria-label={t(SORT_WORDS[sort])} title={t(SORT_WORDS[sort])} className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface">
                <Icon name="sort" size={20} />
              </button>
            }
          >
            {(['priority', 'newest'] as const).map((s) => (
              <MenuItem key={s} label={t(SORT_WORDS[s])} checked={s === sort} onClick={() => onSort(s)} />
            ))}
          </Menu>
        )}
        {(total > 0 || discardedOn) && <IconButton icon="visibility-off" label={t('facts.page.filterDiscarded')} pressed={discardedOn} onClick={() => setDiscarded(!discardedOn)} />}
      </div>
      {shown.map((a) => (
        <ArticleCard
          key={a.id}
          a={a}
          size="large"
          surface="fact"
          selected={get('article') === a.id ? true : preview === a.id ? 'preview' : undefined}
          dimmed={discardedOn}
          badge={lastVisit && Date.parse(page.addedAt[a.id] ?? '') > lastVisit ? 'new' : undefined}
          onOpen={() => open(a.id)}
        />
      ))}
      {!shown.length &&
        (discardedOn ? (
          <p className="py-10 text-center text-body text-ink-2">{t('facts.page.discardedEmpty')}</p>
        ) : coming ? (
          <Finding statement={card.statement} topics={page.topics.map((x) => x.text)} />
        ) : card.startsAt && !total ? null : ai !== 'ai' && !stuck ? (
          // Nothing is read for a fact then, so the page cannot say there are no stories.
          <Waiting ai={ai} />
        ) : (
          <div className="flex flex-col items-center gap-3 py-8 text-center text-body text-ink-2">
            <EmptyScene kind="quiet" />
            <p>{stuck ?? t('facts.page.impactfulEmpty')}</p>
            {card.step === 'failed' && (
              <Button variant="outline" size="sm" onClick={() => void actions.retry(card.id)}>
                {t('trackedStories.tryAgain')}
              </Button>
            )}
          </div>
        ))}
      {page.next && !setup.on && (
        <button type="button" onClick={() => onNext(page.next!.id)} className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-card border border-line px-4 py-3 text-start hover:border-ink-3">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-body font-semibold break-words">{page.next.statement}</span>
            <span className="block text-small text-ink-3">{t('facts.page.nextInterest')}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 rtl:-scale-x-100" />
        </button>
      )}
    </>
  );
}
