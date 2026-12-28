'use client';

import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BlankSentence } from '@/components/onboarding/blank-sentence';
import { useContinue } from '@/components/onboarding/continue';
import { MATCH_PAUSE_MS } from '@/components/onboarding/pick-list';
import { useOnboardingApi, type Outlet, type StepProps } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';
import { cn } from '@/lib/utils';

const POLL_MS = 2000;
type Row = Outlet & { countryName?: string | null };

/**
 * "Publications I trust ___". Until the reader types, the publications seen so far as masthead rows;
 * typing (2 characters or more) searches every publication. A row click stars it as a preferred source,
 * or takes the star away. Continue is on once one is starred; Skip is the flow's.
 */
export function SourcesStep({ state, onSaved, onDone }: StepProps) {
  const api = useOnboardingApi();
  const [count, setCount] = useState(state.counts.sources);
  // The star each row has after this page's own clicks.
  const [starred, setStarred] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const query = typed.trim();
  useContinue({ enabled: count > 0, onPress: onDone });

  const [outlets, setOutlets] = useState<{ outlets: Outlet[]; loading: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.outlets().then(
        (r) => {
          if (!live) return;
          setOutlets(r);
          if (r.loading) timer = setTimeout(load, POLL_MS);
        },
        () => live && setOutlets({ outlets: [], loading: false }),
      );
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api]);

  const [found, setFound] = useState<{ query: string; rows: Row[] } | null>(null);
  const searching = query.length >= 2;
  useEffect(() => {
    if (!searching) return undefined;
    let live = true;
    const timer = setTimeout(
      () =>
        api.searchSources(query).then(
          (r) => live && setFound({ query, rows: r.publishers }),
          () => live && setFound({ query, rows: [] }),
        ),
      MATCH_PAUSE_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, searching, query]);

  const rows: Row[] = searching ? (found?.query === query ? found.rows : []) : (outlets?.outlets ?? []);
  const loading = searching ? found?.query !== query : !outlets || (outlets.loading && outlets.outlets.length === 0);

  const toggle = async (row: Row) => {
    if (busy) return;
    setBusy(row.id);
    try {
      // The pod keeps the country as given and does not read it; a publication with none is world news.
      const r = await api.toggleSource({ publisherId: row.id, name: row.name, countryCode: row.countryCode || 'GLOBAL' });
      setStarred((s) => ({ ...s, [row.id]: r.starred }));
      setCount(r.counts.sources);
      onSaved();
    } catch {
      // The row keeps its star as it was.
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex w-full max-w-[520px] flex-col gap-[18px] pb-28">
      <BlankSentence
        template={t('onboarding.v2.sources.sentence')}
        value={typed}
        onChange={setTyped}
        fieldLabel={t('onboarding.v2.sources.field')}
        hint={t('onboarding.v2.sources.placeholder')}
        maxLength={200}
        autoFocus
      />
      {loading ? (
        <div role="progressbar" aria-label={t('onboarding.v2.news.reading')} className="flex flex-col">
          {['w-[60%]', 'w-[45%]', 'w-[55%]', 'w-[40%]'].map((w) => (
            <div key={w} className="flex min-h-[56px] items-center border-b last:border-b-0">
              <div className={`h-5 animate-pulse rounded-full bg-muted motion-reduce:animate-none ${w}`} />
            </div>
          ))}
        </div>
      ) : (
        rows.length > 0 && (
          <ul aria-label={t('onboarding.v2.sources.field')} className="flex flex-col">
            {rows.map((row) => {
              const on = starred[row.id] ?? row.starred;
              return (
                <li key={row.id} className="border-b last:border-b-0">
                  <button
                    type="button"
                    onClick={() => void toggle(row)}
                    disabled={busy === row.id}
                    aria-pressed={on}
                    aria-label={t(on ? 'onboarding.v2.sources.unpickA11y' : 'onboarding.v2.sources.pickA11y', { name: row.name })}
                    className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left transition-colors hover:text-accent-foreground"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[19px] font-bold tracking-[-0.01em]">{row.name}</span>
                      {row.countryName && <span className="text-[13px] text-muted-foreground">{row.countryName}</span>}
                    </span>
                    <Star aria-hidden className={cn('size-5 shrink-0 transition-colors', on ? 'fill-primary text-primary' : 'text-muted-foreground')} />
                  </button>
                </li>
              );
            })}
          </ul>
        )
      )}
      <p className="text-[14px] text-muted-foreground">{t('onboarding.v2.sources.cantFind')}</p>
    </div>
  );
}
