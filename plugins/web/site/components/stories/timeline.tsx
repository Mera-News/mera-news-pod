'use client';

import { useEffect, useRef, useState } from 'react';
import { ArticleCard } from '@/components/article/card';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { Spinner } from '@/components/motion/hex-ring';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { More } from '@/components/ui/more';
import { useWrite, type Read, type StoryPage } from '@/lib/api';
import { day, languageName } from '@/lib/format';
import { t } from '@/lib/i18n';
import { openSheet } from '@/lib/sheets';
import { toast } from '@/lib/toast';
import { FilterSheet, filterCountry } from './filter-sheet';
import { KeepChoice } from './keep-choice';
import { buildRows, dayMonth, filterTimeline, NO_PICK, storyFilter, type StoryEntry } from './logic';
import { stopFollowing } from './stop';

/** shortcut: cards are drawn this many at a time; virtualise if a story of thousands ever drags. */
const STEP = 50;

export interface TimelineProps {
  id: string;
  read: Read<StoryPage>;
  /** The address names it. A preview shows unasked and marks nothing. */
  picked: boolean;
  /** The article the address names, and the one the pane beside shows unasked. */
  open: string | null;
  preview: string | null;
  onOpen: (articleId: string) => void;
  /** The open article was taken off the story. */
  onArticleGone: () => void;
  /** Stop following went through. */
  onStopped: () => void;
}

