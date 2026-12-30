'use client';

// "Choose them myself": countries, languages, what is chosen, search and a pasted address.
import { useMemo, useState, type ReactNode } from 'react';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Menu, MenuItem } from '@/components/ui/menu';
import { PillSwitch } from '@/components/ui/pill-switch';
import type { PublicationList } from '@/lib/api';
import { flag, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { find, first20, sets, type PublicationSet } from '@/lib/publications';

const k = 'web.newsServer.chooser';
const PAGE = 100;

export type ChooserTab = 'countries' | 'languages' | 'chosen';

export interface ChooserProps {
  list: PublicationList;
  rows: ReadonlySet<number>;
  addresses: string[];
  onChange: (rows: ReadonlySet<number>, addresses: string[]) => void;
  mine: readonly string[];
  tab: ChooserTab;
  onTab: (tab: ChooserTab) => void;
}

/** A long list, a page at a time. */
function Paged<T>({ items, children }: { items: T[]; children: (item: T) => ReactNode }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <ul className="flex flex-col">{items.slice(0, shown).map(children)}</ul>
      {items.length > shown && (
        <Button variant="text" size="sm" className="self-start" onClick={() => setShown(shown + PAGE)}>
          {t(`${k}.more`)}
        </Button>
      )}
    </>
  );
}

