'use client';

// "+ Add": the chooser of setup with what is loaded already chosen, what it costs, and what saving changes.
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { useAddress } from '@/lib/address';
import { useWrite, type FeedView, type NewsServerView, type PublicationList } from '@/lib/api';
import { countryName, inSentence, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { chosenRows, type Selection } from '@/lib/publications';
import { PublicationChoices } from './choices';
import { CostPanel } from './cost';

const P = 'web.newsServer.screen.publications';
/** As many as one request removes; adding takes more, and both move the count in the same steps. */
const STEP = 200;

const mostFirst = (codes: (string | null)[]) => {
  const counts = new Map<string, number>();
  for (const c of codes) if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([code]) => code);
};

export function AddPublications({ list, feeds, server, onDone }: { list: PublicationList; feeds: FeedView[]; server: NewsServerView | null; onDone: () => Promise<void> | void }) {
  const post = useWrite();
  const { go } = useAddress();
  const rowOf = useMemo(() => new Map(list.rows.map((row, i) => [row[3], i] as const).reverse()), [list]);
  const mine = useMemo(() => mostFirst(feeds.map((f) => f.countryCode)), [feeds]);
  const loaded = feeds.filter((f) => rowOf.has(f.url));
  const [selection, setSelection] = useState<Selection>(() => ({
    way: 'myself',
    sets: mine.slice(0, 3).map((code) => ({ kind: 'country' as const, code })),
    rows: new Set(loaded.map((f) => rowOf.get(f.url)!)),
    addresses: [],
  }));
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  const chosen = useMemo(() => chosenRows(list, selection, mine), [list, selection, mine]);
  // By address: a few rows share one.
  const urls = new Map([...chosen].map((i) => [list.rows[i]![3], i] as const));
  const have = new Set(loaded.map((f) => f.url));
  const add = [...urls].filter(([url]) => !have.has(url)).map(([, i]) => i);
  const remove = loaded.filter((f) => !urls.has(f.url)).map((f) => f.url);
  // Pasted addresses that are loaded stay: they are removed by their own row.
  const total = urls.size + (feeds.length - loaded.length) + selection.addresses.length;
  const changes = add.length + remove.length + selection.addresses.length;
  const top = mostFirst([...chosen].map((i) => list.rows[i]![1]))[0];

  const save = async () => {
    if (
      remove.length &&
      !(await confirm({
        title: t(`${P}.removeAsk`, { count: remove.length, formatted: number(remove.length) }),
        body: t(`${P}.removeBody`),
        confirm: t(`${P}.removeConfirm`),
        danger: true,
      }))
    )
      return;
    stop.current = false;
    setError(null);
    let done = 0;
    setSaving({ done, total: add.length + remove.length });
    try {
      for (const [key, all] of [
        ['add', add],
        ['remove', remove],
      ] as const) {
        for (let i = 0; i < all.length && !stop.current; i += STEP) {
          const part = all.slice(i, i + STEP);
          await post('/api/sources/change/', { list: list.id, [key]: part });
          setSaving({ done: (done += part.length), total: add.length + remove.length });
        }
      }
      for (const address of selection.addresses) {
        if (stop.current) break;
        await post('/api/sources/add/', { address });
      }
      // A change fetches nothing by itself; a pasted address does.
      if (add.length && !selection.addresses.length) await post('/api/sources/fetch/', {});
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.tryAgain'));
      setSaving(null);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4 px-4 md:px-5">
      {/* The choices are in this page only: an update waits for Save or Cancel. */}
      {changes > 0 && <span hidden data-hold-reload />}
      <PublicationChoices list={list} value={selection} onChange={setSelection} mine={mine} everyMinutes={server?.everyMinutes ?? null} />
      {server && (
        <CostPanel
          publications={total}
          all={list.rows.length}
          everyMinutes={server.everyMinutes}
          server={server}
          only20={total > 20 && top ? { country: inSentence(countryName(top)), run: () => setSelection((s) => ({ ...s, way: 'twenty', sets: [{ kind: 'country', code: top }] })) } : undefined}
          onMera={() => go({ page: 'source', view: null, add: null })}
        />
      )}
      <div className="sticky bottom-0 mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-line bg-base py-3 shadow-[0_48px_0_var(--color-base),0_96px_0_var(--color-base)]">
        <p role="status" className="me-auto text-body text-ink-2 tabular-nums">
          {saving && saving.total > STEP
            ? t(`${P}.saving`, { done: number(saving.done), total: number(saving.total) })
            : total === 0
              ? t(`${P}.chooseFirst`)
              : t(`${P}.adds`, { adds: number(add.length + selection.addresses.length), removes: number(remove.length) })}
        </p>
        {saving && saving.total > STEP ? (
          <Button variant="outline" size="sm" onClick={() => (stop.current = true)}>
            {t(`${P}.stop`)}
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={!!saving} onClick={() => void onDone()}>
            {t('common.cancel')}
          </Button>
        )}
        <Button size="sm" busy={!!saving} disabled={!changes || total === 0} onClick={() => void save()}>
          {t(`${P}.save`)}
        </Button>
        {error && (
          <p role="alert" className="w-full text-small text-negative">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
