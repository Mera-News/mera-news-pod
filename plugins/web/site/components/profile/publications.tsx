'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { ChipRow } from '@/components/ui/chip-row';
import { Empty } from '@/components/ui/empty';
import { Icon, type IconName } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { More } from '@/components/ui/more';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type CountryRow, type Page, type PublicationChoice, type PublicationRow } from '@/lib/api';
import { useAddress } from '@/lib/address';
import { countryName } from '@/lib/format';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

interface Lists {
  publications: PublicationRow[];
  countries: CountryRow[];
}
type Filter = 'all' | 'preferred' | 'hidden' | 'subscribed';
const FILTERS: [Filter, string][] = [
  ['all', 'facts.page.filterAll'],
  ['preferred', 'publicationPage.preferred'],
  ['hidden', 'publicationPage.notPreferred'],
  ['subscribed', 'publicationPage.subscribed'],
];
const inFilter = (filter: Filter, choice: PublicationChoice) => filter === 'all' || choice === filter || (filter === 'preferred' && choice === 'subscribed');
const keyOf = (p: PublicationRow) => p.publisherId ?? `${p.name} ${p.country}`;
const failed = () => toast({ tone: 'error', title: t('you.sources.saveError') });

/** The Publications list: what the reader prefers, hides or subscribes to. `in` shows one preferred country's. */
export function PublicationsView(): ReactNode {
  const inCountry = useAddress().get('in');
  return inCountry ? <CountryPublications alpha3={inCountry} /> : <Mine />;
}

