'use client';

import { Popover } from '@base-ui/react/popover';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import type { PublicationList } from '@/lib/api';
import { flag, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { allLine } from '@/lib/news-cost';
import { chosenRows, find, sets, type PublicationSet, type Selection } from '@/lib/publications';
import { Chooser, type ChooserTab } from './setup-chooser';

const k = 'web.newsServer.which';

/** "20 from each country you choose", "Choose them myself" with its chooser, and "All". */
export interface PublicationChoicesProps {
  list: PublicationList;
  value: Selection;
  onChange: (next: Selection) => void;
  /** The reader's countries, alpha-3. */
  mine: readonly string[];
  everyMinutes: number | null;
}

function AddCountry({ list, have, onPick }: { list: PublicationList; have: Set<string>; onPick: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const found = (query.trim() ? find(list, query).countries : sets(list, 'country')).filter((s) => !have.has(s.code));
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setQuery('');
      }}
    >
      <Popover.Trigger render={<Button variant="outline" size="sm" icon="add" />}>{t(`${k}.addCountry`)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} align="start" collisionPadding={8} className="z-50">
          <Popover.Popup data-overlay aria-label={t(`${k}.addCountry`)} className="flex max-h-[min(360px,var(--available-height))] w-[280px] flex-col gap-1 rounded-group border border-line bg-base p-2 shadow-[0_8px_16px_rgb(0_0_0/0.35)]">
            <Input type="search" aria-label={t(`${k}.searchCountries`)} placeholder={t(`${k}.searchCountries`)} value={query} onChange={(e) => setQuery(e.target.value)} className="shrink-0" />
            <div className="min-h-0 overflow-y-auto">
              {found.map((s) => (
                <button
                  key={s.code}
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-chip px-3 text-start text-body hover:bg-surface"
                  onClick={() => {
                    setOpen(false);
                    onPick(s.code);
                  }}
                >
                  <span aria-hidden>{flag(s.code)}</span>
                  <span className="min-w-0 flex-1">{s.name}</span>
                  <span className="text-small text-ink-2">{number(s.rows.length)}</span>
                </button>
              ))}
              {found.length === 0 && <p className="px-3 py-2 text-small text-ink-2">{t(`${k}.noCountry`)}</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Way({ name, checked, label, recommended, onPick, children }: { name: string; checked: boolean; label: string; recommended?: boolean; onPick: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="radio" name={name} checked={checked} onChange={onPick} className="size-5 shrink-0 accent-ink" />
        <span className="min-w-0 flex-1 text-title">{label}</span>
        {recommended && <span className="text-caption text-ink-2">{t('web.newsServer.choice.recommended')}</span>}
      </label>
      {children && <div className="flex flex-col gap-2 ps-8">{children}</div>}
    </div>
  );
}

export function PublicationChoices({ list, value, onChange, mine, everyMinutes }: PublicationChoicesProps): ReactNode {
  const name = useId();
  const [tab, setTab] = useState<ChooserTab>('countries');
  const chosenSets = value.sets.flatMap(({ kind, code }) => sets(list, kind).find((s) => s.code === code) ?? []);
  const twenty = chosenRows(list, { ...value, way: 'twenty' }, mine);
  const languageOnly = chosenSets.length > 0 && chosenSets.every((s) => s.kind === 'language');
  const names = [...twenty].slice(0, 5).map((i) => list.rows[i]![0]).join(', ');
  // What was chosen in the first choice is what "myself" starts from: nothing counts twice.
  const myself = () => onChange({ ...value, way: 'myself', rows: value.rows.size || value.addresses.length ? value.rows : twenty });
  const chip = (s: PublicationSet) => (s.rows.length < 20 ? t(`${k}.fewer`, { name: s.name, n: number(s.rows.length) }) : s.name);
  return (
    <div role="radiogroup" aria-label={t(`${k}.title`)} className="flex flex-col gap-3">
      <Way
        name={name}
        checked={value.way === 'twenty'}
        label={languageOnly ? t(`${k}.twentyLanguage`, { language: chosenSets.map((s) => s.name).join(', ') }) : t(`${k}.twenty`)}
        recommended
        onPick={() => onChange({ ...value, way: 'twenty' })}
      >
        {value.way === 'twenty' && list.rows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {chosenSets.map((s) => (
                <span key={`${s.kind}:${s.code}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line ps-3.5 pe-1">
                  {s.kind === 'country' && <span aria-hidden>{flag(s.code)}</span>}
                  {chip(s)}
                  <button
                    type="button"
                    aria-label={t(`${k}.removeSet`, { name: s.name })}
                    onClick={() => onChange({ ...value, sets: value.sets.filter((x) => x.kind !== s.kind || x.code !== s.code) })}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full hover:bg-surface"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </span>
              ))}
              <AddCountry list={list} have={new Set(value.sets.map((s) => s.code))} onPick={(code) => onChange({ ...value, sets: [...value.sets, { kind: 'country', code }] })} />
            </div>
            {twenty.size > 0 && (
              <p className="text-small text-ink-2">
                {twenty.size > 5 ? t(`${k}.more`, { names, n: number(twenty.size - 5) }) : names}{' '}
                <button
                  type="button"
                  className="cursor-pointer text-info hover:underline"
                  onClick={() => {
                    setTab('chosen');
                    onChange({ ...value, way: 'myself', rows: twenty });
                  }}
                >
                  {t(`${k}.seeAll`)}
                </button>
              </p>
            )}
          </>
        )}
      </Way>
      <Way name={name} checked={value.way === 'myself'} label={t(`${k}.myself`)} onPick={myself}>
        {value.way === 'myself' && list.rows.length === 0 && <p className="text-small text-ink-2">{t(`${k}.noList`)}</p>}
        {value.way === 'myself' && <Chooser list={list} rows={value.rows} addresses={value.addresses} mine={mine} tab={tab} onTab={setTab} onChange={(rows, addresses) => onChange({ ...value, rows, addresses })} />}
      </Way>
      {list.rows.length > 0 && (
        <Way name={name} checked={value.way === 'all'} label={t(`${k}.all`, { n: number(list.rows.length) })} onPick={() => onChange({ ...value, way: 'all' })}>
          <p className="text-small text-ink-2">{allLine(list.rows.length, everyMinutes)}</p>
        </Way>
      )}
    </div>
  );
}
