'use client';

// The pieces both kinds of the News server screen are made of.
import { useState, type ReactNode } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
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

/** The mark, the state word and its one line, with the buttons at the end of the row where there is room. */
export function State({ mark, word, lines, children }: { mark: ReactNode; word: string; lines: (string | null | false)[]; children?: ReactNode }) {
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center gap-4">
        {/* The frame is drawn inside its box: pulled out, it lines up with what stands below. */}
        {mark && <span className="-ms-4">{mark}</span>}
        <div role="status" className="min-w-0 flex-1 basis-48">
          <p className="text-page text-balance">{word}</p>
          {lines.map((line) => line && <p key={line} className="max-w-[68ch] text-body text-pretty text-ink-2">{line}</p>)}
        </div>
        {children && <div className="flex w-full flex-wrap items-center gap-2 empty:hidden @min-[440px]:ms-auto @min-[440px]:w-auto">{children}</div>}
      </div>
    </div>
  );
}

/** Publications to the news server to Mera News, with what goes on between. `working`: the first stretch is at work. */
export function ArrowLine({ nodes, links, working }: { nodes: [string, string, string]; links: [string, string]; working?: boolean }) {
  const glyphs = [<Icon key="p" name="newspaper" size={20} />, <Icon key="s" name="dns" size={20} />, <MeraMark key="a" size={28} />];
  return (
    <div className="@container">
      <ol aria-label={t('web.newsServer.screen.arrow.label')} className="flex flex-col gap-1 @min-[440px]:flex-row @min-[440px]:items-start @min-[440px]:text-center @min-[440px]:justify-between">
        {nodes.map((node, i) => (
          <li key={node} className={cn('flex min-w-0 flex-col gap-1 @min-[440px]:flex-row @min-[440px]:items-start', i > 0 && '@min-[440px]:flex-1')}>
            {i > 0 && (
              <span className="flex flex-row-reverse items-center justify-end gap-3 text-caption text-ink-3 tabular-nums @min-[440px]:relative @min-[440px]:h-12 @min-[440px]:flex-1">
                <span className="whitespace-nowrap @min-[440px]:absolute @min-[440px]:top-[30px] @min-[440px]:left-1/2 @min-[440px]:-translate-x-1/2">{links[i - 1]}</span>
                <span aria-hidden className="flex w-7 justify-center @min-[440px]:hidden">
                  <Icon name="expand-more" size={16} />
                </span>
                <span aria-hidden className="absolute -inset-x-5 top-4 hidden h-4 items-center @min-[440px]:flex">
                  <span className="h-px flex-1 bg-line" />
                  <Icon name="chevron-right" size={16} className="-ms-1.5 rtl:-scale-x-100" />
                  {working && i === 1 && (
                    <svg viewBox="0 0 100 2" preserveAspectRatio="none" className="m absolute inset-x-0 top-[7px] h-0.5 w-full text-work rtl:-scale-x-100">
                      <path className="mm-s mm-hr-s" pathLength="100" d="M0 1H100" strokeWidth="2" />
                    </svg>
                  )}
                </span>
              </span>
            )}
            <span className="flex items-center gap-3 @min-[440px]:flex-col @min-[440px]:gap-1">
              <span aria-hidden className="flex w-7 items-center justify-center text-ink-2 @min-[440px]:h-12">
                {glyphs[i]}
              </span>
              <span className="text-body font-semibold">{node}</span>
            </span>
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
          {/* A waiting update is not trouble. */}
          <Icon name={row.code === 'update' ? 'system-update' : 'warning'} size={20} className={cn('mt-0.5 shrink-0', row.code === 'update' ? 'text-ink-2' : 'text-warning')} />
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