function Mine() {
  const address = useAddress();
  const post = useWrite();
  const mine = useRead<Lists>('/api/publications/', { live: true });
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const searching = text.trim().length > 0;
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const find = useRead<Lists>(query.length >= 2 ? '/api/publications/find/' : null, { body: { text: query } });
  // The rows of the search before stay until the new ones land.
  const [found, setFound] = useState<Lists | null>(null);
  useEffect(() => {
    if (find.data) setFound(find.data);
  }, [find.data]);
  useEffect(() => {
    if (!searching) setFound(null);
  }, [searching]);
  const { reload } = mine;
  const { reload: findAgain } = find;
  const changed = useCallback(() => Promise.all([reload(), findAgain()]), [reload, findAgain]);

  const dropCountry = async (c: CountryRow) => {
    try {
      const { undo } = await post<{ undo: string }>('/api/publications/drop-country/', { alpha3: c.alpha3 });
      await changed();
      toast({ title: t('you.sources.countryCleared', { country: c.name }), undo: () => post('/api/undo/', { undo }).then(changed).then(() => {}) });
    } catch {
      failed();
    }
  };

  const rows = mine.data?.publications ?? [];
  const countries = mine.data?.countries ?? [];
  const any = rows.length > 0 || countries.length > 0;
  const shown = rows.filter((r) => inFilter(filter, r.choice));
  const shownCountries = filter === 'all' || filter === 'preferred' ? countries : [];
  const countryRow = (c: CountryRow, remove: boolean) => (
    <li key={`country-${c.alpha3}`} className="flex min-h-14 items-center gap-2 border-b border-line">
      <button type="button" onClick={() => address.go({ in: c.alpha3 })} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 text-start text-body font-semibold">
        <span aria-hidden>{c.flag}</span>
        {c.name}
      </button>
      {remove ? (
        <IconButton icon="close" label={t('you.fact.places.remove', { place: c.name })} onClick={() => void dropCountry(c)} />
      ) : (
        <Icon name="chevron-right" size={20} className="text-ink-2 rtl:-scale-x-100" />
      )}
    </li>
  );

  return (
    <>
      <PaneHeader title={t('you.sources.title')} />
      <div className="flex w-full max-w-180 flex-col gap-3 px-4 md:px-5">
        <Input type="search" aria-label={t('you.sources.find')} placeholder={t('you.sources.find')} value={text} onChange={(e) => setText(e.target.value)} />
        {!searching && rows.length > 0 && (
          <ChipRow label={t('you.sources.title')} value={filter} chips={FILTERS.map(([id, key]) => ({ id, label: t(key) }))} onPick={(id) => setFilter(id as Filter)} />
        )}
        {searching ? (
          text.trim().length < 2 ? (
            <Note>{t('subscriptions.searchTooShort')}</Note>
          ) : find.error ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-6">
              <Note>{t('subscriptions.searchError')}</Note>
              <Button variant="outline" size="sm" onClick={() => void find.reload()}>
                {t('auth.tryAgain')}
              </Button>
            </div>
          ) : !found ? (
            <Note>{t('subscriptions.searchInFlight')}</Note>
          ) : found.countries.length + found.publications.length === 0 ? (
            <Note>{t('subscriptions.searchNoResults')}</Note>
          ) : (
            <ul>
              {found.countries.map((c) => countryRow(c, false))}
              {found.publications.map((p) => (
                <Row key={keyOf(p)} p={p} changed={changed} />
              ))}
            </ul>
          )
        ) : mine.loading ? (
          <RowSkeleton count={4} />
        ) : mine.error && !mine.data ? (
          <Empty
            icon="error-outline"
            title={t('errors.failedToLoad')}
            body={mine.error.message}
            action={
              <Button variant="outline" onClick={() => void mine.reload()}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : !any ? (
          <Empty
            scene="publication"
            title={t('you.sources.empty')}
            action={
              <Link href="/settings/?page=guides&guide=sources" className="text-body font-semibold underline">
                {t('nav.learnMore')}
              </Link>
            }
          />
        ) : (
          <>
            {shown.length + shownCountries.length === 0 ? (
              <Note>{t('you.sources.filterEmpty')}</Note>
            ) : (
              <ul>
                {shownCountries.map((c) => countryRow(c, true))}
                {shown.map((p) => (
                  <Row key={keyOf(p)} p={p} changed={changed} />
                ))}
              </ul>
            )}
            <p className="text-small text-ink-3">{t('you.sources.footnote')}</p>
          </>
        )}
      </div>
    </>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p role="status" className="py-6 text-center text-body text-ink-2">
    {children}
  </p>
);

function CountryPublications({ alpha3 }: { alpha3: string }) {
  const address = useAddress();
  const post = useWrite();
  const [list, setList] = useState<Page<PublicationRow> | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('loading');
  /** `after` null starts over. */
  const load = useCallback(
    async (after: string | null, kept: PublicationRow[] = []) => {
      setState('loading');
      try {
        const next = await post<Page<PublicationRow>>('/api/publications/country/', { alpha3, after });
        setList({ items: [...kept, ...next.items], cursor: next.cursor });
        setState('idle');
      } catch {
        setState('failed');
      }
    },
    [alpha3, post],
  );
  useEffect(() => void load(null), [load]);
  // Only what was changed is asked again: a row keeps its place in a long list.
  const set = (key: string, choice: PublicationChoice) => setList((old) => old && { ...old, items: old.items.map((p) => (keyOf(p) === key ? { ...p, choice, fromCountry: choice === 'preferred' ? countryName(alpha3) : null } : p)) });
  return (
    <>
      <PaneHeader title={countryName(alpha3)} onBack={() => address.go({ in: null })} />
      <div className="w-full max-w-180 px-4 md:px-5">
        {!list && state === 'loading' && <RowSkeleton count={6} />}
        {list && (
          <ul>
            {list.items.map((p) => (
              <Row key={keyOf(p)} p={p} changed={(choice) => void (choice && set(keyOf(p), choice))} />
            ))}
          </ul>
        )}
        {list?.items.length === 0 && <Note>{t('you.sources.filterEmpty')}</Note>}
        {(state === 'failed' || list?.cursor) && <More loading={state === 'loading'} failed={state === 'failed'} onMore={() => void load(list?.cursor ?? null, list?.items)} />}
      </div>
    </>
  );
}

function Toggle({ icon, label, on, muted, disabled, onClick }: { icon: IconName; label: string; on: boolean; muted?: boolean; disabled: boolean; onClick(): void }) {
  return <IconButton icon={icon} label={label} pressed={on && !muted} disabled={disabled} onClick={onClick} className={cn(muted && 'text-ink-3')} />;
}

/** One publication: its name opens its page; the two toggles save at once. */
function Row({ p, changed }: { p: PublicationRow; changed(choice?: PublicationChoice): unknown }) {
  const address = useAddress();
  const post = useWrite();
  const [busy, setBusy] = useState(false);
  const publisher = p.name;
  const preferred = p.choice === 'preferred' || p.choice === 'subscribed';
  const hidden = p.choice === 'hidden';

  const set = async (choice: PublicationChoice) => {
    setBusy(true);
    try {
      const reply = await post<{ choice: PublicationChoice; undo: string }>('/api/publications/set/', { publisherId: p.publisherId, name: p.name, country: p.country, choice });
      await changed(reply.choice);
      const undo = async () => {
        await post('/api/undo/', { undo: reply.undo });
        await changed(p.choice);
      };
      if (choice === 'hidden')
        toast({
          title: t('articleMenu.notPreferredDone', { publisher }),
          undo,
          // With no Undo taken, its stories leave the Feed now.
          onGone: () => void post('/api/publications/keep/', { undo: reply.undo }).catch(() => {}),
        });
      else if (choice === 'none' && preferred) toast({ title: t('personaAudit.summary.cleared', { name: publisher }), undo });
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex min-h-14 items-center gap-2 border-b border-line">
      <button
        type="button"
        onClick={() =>
          address.go({ publication: p.publisherId, name: p.publisherId ? null : p.name, country: p.publisherId ? null : p.country, article: null, from: null, pub: null })
        }
        className="min-w-0 flex-1 cursor-pointer py-2 text-start"
      >
        <span dir="auto" className={cn('block text-[1.25rem] leading-7 font-semibold', hidden && 'text-ink-3')}>
          {p.name}
        </span>
        {p.countryName && (
          <span className="block text-small text-ink-2">
            {p.flag} {p.countryName}
          </span>
        )}
      </button>
      {p.choice === 'subscribed' && (
        <span role="img" aria-label={t('publicationPage.subscribed')} title={t('publicationPage.subscribed')} className="grid size-9 shrink-0 place-items-center">
          <Icon name="card-membership" size={20} />
        </span>
      )}
      <Toggle
        icon="visibility-off"
        label={`${t('publicationPage.notPreferA11y', { publisher })}. ${t('publicationPage.notPreferHint')}`}
        on={hidden}
        disabled={busy}
        onClick={() => void set(hidden ? 'none' : 'hidden')}
      />
      {p.fromCountry ? (
        // Preferred with its country: the star only says so.
        <Toggle
          icon="star"
          label={t('publicationPage.includedWithA11y', { country: p.fromCountry })}
          on
          muted
          disabled={false}
          onClick={() => toast({ title: t('publicationPage.includedWithHelp', { country: p.fromCountry! }) })}
        />
      ) : (
        <Toggle
          icon={preferred ? 'star' : 'star-border'}
          label={t('publicationPage.preferA11y', { publisher })}
          on={preferred}
          disabled={busy}
          onClick={() => void set(preferred ? 'none' : 'preferred')}
        />
      )}
    </li>
  );
}
