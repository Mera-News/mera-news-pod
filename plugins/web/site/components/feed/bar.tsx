'use client';

import Link from 'next/link';
import { useState } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { useNewsSign } from '@/components/news-server/sign';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { useRead, type FeedCounts, type FeedPage, type FeedSort } from '@/lib/api';
import { age, number, useNow } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { barLine, isScoring, panelTexts } from './lines';
import { stageGlyph, stageName } from './processing';
import type { Feed } from './use-feed';

const SORTS: [FeedSort, string][] = [
  ['picked', 'feed.sortMera'],
  ['priority', 'facts.page.sortPriority'],
  ['newest', 'relatedSort.newest'],
];

/** The Feed's one line of status, scrolling away with the list. The whole line opens its details. */
export function FeedBar({ page, feed, quiet = false }: { page: FeedPage; feed: Feed; /** Nothing stands below, so the details say why until the reader shuts them. */ quiet?: boolean }) {
  const sign = useNewsSign();
  const line = barLine(page, sign);
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? quiet;
  const [sortAt, setSortAt] = useState<HTMLElement | null>(null);
  const { progress } = page;
  return (
    <div className="border-b border-line">
      <div className="flex min-h-11 items-center gap-2 px-4 md:px-5">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${line.text}. ${t(open ? 'feedStatus.collapseA11y' : 'feedStatus.expandA11y')}`}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-start"
        >
          {progress ? <StateGlyph kind={stageGlyph(progress)} size={16} moving className="shrink-0 text-ink-2" /> : <MeraMark size={16} />}
          <span className={cn('truncate text-body font-medium', line.stuck ? 'text-ink-2' : 'text-ink')}>{line.text}</span>
        </button>
        {line.action?.href && (
          <Link href={line.action.href} className="shrink-0 text-body font-semibold underline">
            {line.action.label}
          </Link>
        )}
        {line.action?.run && !line.action.href && (
          <Button variant="outline" size="sm" onClick={() => void line.action!.run!().catch(() => {})}>
            {line.action.label}
          </Button>
        )}
        {page.rows.length > 0 && (
          <>
            <IconButton icon="sort" label={t('web.feed.sort')} onClick={(e) => setSortAt(e.currentTarget)} />
            <Menu label={t('web.feed.sort')} at={sortAt} onClose={() => setSortAt(null)}>
              {SORTS.map(([sort, key]) => (
                <MenuItem key={sort} label={t(key)} checked={feed.sort === sort} onClick={() => feed.setSort(sort)} />
              ))}
            </Menu>
          </>
        )}
      </div>
      {/* Asked anew when the order starts over, so a refresh brings fresh numbers. */}
      {open && <Panel key={feed.turn} page={page} feed={feed} />}
    </div>
  );
}

function Panel({ page, feed }: { page: FeedPage; feed: Feed }) {
  // Asked only while open: the pod asks the news server for these.
  const counts = useRead<FeedCounts>('/api/feed/counts/');
  useNow(30_000);
  const c = counts.data;
  const { progress, bar } = page;
  const { message, sentence } = panelTexts(c, !!progress);
  const stage = progress
    ? progress.stage === 'analysing'
      ? t('feed.syncToast.relevanceTitle')
      : progress.stage === 'summarising'
        ? t('feed.syncToast.reasonsTitle')
        : stageName(progress)
    : t(bar.line === 'updating' ? 'feedStatus.modeProcessing' : 'feedStatus.idle');
  const rows: [string, string | null][] = [
    ['feedStatus.stage', stage],
    ['feedStatus.cloudProgress', isScoring(progress) ? `${number(progress.done)} / ${number(progress.total)}` : null],
    ['feedStatus.published', c && c.published !== null ? number(c.published) : null],
    ['feedStatus.analysed', c ? number(c.analysed) : null],
    ['feedStatus.relevant', c ? number(c.relevant) : null],
    ['feedStatus.lastProcessed', c?.lastRunAt ? age(c.lastRunAt) : null],
  ];
  return (
    <div className="flex flex-col gap-2 px-4 pb-3 md:px-5">
      {message && <p className="text-body text-ink">{message}</p>}
      {sentence && <p className="text-small text-ink-3">{sentence}</p>}
      <dl className="grid max-w-[480px] gap-1 text-small">
        {rows.map(
          ([key, value]) =>
            value !== null && (
              <div key={key} className="flex justify-between gap-3">
                <dt className="text-ink-2">{t(key)}</dt>
                <dd className="text-end font-semibold tabular-nums">{value}</dd>
              </div>
            ),
        )}
      </dl>
      {progress && progress.total > 0 && <p className="text-small text-ink-3">{t('feed.analysingProgress', { done: progress.done, total: progress.total })}</p>}
      {(c?.problem || bar.line === 'ai' || bar.line === 'news') && (
        <Button variant="outline" size="sm" className="self-start" busy={feed.refreshing} icon="refresh" onClick={feed.refresh}>
          {t('feedStatus.tryNow')}
        </Button>
      )}
    </div>
  );
}
