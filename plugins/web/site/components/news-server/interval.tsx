'use client';

import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/icon';
import { Menu, MenuItem } from '@/components/ui/menu';
import { t } from '@/lib/i18n';
import { costOf, everyLabel, type CostView } from '@/lib/news-cost';

const CHOICES = [30, 60, 180, 360, 720, 1440];

/** The pill "Every 30 minutes", each choice with its cost. */
export interface IntervalMenuProps {
  value: number | null;
  publications: number;
  server: CostView;
  /** Also "Only when you ask", last. */
  withAsk?: boolean;
  /** Said on top of the menu. */
  note?: string;
  disabled?: boolean;
  onChange: (everyMinutes: number | null) => void;
}
export function IntervalMenu({ value, publications, server, withAsk, note, disabled, onChange }: IntervalMenuProps): ReactNode {
  const label = t('web.newsServer.when.interval');
  return (
    <Menu
      label={label}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label}: ${everyLabel(value)}`}
          className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 text-body font-semibold hover:border-ink-3 active:opacity-85 disabled:cursor-default disabled:opacity-45"
        >
          {everyLabel(value)}
          <Icon name="expand-more" size={16} />
        </button>
      }
    >
      {note && <p className="px-3 py-2 text-small text-ink-2">{note}</p>}
      {[...CHOICES, ...(withAsk ? [null] : [])].map((minutes) => (
        <MenuItem key={minutes ?? 0} label={everyLabel(minutes)} hint={costOf(publications, minutes, server).internet} checked={minutes === value} onClick={() => onChange(minutes)} />
      ))}
    </Menu>
  );
}
