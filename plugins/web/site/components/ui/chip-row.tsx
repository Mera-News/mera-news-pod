'use client';

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ChipIn } from '@/components/motion/controls';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

export interface ChipRowProps {
  label: string;
  value: string | null;
  chips: { id: string; label: string; icon?: IconName; flag?: string; removable?: boolean }[];
  onPick: (id: string) => void;
  onRemove?: (id: string) => void;
  /** `to` is the new position, from 0. */
  onMove?: (id: string, to: number) => void;
  className?: string;
}
/** Chips in one line that scrolls sideways. With `onMove`, drag a removable chip or press Alt and an arrow. */
export function ChipRow({ label, value, chips, onPick, onRemove, onMove, className }: ChipRowProps): ReactNode {
  const row = useRef<HTMLDivElement>(null);
  const dragged = useRef<string | null>(null);
  useEffect(() => {
    row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const chip = chips[i]!;
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = i + step * (getComputedStyle(e.currentTarget).direction === 'rtl' ? -1 : 1);
    if (!chips[to]) return;
    if (e.altKey) {
      if (chip.removable && chips[to]!.removable) onMove?.(chip.id, to);
    } else {
      onPick(chips[to]!.id);
      (row.current?.querySelectorAll('[role="tab"]')[to] as HTMLElement).focus();
    }
  };
  return (
    <div ref={row} role="tablist" aria-label={label} className={cn('flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]', className)}>
      {chips.map((chip, i) => {
        const on = chip.id === value;
        return (
          <ChipIn key={chip.id}>
            <div
              role="presentation"
              draggable={!!onMove && chip.removable}
              onDragStart={() => (dragged.current = chip.id)}
              onDragOver={(e) => onMove && chip.removable && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged.current && dragged.current !== chip.id) onMove?.(dragged.current, i);
                dragged.current = null;
              }}
              className={cn('group flex h-9 shrink-0 items-center rounded-full border whitespace-nowrap', on ? 'border-ink bg-ink text-on-accent' : 'border-line text-ink hover:border-ink-3')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={t('nav.pillA11y', { label: chip.label, index: i + 1, count: chips.length })}
                tabIndex={on || (value === null && i === 0) ? 0 : -1}
                onClick={() => onPick(chip.id)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={cn('flex h-full cursor-pointer items-center gap-1.5 rounded-full ps-3.5 text-body', chip.removable ? 'pe-1' : 'pe-3.5')}
              >
                {chip.flag && <span aria-hidden className="text-[0.8125rem]">{chip.flag}</span>}
                {chip.icon && <Icon name={chip.icon} size={16} />}
                {chip.label}
              </button>
              {chip.removable && onRemove && (
                <button
                  type="button"
                  aria-label={t('nav.arrange.removeA11y', { name: chip.label })}
                  onClick={() => onRemove(chip.id)}
                  className="me-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          </ChipIn>
        );
      })}
    </div>
  );
}