export function Timeline({ id, read, picked, open, preview, onOpen, onArticleGone, onStopped }: TimelineProps) {
  const post = useWrite();
  const { data, error } = read;
  const [filter, setFilter] = useState(NO_PICK);
  const [filtering, setFiltering] = useState(false);
  const [note, setNote] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [drawn, setDrawn] = useState(STEP);
  // Another story, or another filter, starts at the top of the pane.
  const { scroller } = usePane();
  useEffect(() => void scroller.current?.scrollTo(0, 0), [scroller, filter]);

  // What was new when this story was first read here: the next read has it cleared.
  const [first, setFirst] = useState<{ count: number; ids: string[] } | null>(null);
  const fresh = data?.entries.filter((e) => e.isNew).map((e) => e.article.id) ?? [];
  if (data && (!first || fresh.some((i) => !first.ids.includes(i))))
    setFirst({ count: first?.count ?? data.story.newCount, ids: [...new Set([...(first?.ids ?? []), ...fresh])] });

  // Seen only once drawn, and only for a story the reader picked.
  const marked = useRef(false);
  useEffect(() => {
    if (!picked || !data || (marked.current && !data.story.newCount)) return;
    marked.current = true;
    // A lost mark costs a badge that stays; the story still shows.
    void post('/api/followed/seen/', { id }).catch(() => {});
  }, [picked, data, id, post]);

  if (error?.code === 'unknown_story') return <Plain><Empty scene="gone" title={t('articleDetail.storyUnavailable')} /></Plain>;
  if (!data)
    return (
      <Plain>
        {error ? (
          <Empty scene="failed" title={t('trackedStories.timelineLoadFailed')} action={<Button onClick={() => void read.reload()}>{t('common.retry')}</Button>} />
        ) : (
          <div className="grid place-items-center p-12">
            <Spinner label={t('web.stories.storyPane')} />
          </div>
        )}
      </Plain>
    );

  const { story, entries, grows } = data;
  const total = entries.length;
  const shown = filterTimeline(entries, filter);
  const filtered = total > 0 && storyFilter(filter) !== undefined;
  // Nothing matches: the empty state shows, not a lone "could not check" row.
  const rows = filtered && !shown.entries.length ? [] : buildRows(shown.entries, story.gaps, day);
  const meta = (
    filtered
      ? [
          t('trackedStories.filter.shown', { shown: shown.entries.length, count: total }),
          [filter.country && filterCountry(filter.country), filter.language && languageName(filter.language), filter.publication].filter(Boolean).join(', '),
        ]
      : [
          t('trackedStories.followedSince', { date: dayMonth(story.followedAt) }),
          total > 0 && t('trackedStories.articlesCount', { count: total }),
          !!first?.count && t('trackedStories.updatesBadge', { count: first.count }),
        ]
  )
    .filter(Boolean)
    .join(' · ');

  const remove = async (entry: StoryEntry) => {
    const yes = await confirm({
      title: t('trackedStories.removeMemberConfirmTitle'),
      body: t('trackedStories.removeMemberConfirmBody'),
      confirm: t('trackedStories.removeMemberAction'),
      danger: true,
    });
    if (!yes) return;
    try {
      // The pod takes every copy of the entry.
      await post('/api/followed/remove/', { id, articleId: entry.article.id });
      if ([entry.article, ...entry.copies].some((a) => a.id === open)) onArticleGone();
      await read.reload();
    } catch {
      toast({ tone: 'error', title: t('errors.somethingWentWrong'), body: t('trackedStories.removeFailed') });
    }
  };
  const next = (
    <p className="flex items-center gap-2 py-4 text-body text-ink-3">
      <Icon name="history" size={18} className="shrink-0" />
      {t('trackedStories.nextNote')}
    </p>
  );

  return (
    <>
      <PaneHeader
        long
        title={story.title}
        end={
          <>
            {total > 0 && (
              <>
                <IconButton icon="info-outline" label={t('trackedStories.wideNetTitle')} pressed={note} onClick={() => setNote(!note)} />
                <IconButton icon="filter-list" label={t('trackedStories.filter.open')} filled={filtered} onClick={() => setFiltering(true)} />
              </>
            )}
            <IconButton icon="more-horiz" label={t('articleMenu.openA11y')} onClick={(e) => setMenu(e.currentTarget)} />
          </>
        }
      />
      <div className="w-full max-w-[720px] px-4 md:px-5">
        <p className="text-small text-ink-3">{meta}</p>
        {!grows && <p className="pt-1 text-small text-ink-2">{t('web.stories.needsAi')}</p>}
        <KeepChoice storyId={id} value={story.keepFor} onChanged={() => void read.reload()} className="pt-3" />
        {note && total > 0 && (
          <div className="mt-3 flex flex-col gap-1.5 rounded-group border border-line bg-surface px-3.5 py-3">
            <h3 className="flex items-center gap-2 text-body font-semibold">
              <Icon name="info-outline" size={18} className="shrink-0 text-ink-2" />
              {t('trackedStories.wideNetTitle')}
            </h3>
            <p className="text-body text-ink-2">{t('trackedStories.wideNetBody')}</p>
            <p className="text-body text-ink-2">{t('trackedStories.wideNetRemove', { action: t('trackedStories.removeMemberAction') })}</p>
          </div>
        )}
        <div className="flex flex-col gap-2 pt-3">
          {rows.slice(0, drawn).map((row) => {
            if (row.kind === 'day')
              return (
                <h3 key={row.key} className="pt-2 text-small font-semibold text-ink-3">
                  {row.label}
                </h3>
              );
            if (row.kind === 'gap')
              return (
                <p key={row.key} className="flex items-center gap-2 py-2 text-small text-ink-3">
                  <Icon name="sync-problem" size={18} className="shrink-0" />
                  {t('trackedStories.checkGap', { from: dayMonth(row.from), to: dayMonth(row.to) })}
                </p>
              );
            const a = row.entry.article;
            return (
              <ArticleCard
                key={row.key}
                a={a}
                size="compact"
                surface="story"
                moreReports={row.entry.copies.length || null}
                badge={first?.ids.includes(a.id) ? 'new' : undefined}
                selected={open === a.id ? true : preview === a.id ? 'preview' : undefined}
                onOpen={() => onOpen(a.id)}
                extraMenu={[{ icon: 'remove-circle-outline', label: t('trackedStories.removeMemberAction'), danger: true, run: () => void remove(row.entry) }]}
              />
            );
          })}
          {drawn < rows.length && <More loading={false} failed={false} onMore={() => setDrawn((n) => n + STEP)} />}
        </div>
        {filtered && !shown.entries.length && (
          <Empty title={t('sources.noArticlesFound')} action={<Button variant="outline" onClick={() => setFilter(NO_PICK)}>{t('trackedStories.filter.showAll')}</Button>} />
        )}
        {!total && (
          <div className="flex justify-center pt-6">
            <EmptyScene kind="stories" size={96} />
          </div>
        )}
        {grows && (rows.length > 0 || !total) && next}
      </div>
      <Menu label={t('articleMenu.openA11y')} at={menu} onClose={() => setMenu(null)}>
        {total > 0 && <MenuItem icon="ios-share" label={t('storyExport.shareA11y')} onClick={() => openSheet({ kind: 'export', what: 'story', storyId: id, filter: storyFilter(filter) })} />}
        <MenuItem
          icon="remove-circle-outline"
          label={t('trackedStories.stopFollowing')}
          danger
          onClick={() => void stopFollowing(post, id).then((gone) => gone && onStopped())}
        />
      </Menu>
      {filtering && <FilterSheet filter={filter} {...shown} count={shown.entries.length} onChange={setFilter} onClose={() => setFiltering(false)} />}
    </>
  );
}

/** A header for the back arrow over a state that has no story to name. */
function Plain({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PaneHeader />
      {children}
    </>
  );
}
