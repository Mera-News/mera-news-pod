'use client';

import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icon';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { aboutMegabytes, costOf, intervalName, lighter, type Cost, type CostView } from '@/lib/news-cost';
import { SELF_HOST } from './setup-parts';

/** "What it costs", yours beside all of the list, with the actions that make it lighter. */
export interface CostPanelProps {
  publications: number;
  /** How many the whole list has. */
  all: number;
  everyMinutes: number | null;
  server: CostView;
  /** The country "Only 20 from ..." names, and what it does. Left out: the action is not offered. */
  only20?: { country: string; run: () => void };
  onMera?: () => void;
}

const k = 'web.newsServer.cost';

const ROWS: [label: string, value: (c: Cost) => string][] = [
  ['firstRow', (c) => `${c.firstNews}, ${c.firstAll}`],
  ['eachRow', (c) => c.eachFetch],
  ['internetRow', (c) => c.internet],
  ['diskRow', (c) => [c.disk, c.diskGrows].filter(Boolean).join(', ')],
  ['memoryRow', (c) => c.memory],
];

/** The figure a reader compares, apart from what is said about it. */
function Figure({ value }: { value: string }) {
  // The words after the figure would wrap in bold; a language with other words keeps the split at the comma.
  const [, figure, rest] = /^(.+?)(?:, | (?=after |a day|each time|while |or more))(.+)$/.exec(value) ?? [null, value, ''];
  return (
    <>
      <span className="block text-body font-semibold">{figure}</span>
      {rest && <span className="block text-caption text-ink-2">{rest}</span>}
    </>
  );
}

export function CostPanel({ publications, all, everyMinutes, server, only20, onMera }: CostPanelProps): ReactNode {
  const title = everyMinutes === null ? t(`${k}.titleAsk`) : t(`${k}.title`, { every: intervalName(everyMinutes) });
  const columns = [
    ...(publications > 0 && publications < all ? [{ head: t(`${k}.yours`, { n: number(publications) }), cost: costOf(publications, everyMinutes, server) }] : []),
    ...(all > 0 ? [{ head: t(`${k}.all`, { n: number(all) }), cost: costOf(all, everyMinutes, server) }] : []),
  ];
  const shown = columns[0]?.cost;
  const slower =
    server.state !== 'downloaded' && server.bytes !== null && server.modelBytes !== null && server.dataBytes < server.modelBytes ? aboutMegabytes(server.bytes + server.modelBytes) : null;
  const actions = lighter({ publications, everyMinutes, country: only20?.country ?? null }, server).filter((a) => a.id !== 'mera' || onMera);
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-group bg-surface p-4 text-small">
      <h3 className="text-body font-semibold">{title}</h3>
      {shown && (
        <table className="w-full table-fixed text-start align-top">
          <thead>
            <tr>
              <td className="w-20" />
              {columns.map((c) => (
                <th key={c.head} scope="col" className="pb-1 ps-2 text-start font-semibold">
                  {c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, value]) => (
              <tr key={label} className="align-top">
                <th scope="row" className="py-2 text-start font-normal text-ink-2">
                  {t(`${k}.${label}`)}
                </th>
                {columns.map((c) => (
                  <td key={c.head} className="py-2 ps-2 break-words tabular-nums">
                    <Figure value={value(c.cost)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown?.fits && (
        <p className="flex gap-2">
          <Icon name="warning" size={16} className="shrink-0 text-warning" />
          {shown.fits}
        </p>
      )}
      {slower !== null && <p className="text-ink-2">{t(`${k}.slower`, { mb: number(slower) })}</p>}
      {shown && <p className="text-ink-2">{shown.basis}</p>}
      {actions.length > 0 && (
        <div className="flex flex-col border-t border-line pt-2">
          <h4 className="pb-1 font-semibold">{t(`${k}.lighter`)}</h4>
          {actions.map((a) => {
            const cls = 'flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-chip px-2 py-2 text-start hover:bg-raised active:opacity-85';
            const inner = (
              <>
                <span className="min-w-0">
                  <span className="block font-semibold">{a.label}</span>
                  <span className="block text-ink-2">{a.effect}</span>
                </span>
                <Icon name={a.id === 'ownMachine' ? 'open-in-new' : 'chevron-right'} size={16} className="shrink-0 text-ink-2" />
              </>
            );
            return a.id === 'ownMachine' ? (
              <a key={a.id} href={SELF_HOST} target="_blank" rel="noopener noreferrer" className={cls}>
                {inner}
              </a>
            ) : (
              <button key={a.id} type="button" className={cls} onClick={a.id === 'mera' ? onMera : only20?.run}>
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
