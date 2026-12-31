'use client';

import { useState } from 'react';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { useWrite, type FollowedStoryView, type StoryIdea } from '@/lib/api';
import { age, useNow } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { dayMonth } from './logic';
import { stopFollowing } from './stop';

const KEEP_TAG = { '1w': ['oneWeek', 'oneWeek'], '1m': ['oneMonth', 'oneMonth'], always: ['always', 'always'] } as const;

/** One followed story: the whole card opens it, and nothing on it is a link. */
function StoryCard({ story, selected, onOpen, onStopped }: { story: FollowedStoryView; selected?: boolean | 'preview'; onOpen(): void; onStopped(): void }) {
  useNow(); // ticks the age
  const post = useWrite();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // "Just now" takes a small letter inside this line.
  const ago = age(story.updatedAt);
  const updated = story.latest ? t('trackedStories.updatedAgo', { time: ago.charAt(0).toLowerCase() + ago.slice(1) }) : t('trackedStories.followedSince', { date: dayMonth(story.followedAt) });
  const tag = story.keepFor === '2d' ? null : KEEP_TAG[story.keepFor];
  const articles = story.articles > 0 ? t('trackedStories.articlesCount', { count: story.articles }) : null;
  const badge = story.newCount > 0 ? t('trackedStories.updatesBadge', { count: story.newCount }) : null;
  const ended = story.status === 'ended';
  const latest = story.latest ? story.latest.titleEn || story.latest.title : null;
  const stop = () => void stopFollowing(post, story.id).then((gone) => gone && onStopped());
  const label = [story.title, story.titleIsAi && t('aiDisclosure.short'), badge, ended && t('trackedStories.endedLabel'), latest, articles, updated, tag && t(`trackedStories.keepFor.tagA11y.${tag[1]}`)]
    .filter(Boolean)
    .join(', ');
  return (
    <article
      onContextMenu={(e) => {
        e.preventDefault();
        setAt({ x: e.clientX, y: e.clientY });
      }}
      className={cn('relative rounded-card border bg-surface', selected === true ? 'border-ink bg-raised' : 'border-line hover:border-ink-3')}
    >
      <button type="button" aria-label={label} aria-current={selected === true || undefined} onClick={onOpen} className="absolute inset-0 cursor-pointer rounded-[inherit]" />
      {selected && <span aria-hidden className={cn('pointer-events-none absolute inset-y-3 start-0 w-0.5', selected === 'preview' ? 'bg-ink-3' : 'bg-ink')} />}
      <div className="pointer-events-none relative flex flex-col gap-1 py-3 ps-4 pe-13">
        <div className="flex items-start gap-2">
          <h3 dir="auto" className="line-clamp-2 min-w-0 flex-1 text-title">
            {story.title}
          </h3>
          {badge && (
            <span className="mt-1 flex shrink-0 items-center gap-1.5 text-caption font-bold">
              <span aria-hidden className="size-1.5 rounded-full bg-mark" />
              {badge}
            </span>
          )}
          {ended && <span className="mt-0.5 shrink-0 rounded-full bg-raised px-2 text-caption font-semibold text-ink-3">{t('trackedStories.endedLabel')}</span>}
        </div>
        {latest && (
          <p dir="auto" className="line-clamp-2 text-small text-ink-2">
            {latest}
          </p>
        )}
        <p className="truncate text-caption text-ink-3">{[articles, updated, tag && t(`trackedStories.keepFor.${tag[0]}`)].filter(Boolean).join(' · ')}</p>
      </div>
      <IconButton icon="remove-circle-outline" label={`${t('trackedStories.stopFollowing')}, ${story.title}`} onClick={stop} className="absolute end-2 top-2" />
      <Menu label={story.title} at={at} onClose={() => setAt(null)}>
        <MenuItem icon="remove-circle-outline" label={t('trackedStories.stopFollowing')} danger onClick={stop} />
      </Menu>
    </article>
  );
}

export interface StoryListProps {
  stories: FollowedStoryView[];
  selected: string | null;
  preview: string | null;
  onOpen: (id: string) => void;
  onStopped: (id: string) => void;
}
/** The followed stories and the one line about AI titles under them. */
export function StoryList({ stories, selected, preview, onOpen, onStopped }: StoryListProps) {
  const ai = stories.filter((s) => s.titleIsAi).length;
  return (
    <div className="flex flex-col gap-3">
      {stories.map((s) => (
        <StoryCard key={s.id} story={s} selected={selected === s.id ? true : preview === s.id ? 'preview' : undefined} onOpen={() => onOpen(s.id)} onStopped={() => onStopped(s.id)} />
      ))}
      {ai > 0 && (
        <p className="flex items-center gap-1.5 text-caption text-ink-3">
          <Icon name="auto-awesome" size={16} className="shrink-0" />
          {t(ai === stories.length ? 'aiDisclosure.allStoryTitles' : 'aiDisclosure.listNote')}
        </p>
      )}
    </div>
  );
}

/** "Trending now": one press opens the follow preview. Nothing with no rows. */
export function Trending({ rows, onFollow }: { rows: StoryIdea[]; onFollow: (idea: StoryIdea) => void }) {
  if (!rows.length) return null;
  return (
    <section className="flex flex-col gap-3 pt-4">
      <h3 className="px-0.5 text-small font-semibold text-ink-3">{t('trackedStories.trendingNow')}</h3>
      {rows.map((r) => (
        <button
          key={r.search}
          type="button"
          aria-label={`${t('trackedStories.followStoryA11y', { story: r.label })}, ${t('onboarding.v2.facts.suggestedByMera')}`}
          onClick={() => onFollow(r)}
          className="flex cursor-pointer items-center gap-2 rounded-card border border-line bg-surface py-3 ps-4 pe-3 text-start hover:border-ink-3 active:opacity-85"
        >
          <span dir="auto" className="line-clamp-2 min-w-0 flex-1 text-title">
            {r.label}
          </span>
          <span className="shrink-0 rounded-full border border-line bg-raised px-3 py-1.5 text-small font-semibold">{t('trackedStories.follow')}</span>
        </button>
      ))}
    </section>
  );
}
