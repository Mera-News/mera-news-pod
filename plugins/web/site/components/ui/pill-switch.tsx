'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import { TrackFill } from '@/components/motion/controls';
import { number } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

export interface PillSwitchProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconName; count?: number; dot?: boolean }[];
  onChange: (value: T) => void;
  /** Full width. */
  fill?: boolean;
  className?: string;
}
export function PillSwitch<T extends string>({ label, value, options, onChange, fill, className }: PillSwitchProps<T>): ReactNode {
  const at = options.findIndex((o) => o.value === value);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = (at + (rtl ? -step : step) + options.length) % options.length;
    onChange(options[next]!.value);
    (e.currentTarget.querySelectorAll('[role="tab"]')[next] as HTMLElement).focus();
  };
  return (
    <div className={cn('rounded-full border border-line bg-surface p-[3px]', fill ? 'w-full' : 'w-fit max-w-full', className)}>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="relative grid auto-cols-[minmax(0,1fr)] grid-flow-col">
        <TrackFill index={at} count={options.length} />
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={o.value === value}
            tabIndex={o.value === value ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn('relative flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-1 text-body font-semibold active:opacity-85', !fill && 'md:min-w-30', o.value === value ? 'text-on-accent' : 'text-ink-2')}
          >
            {o.icon && <Icon name={o.icon} size={18} />}
            <span className="truncate">{o.label}</span>
            {o.count !== undefined && <span className="tabular-nums">{number(o.count)}</span>}
            {o.dot && <span aria-hidden className="size-[7px] rounded-full bg-mark" />}
          </button>
        ))}
      </div>
    </div>
  );
}
