'use client';

import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icon';
import type { ArticleView } from '@/lib/api';
import { age, flag, shortLanguageName, useNow } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useOpenPublication } from './actions';

/** The publication's name: a button to its page inside the site, or plain text. */
export function PublicationName({ a, plain, info }: { a: ArticleView; plain?: boolean; info?: boolean }) {
  const open = useOpenPublication(a);
  if (!a.publisher) return null;
  const name = <span className="truncate font-semibold">{a.publisher}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1">
      {a.starred && <Icon name="star" size={16} className="shrink-0 text-positive" />}
      {plain ? (
        name
      ) : (
        <button type="button" onClick={open} aria-label={t('publicationPage.aboutSourceA11y', { source: a.publisher })} className="pointer-events-auto relative flex min-w-0 items-center gap-1 after:absolute after:-inset-2 hover:text-ink">
          {name}
          {info && <Icon name="info-outline" size={16} className="shrink-0" />}
        </button>
      )}
    </span>
  );
}

function Place({ a }: { a: ArticleView }) {
  return (
    <span className="flex items-center justify-end gap-1">
      {/* The publication's name comes first: a narrow card has the flag alone. */}
      {a.place && <span className="hidden max-w-40 truncate @min-[420px]:block">{a.place}</span>}
      {a.country && <span aria-hidden className="shrink-0">{flag(a.country)}</span>}
      {a.lang !== 'und' && <span className={cn('max-w-24 truncate', a.country && 'sr-only @min-[340px]:not-sr-only')}>{shortLanguageName(a.lang)}</span>}
    </span>
  );
}

/** Three slots: the publication (or a chip), the age, and where it is from. `chip` false: no publication, and the age stands first. */
export function MetaRow({ a, chip, plain, info, badge }: { a: ArticleView; chip?: ReactNode; plain?: boolean; info?: boolean; badge?: 'new' }) {
  useNow(); // ticks the age
  const old = age(a.publishedAt);
  const when = (
    <span className="flex items-center gap-1 whitespace-nowrap">
      {old && !badge && <Icon name="schedule" size={16} />}
      {old}
      {badge === 'new' && <span className="rounded-full bg-positive px-2 text-chip text-on-accent">{t('feed.newBadge')}</span>}
    </span>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 text-caption font-medium text-ink-3">
      <span className="flex min-w-0 items-center">{chip === false ? when : (chip ?? <PublicationName a={a} plain={plain} info={info} />)}</span>
      {chip === false ? <span /> : when}
      <Place a={a} />
    </div>
  );
}
