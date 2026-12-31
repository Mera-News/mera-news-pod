import { Fragment, type ReactNode } from 'react';
import { ScoreArc } from '@/components/glyphs/small-marks';
import { Icon } from '@/components/ui/icon';
import type { PublicationPage } from '@/lib/api';
import { shortLanguageName } from '@/lib/format';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { hostOf, monogramHueOf, monogramOf, scoreInk } from './format';

/** Letter tile, name, what is known about it, and how well it reads on a phone. */
export function Header({ page }: { page: PublicationPage }) {
  const hue = monogramHueOf(page.shownName);
  const host = hostOf(page.homepage);
  const data = [page.countryName, ...new Set(page.languages.map(shortLanguageName)), page.categories.join(', ')].filter(Boolean) as string[];
  const parts: ReactNode[] = [
    page.official && (
      <span className={cn('rounded-[5px] border px-1.5', page.official === 'government' ? 'border-info/50 text-info-strong' : 'border-positive/50 text-positive')}>
        {t(page.official === 'government' ? 'sources.badgeGovernment' : 'sources.badgeRegulator')}
      </span>
    ),
    host && (
      <a href={page.homepage!} target="_blank" rel="noopener noreferrer" aria-label={t('publicationPage.websiteA11y', { host })} className="break-all underline-offset-2 hover:text-ink hover:underline">
        {host}
      </a>
    ),
    ...data,
  ].filter(Boolean);
  return (
    <div className="flex items-start gap-3.5">
      <span
        aria-hidden
        className="mt-0.5 flex size-14 shrink-0 items-center justify-center rounded-group border text-[1.625rem] font-bold"
        style={{ backgroundColor: `hsl(${hue} 32% 20%)`, borderColor: `hsl(${hue} 55% 60% / 0.35)`, color: `hsl(${hue} 75% 84%)` }}
      >
        {monogramOf(page.shownName)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 data-pane-title tabIndex={-1} dir="auto" className="line-clamp-3 text-page break-words outline-none">
          {page.shownName}
        </h2>
        {parts.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1 text-caption text-ink-3">
            {parts.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && <span aria-hidden>·</span>}
                {part}
              </Fragment>
            ))}
          </p>
        )}
        {/* Its height stays with no score, so nothing below moves. */}
        <div className="min-h-6 text-caption text-ink-2">
          {page.score !== null && page.publisherId && (
            <a
              href={`https://mera.news/publications/${encodeURIComponent(page.publisherId)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('publicationPage.readingScoreA11y', { score: page.score })}
              title={t('publicationPage.readingScoreHint')}
              className="inline-flex min-h-6 items-center gap-1.5 hover:text-ink"
            >
              <ScoreArc score={page.score} ink={scoreInk(page.score)} />
              {t('publicationPage.readingScore', { score: page.score })}
              <Icon name="chevron-right" size={16} className="rtl:-scale-x-100" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
