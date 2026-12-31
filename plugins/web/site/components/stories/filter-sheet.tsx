'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { countryName, flag, languageName } from '@/lib/format';
import { t } from '@/lib/i18n';
import { NO_PICK, type FilterOption, type FilterPick } from './logic';

/** Rows per list with nothing typed. */
const TOP = 5;
/** shortcut: a search lists its first 50 matches per list; page them if a story ever needs more. */
const FOUND = 50;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const filterCountry = (code: string) => (code === 'GLOBAL' ? t('articleDetail.sourceCountryGlobal') : countryName(code));

function ownName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? '';
  } catch {
    return '';
  }
}

export interface FilterSheetProps {
  filter: FilterPick;
  countries: FilterOption[];
  languages: FilterOption[];
  publications: FilterOption[];
  /** The stories the page shows now. */
  count: number;
  onChange: (next: FilterPick) => void;
  onClose: () => void;
}
/** One country, one language and one publication at most; the page behind changes with each choice. */
export function FilterSheet({ filter, countries, languages, publications, count, onChange, onClose }: FilterSheetProps) {
  const [typed, setTyped] = useState('');
  const query = plain(typed.trim());
  const section = (key: keyof FilterPick, title: string, options: FilterOption[], name: (value: string) => string, also: (value: string) => string, none?: string) => {
    const rows = query
      ? options.filter((o) => plain(name(o.value)).includes(query) || plain(also(o.value)).includes(query)).slice(0, FOUND)
      : // A choice found by search stays in reach once the search is gone.
        options.filter((o, i) => i < TOP || o.value === filter[key]);
    // Languages has no "none found" line: an older article may name no language.
    if (!rows.length && !none) return null;
    return (
      <section aria-label={title}>
        <h3 className="pt-3.5 pb-1 text-small font-semibold text-ink-3">{title}</h3>
        {!rows.length && <p className="py-3 ps-6 text-body text-ink-3">{none}</p>}
        {rows.map((o) => {
          const chosen = filter[key] === o.value;
          const mark = key === 'country' ? flag(o.value) : key === 'publication' && o.country ? flag(o.country) : '';
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={chosen}
              aria-label={`${name(o.value)}, ${t('trackedStories.articlesCount', { count: o.count })}`}
              onClick={() => onChange({ ...filter, [key]: chosen ? null : o.value })}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-chip text-start text-body hover:bg-surface"
            >
              <span aria-hidden className="w-4 shrink-0">{chosen ? <Icon name="check" size={16} className="text-mark" /> : <span className="block size-4 rounded-full border border-ink-3" />}</span>
              {mark && <span aria-hidden>{mark}</span>}
              {/* Isolated, not `dir="auto"` on the span: a right to left name stays beside its ring. */}
              <span className="min-w-0 flex-1 truncate">
                <bdi>{name(o.value)}</bdi>
              </span>
              <span className="text-small text-ink-3 tabular-nums">{o.count}</span>
            </button>
          );
        })}
      </section>
    );
  };
  return (
    <Sheet
      open
      size="small"
      title={t('trackedStories.filter.open')}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="text"
            onClick={() => {
              setTyped('');
              onChange(NO_PICK);
            }}
          >
            {t('trackedStories.filter.clear')}
          </Button>
          <Button onClick={onClose}>{t('trackedStories.filter.show', { count })}</Button>
        </>
      }
    >
      <input
        type="search"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        aria-label={t('trackedStories.filter.search')}
        placeholder={t('trackedStories.filter.search')}
        className="min-h-10 w-full rounded-full border border-line bg-surface px-4 text-body text-ink outline-none focus:border-ink-3"
      />
      {section('country', t('trackedStories.filter.countries'), countries, filterCountry, (v) => v, t('trackedStories.filter.noCountries'))}
      {section('language', t('library.stats.languages'), languages, languageName, ownName)}
      {section('publication', t('explore.sides.publications'), publications, (v) => v, (v) => v, t('trackedStories.filter.noPublications'))}
    </Sheet>
  );
}
