'use client';

// The pieces both kinds of the News server screen are made of.
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { ApiError, useWrite, type NewsHealth } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface Act {
  /** The control at work. */
  busy: string | null;
  error: { id: string; message: string; next: string } | null;
  /** Sends a change, then asks for everything anew. `id` is the control it came from. */
  post(id: string, route: string, body?: object, then?: () => void): void;
}

export function useAct(reload: () => Promise<void>): Act {
  const write = useWrite();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Act['error']>(null);
  return {
    busy,
    error,
    post(id, route, body = {}, then) {
      setBusy(id);
      setError(null);
      void write(route, body)
        .then(async () => {
          await reload();
          then?.();
        })
        .catch((e: unknown) => setError({ id, message: e instanceof Error ? e.message : t('common.tryAgain'), next: e instanceof ApiError ? e.next : '' }))
        .finally(() => setBusy(null));
    },
  };
}

/** The error of one control, under it. */
export function ActError({ act, id }: { act: Act; id: string | string[] }) {
  if (!act.error || ![id].flat().includes(act.error.id)) return null;
  return (
    <p role="alert" className="px-3 py-1 text-small text-negative">
      {act.error.message} {act.error.next}
    </p>
  );
}

/** The mark, the state word and its one line, then the buttons. */
export function State({ mark, word, lines, children }: { mark: ReactNode; word: string; lines: (string | null | false)[]; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        {mark}
        <div role="status" className="min-w-[60%] flex-1">
          <p className="text-page text-balance">{word}</p>
          {lines.map((line) => line && <p key={line} className="max-w-[68ch] text-body text-pretty text-ink-2">{line}</p>)}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Publications to the news server to Mera News, with what goes on between. */
export function ArrowLine({ nodes, links }: { nodes: [string, string, string]; links: [string, string] }) {
  return (
    <div className="@container">
      <ol aria-label={t('web.newsServer.screen.arrow.label')} className="flex flex-col items-center gap-1 text-center @min-[440px]:flex-row @min-[440px]:justify-between @min-[440px]:gap-2">
        {nodes.map((node, i) => (
          <li key={node} className={cn('flex min-w-0 flex-col items-center gap-1 @min-[440px]:flex-row @min-[440px]:gap-2', i > 0 && '@min-[440px]:flex-1')}>
            {i > 0 && (
              <span className="flex flex-col items-center gap-1 text-caption text-ink-3 tabular-nums @min-[440px]:flex-1">
                <span>{links[i - 1]}</span>
                <Icon name="expand-more" size={16} className="@min-[440px]:hidden" />
                <span aria-hidden className="hidden w-full items-center @min-[440px]:flex">
                  <span className="h-px flex-1 bg-line" />
                  <Icon name="chevron-right" size={16} className="-ms-1.5 rtl:-scale-x-100" />
                </span>
              </span>
            )}
            <span className="text-body font-semibold">{node}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export interface ProblemAction {
  label: string;
  href?: string;
  run?: (at: HTMLElement) => void;
}

/** Worst first, at most three, each one sentence with its action. */
export function Problems({ rows, act }: { rows: { code: NewsHealth['problems'][number]['code']; text: string; actions: ProblemAction[] }[]; act: Act }) {
  if (!rows.length) return null;
  return (
    <ul className="flex flex-col gap-3">
      {rows.slice(0, 3).map((row) => (
        <li key={row.code} className="flex gap-3">
          <Icon name="warning" size={20} className="mt-0.5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="max-w-[68ch] text-body">{row.text}</p>
            <div className="flex flex-wrap items-center gap-x-4">
              {row.actions.map((a) =>
                a.href ? (
                  <a key={a.label} href={a.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-body font-semibold underline">
                    {a.label}
                    <Icon name="open-in-new" size={16} />
                  </a>
                ) : (
                  <Button key={a.label} variant="text" size="sm" className="-mx-3.5 text-ink underline" busy={act.busy === row.code} onClick={(e) => a.run!(e.currentTarget)}>
                    {a.label}
                  </Button>
                ),
              )}
            </div>
            <ActError act={act} id={row.code} />
          </div>
        </li>
      ))}
    </ul>
  );
}