export function Chooser({ list, rows, addresses, onChange, mine, tab, onTab }: ChooserProps): ReactNode {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<PublicationSet | null>(null);
  const [pasting, setPasting] = useState(false);
  const [address, setAddress] = useState('');
  // Ordered once, so a row does not jump away as its number changes: chosen ones, the reader's own, then by size.
  const [start] = useState(() => rows);
  const countries = useMemo(() => {
    const rank = (s: PublicationSet) => (s.rows.some((i) => start.has(i)) ? 0 : mine.includes(s.code) ? 1 : 2);
    return [...sets(list, 'country')].sort((a, b) => rank(a) - rank(b));
  }, [list, mine, start]);
  const languages = sets(list, 'language');
  const found = useMemo(() => find(list, query), [list, query]);

  const set = (ids: number[], on: boolean) => {
    const next = new Set(rows);
    for (const i of ids) {
      if (on) next.add(i);
      else next.delete(i);
    }
    onChange(next, addresses);
  };

  const setRow = (s: PublicationSet) => {
    const picked = s.rows.filter((i) => rows.has(i));
    const some = first20(list, s, mine);
    const all = s.rows.length;
    const choose = (ids: number[]) => {
      const next = new Set(rows);
      for (const i of s.rows) next.delete(i);
      for (const i of ids) next.add(i);
      onChange(next, addresses);
    };
    const is20 = all > 20 && picked.length === some.length && some.every((i) => rows.has(i));
    const value = !picked.length ? t(`${k}.none`) : picked.length === all ? t(`${k}.all`, { n: number(all) }) : is20 ? t(`${k}.twenty`) : number(picked.length);
    const label = t(`${k}.howMany`, { name: s.name });
    return (
      <li key={`${s.kind}:${s.code}`} className="flex min-h-11 items-center gap-2 border-b border-line">
        <button type="button" onClick={() => setOpen(s)} aria-label={t(`${k}.open`, { name: s.name })} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-2 py-1.5 text-start">
          {s.kind === 'country' && <span aria-hidden>{flag(s.code)}</span>}
          <span className="min-w-0 flex-1">{s.name}</span>
          <span className="text-small text-ink-2 tabular-nums">{picked.length ? t(`${k}.of`, { a: number(picked.length), b: number(all) }) : number(all)}</span>
        </button>
        <Menu
          label={label}
          trigger={
            <button type="button" aria-label={`${label}: ${value}`} className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-line px-3 text-small font-semibold tabular-nums hover:border-ink-3">
              {value}
              <Icon name="expand-more" size={16} />
            </button>
          }
        >
          <MenuItem label={t(`${k}.none`)} checked={!picked.length} onClick={() => choose([])} />
          {all > 20 && <MenuItem label={t(`${k}.twenty`)} checked={is20} onClick={() => choose(some)} />}
          <MenuItem label={t(`${k}.all`, { n: number(all) })} checked={picked.length === all} onClick={() => choose(s.rows)} />
        </Menu>
        <IconButton icon="chevron-right" label={t(`${k}.open`, { name: s.name })} onClick={() => setOpen(s)} className="rtl:-scale-x-100" />
      </li>
    );
  };

  const publication = (i: number) => {
    const [name, , , , site, section] = list.rows[i]!;
    return (
      <li key={i}>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-line py-1">
          <input type="checkbox" checked={rows.has(i)} onChange={(e) => set([i], e.target.checked)} className="size-5 shrink-0 accent-ink" />
          <span className="min-w-0">
            <span className="block break-words">{name}</span>
            <span className="block text-small break-all text-ink-2">{section ? `${site}, ${section}` : site}</span>
          </span>
        </label>
      </li>
    );
  };

  const chosenLine = (key: string, name: string, under: string, remove: () => void) => (
    <li key={key} className="flex min-h-11 items-center gap-2 border-b border-line py-1">
      <span className="min-w-0 flex-1">
        <span className="block break-words">{name}</span>
        <span className="block text-small text-ink-2">{under}</span>
      </span>
      <IconButton icon="close" label={t(`${k}.remove`, { name })} onClick={remove} />
    </li>
  );

  const add = () => {
    const a = address.trim();
    if (!a) return;
    onChange(rows, addresses.includes(a) ? addresses : [...addresses, a]);
    setAddress('');
    setPasting(false);
    setQuery('');
    setOpen(null);
    onTab('chosen');
  };

  const heading = (text: string) => <h4 className="pt-3 pb-1 text-small text-ink-3">{text}</h4>;
  const nothing = !found.publications.length && !found.countries.length && !found.languages.length;
  const chosen = tab === 'chosen' ? [...rows].sort((a, b) => list.rows[a]![0].localeCompare(list.rows[b]![0])) : [];

  return (
    <div className="flex h-[440px] flex-col gap-2 overflow-y-auto overscroll-contain rounded-group border border-line p-3 max-md:h-auto">
      <Input type="search" aria-label={t(`${k}.search`)} placeholder={t(`${k}.search`)} value={query} onChange={(e) => setQuery(e.target.value)} className="shrink-0" />
      {query.trim() ? (
        nothing ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <EmptyScene kind="search" size={96} />
            <p>{t(`${k}.nothing`)}</p>
            <Button variant="outline" size="sm" onClick={() => (setPasting(true), setQuery(''))}>
              {t(`${k}.paste`)}
            </Button>
          </div>
        ) : (
          <div key={query}>
            {found.publications.length > 0 && (
              <>
                {heading(t(`${k}.publications`))}
                <Paged items={found.publications}>{publication}</Paged>
              </>
            )}
            {found.countries.length > 0 && (
              <>
                {heading(t(`${k}.countries`))}
                <ul>{found.countries.map(setRow)}</ul>
              </>
            )}
            {found.languages.length > 0 && (
              <>
                {heading(t(`${k}.languages`))}
                <ul>{found.languages.map(setRow)}</ul>
              </>
            )}
          </div>
        )
      ) : open ? (
        <div key={`${open.kind}:${open.code}`} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="text" size="sm" icon="arrow-back" onClick={() => setOpen(null)}>
              {t(`${k}.${open.kind === 'country' ? 'countries' : 'languages'}`)}
            </Button>
            <h4 className="min-w-0 flex-1 font-semibold">{open.name}</h4>
            <Button variant="outline" size="sm" onClick={() => set(open.rows, true)}>
              {t(`${k}.chooseAll`)}
            </Button>
            <Button variant="outline" size="sm" onClick={() => set(open.rows, false)}>
              {t(`${k}.chooseNone`)}
            </Button>
          </div>
          <Paged items={open.rows}>{publication}</Paged>
        </div>
      ) : (
        <>
          <PillSwitch<ChooserTab>
            label={t('web.newsServer.which.myself')}
            value={tab}
            onChange={onTab}
            fill
            options={[
              { value: 'countries', label: t(`${k}.countries`) },
              { value: 'languages', label: t(`${k}.languages`) },
              { value: 'chosen', label: t(`${k}.chosen`), count: rows.size + addresses.length },
            ]}
          />
          {tab === 'countries' && <ul>{countries.map(setRow)}</ul>}
          {tab === 'languages' && <ul>{languages.map(setRow)}</ul>}
          {tab === 'chosen' &&
            (rows.size + addresses.length ? (
              <>
                <ul>{addresses.map((a) => chosenLine(a, a, t(`${k}.checked`), () => onChange(rows, addresses.filter((x) => x !== a))))}</ul>
                <Paged items={chosen}>{(i) => chosenLine(String(i), list.rows[i]![0], list.rows[i]![4], () => set([i], false))}</Paged>
              </>
            ) : (
              <p className="py-4 text-center text-ink-2">{t(`${k}.nothingChosen`)}</p>
            ))}
        </>
      )}
      {pasting ? (
        <form
          className="flex shrink-0 flex-col gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label htmlFor="news-address" className="text-small text-ink-2">
            {t(`${k}.address`)}
          </label>
          <div className="flex gap-2">
            <Input id="news-address" autoFocus inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
            <Button type="submit" variant="outline" size="sm" disabled={!address.trim()}>
              {t(`${k}.add`)}
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="outline" size="sm" icon="add" className="shrink-0 self-start" onClick={() => setPasting(true)}>
          {t(`${k}.paste`)}
        </Button>
      )}
    </div>
  );
}
