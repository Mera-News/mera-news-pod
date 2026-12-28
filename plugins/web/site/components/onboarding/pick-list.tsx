'use client';

import { t } from '@/lib/onboarding-copy';

/** The follow and fact pages ask for matches this long after the last key, from this many characters. */
export const MATCH_PAUSE_MS = 500;
export const MATCH_MIN_CHARS = 3;

export interface PickRow {
  key: string;
  label: string;
  onPick: () => void;
  /** Mera's version: screen readers hear "Suggested by Mera". */
  fromMera?: boolean;
}

/**
 * Rows to pick from under the blank, with an optional faint line over them. The caller puts the
 * reader's own words first. While Mera writes, a placeholder under the rows holds the place of the
 * rows to come, so a row already shown never moves when Mera's land.
 */
export function PickList({ rows, line, loading = false, label }: { rows: readonly PickRow[]; line?: string; loading?: boolean; label: string }) {
  return (
    <div className="flex flex-col">
      {line && <p className="pb-1 text-[14px] text-muted-foreground">{line}</p>}
      <ul aria-label={label} className="flex flex-col">
        {rows.map((row) => (
          <li key={row.key} className="border-b last:border-b-0">
            <button
              type="button"
              onClick={row.onPick}
              aria-label={row.fromMera ? `${row.label}, ${t('onboarding.v2.facts.suggestedByMera')}` : undefined}
              className="flex min-h-[52px] w-full items-center py-2 text-left text-[17px] leading-snug transition-colors hover:text-accent-foreground"
            >
              {row.label}
            </button>
          </li>
        ))}
        {loading && (
          <li role="progressbar" aria-label={t('common.loading')} className="flex flex-col">
            {['w-[92%]', 'w-[76%]', 'w-[60%]'].map((w) => (
              <div key={w} className="flex min-h-[52px] items-center border-b last:border-b-0">
                <div className={`h-3.5 animate-pulse rounded-full bg-muted ${w}`} />
              </div>
            ))}
          </li>
        )}
      </ul>
    </div>
  );
}
