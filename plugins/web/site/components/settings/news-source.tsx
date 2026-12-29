'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, useApi, usePost, useRestarting } from '@/components/session';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KEY_PAGE } from '@/lib/key-request';
import { plural } from '@/lib/news';
import { setName, shownSets, type StarterSet } from '@/lib/starters';
import { cn } from '@/lib/utils';

interface Source {
  kind: 'mera' | 'own' | 'other';
  keySaved: boolean;
  supervised: boolean;
  ownSources: boolean;
}

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

function Problem({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px]">
      <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
    </p>
  );
}

const CARD = 'flex flex-col gap-3 rounded-[14px] border bg-card p-4';

/** Where Mera News reads its news from: Mera News with a key, or the sources the person chooses. */
export function NewsSourceChooser({ onSaved }: { onSaved?: () => void }) {
  const get = useApi();
  const post = usePost();
  const restarting = useRestarting();
  const [source, setSource] = useState<Source | null>(null);
  const [changing, setChanging] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    let live = true;
    get<Source>('/api/news-source/').then(
      (s) => live && setSource(s),
      (e) => live && setError(asError(e)),
    );
    return () => {
      live = false;
    };
  }, [get]);

  const save = async (body: { kind: 'mera'; apiKey: string } | { kind: 'own' }) => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ restart: 'now' | 'manual' }>('/api/news-source/', body);
      setKey('');
      setChanging(false);
      if (r.restart === 'now') restarting();
      else setManual(true);
      onSaved?.();
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!source) return error ? <Problem error={error} /> : <div aria-busy aria-hidden className="h-6 w-1/3 animate-pulse rounded bg-muted" />;
  if (manual) return <p role="status">Restart your AI app to use the new source.</p>;

  if (source.kind === 'mera' && source.keySaved && !changing) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p>Your news comes from Mera News.</p>
        <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
          Change
        </Button>
      </div>
    );
  }

  if (source.kind === 'own' && !changing) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p>Your news comes from your own sources.</p>
        <Link href="/sources/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Sources
        </Link>
        <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
          Change
        </Button>
      </div>
    );
  }

  const ownOff = !source.supervised || !source.ownSources;
  return (
    <div className="flex flex-col gap-3">
      <div className={CARD}>
        <p className="font-medium">
          Mera News <span className="text-[13px] font-normal text-muted-foreground">Recommended</span>
        </p>
        <a href={KEY_PAGE} target="_blank" rel="noopener" className={cn(buttonVariants({ variant: 'outline' }), 'self-start')}>
          Get a Mera News key
        </a>
        <label htmlFor="news-key" className="text-[12px] text-muted-foreground">
          Paste the key from the email
        </label>
        <div className="flex max-w-[420px] gap-2">
          <Input id="news-key" type="password" autoComplete="off" spellCheck={false} value={key} disabled={busy} onChange={(e) => setKey(e.target.value)} />
          <Button disabled={busy || key.trim().length < 16} onClick={() => void save({ kind: 'mera', apiKey: key.trim() })}>
            Save
          </Button>
        </div>
      </div>
      <div className={cn(CARD, ownOff && 'opacity-60')}>
        <p className="font-medium">My own sources</p>
        <p className="text-muted-foreground">First setup takes a few minutes. It downloads about 150 MB once.</p>
        {ownOff && (
          <p className="text-[13px]">
            <span className="font-medium">Your own sources need Mera News installed with its one command.</span> <span className="text-muted-foreground">Use Mera News as the source for now.</span>
          </p>
        )}
        <Button variant="outline" className="self-start" disabled={busy || ownOff} onClick={() => void save({ kind: 'own' })}>
          Use my own sources
        </Button>
      </div>
      {changing && (
        <Button variant="ghost" className="self-start" onClick={() => setChanging(false)}>
          Cancel
        </Button>
      )}
      <Problem error={error} />
    </div>
  );
}

/** The first sources of the person's own store: site or feed addresses, one after another, and starter sets by country or language. */
export function StarterPicker({ onDone }: { onDone: () => void }) {
  const get = useApi();
  const post = usePost();
  const [sets, setSets] = useState<StarterSet[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [address, setAddress] = useState('');
  const [added, setAdded] = useState<{ id: string; name: string }[]>([]);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let live = true;
    get<{ sets: StarterSet[] }>('/api/sources/starters/').then(
      (r) => live && setSets(r.sets),
      (e) => live && setError(asError(e)),
    );
    return () => {
      live = false;
    };
  }, [get]);

  const toggle = (sel: string) => setChosen((c) => (c.includes(sel) ? c.filter((x) => x !== sel) : c.length < 20 ? [...c, sel] : c));
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (!address.trim()) return;
    const r = await post<{ feed: { id: string; name: string } }>('/api/sources/add/', { address: address.trim() });
    setAdded((a) => [...a.filter((f) => f.id !== r.feed.id), { id: r.feed.id, name: r.feed.name || address.trim() }]);
    setAddress('');
  };
  const next = () =>
    run(async () => {
      if (chosen.length) await post('/api/sources/starters/', { only: chosen });
      await add();
      onDone();
    });
  const shown = sets ? shownSets(sets, { query, all, locales: navigator.languages, chosen }) : [];

  return (
    <div className="flex max-w-[60ch] flex-col gap-4">
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(add);
        }}
      >
        <label htmlFor="starter-address" className="text-[12px] text-muted-foreground">
          Add a site or feed address
        </label>
        <div className="flex gap-2">
          {/* Read only, not disabled, while it is added: the next address is typed where the last one was. */}
          <Input id="starter-address" inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={500} value={address} readOnly={busy} onChange={(e) => setAddress(e.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || !address.trim()}>
            Add
          </Button>
        </div>
        {added.length > 0 && (
          <ul role="status" className="text-[13px] text-muted-foreground">
            {added.map((f) => (
              <li key={f.id}>Added {f.name}</li>
            ))}
          </ul>
        )}
      </form>
      {sets && (
        <div className="flex flex-col gap-2">
          <Input type="search" aria-label="Search languages and countries" placeholder="Search languages and countries" value={query} onChange={(e) => setQuery(e.target.value)} />
          {/* Scrolls on its own, so Next stays in reach with every set shown. */}
          <div className="flex max-h-[34dvh] flex-wrap content-start gap-2 overflow-y-auto p-px">
            {shown.map((s) => (
              <button
                key={s.selector}
                type="button"
                aria-pressed={chosen.includes(s.selector)}
                disabled={busy}
                onClick={() => toggle(s.selector)}
                className={cn('rounded-full border px-3 py-1.5 text-[13px] transition-colors hover:border-primary/60 aria-pressed:border-primary aria-pressed:bg-muted', 'max-md:min-h-11')}
              >
                {setName(s)} ({plural(s.publications, 'publication')})
              </button>
            ))}
            {shown.length === 0 && <p className="text-muted-foreground">No language or country is called that.</p>}
          </div>
          {!all && !query.trim() && sets.length > shown.length && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
              Show all
            </Button>
          )}
        </div>
      )}
      <Problem error={error} />
      <Button className="self-start" disabled={busy || (!chosen.length && !added.length && !address.trim())} onClick={() => void next()}>
        Next
      </Button>
    </div>
  );
}

/** The News source card on Settings. */
export function NewsSourceSection() {
  return (
    <section aria-labelledby="news-source-title" className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <h2 id="news-source-title" className="text-[17px] font-semibold tracking-[-0.01em]">
        News source
      </h2>
      <NewsSourceChooser />
    </section>
  );
}
