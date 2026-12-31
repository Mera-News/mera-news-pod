'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { ChipIn } from '@/components/motion/controls';
import { Icon, type IconName } from '@/components/ui/icon';
import type { ExploreTab } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { stepped } from './logic';

const KIND_ICON: Partial<Record<ExploreTab['kind'], IconName>> = { world: 'public', region: 'place', town: 'place', publication: 'newspaper' };

/** The mark before a tab's name: a country's flag, a pin for a town, a globe for World. */
export const tabMark = (tab: ExploreTab) => ({ icon: KIND_ICON[tab.kind], flag: tab.kind === 'country' ? tab.flag : undefined });

/** The open side's tabs as rows. Drag to reorder, or Alt with an arrow; Delete removes. */
export function TabList({
  label,
  tabs,
  open,
  onPick,
  onRemove,
  onMove,
}: {
  label: string;
  tabs: ExploreTab[];
  open: number;
  onPick(at: number): void;
  onRemove(tab: ExploreTab): void;
  onMove(id: string, to: number): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // The row being dragged and the row it is over.
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const tab = tabs[i]!;
    if (e.key === 'Delete' && tab.removable) return onRemove(tab);
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = stepped(i, e.key === 'ArrowUp' ? -1 : 1, tabs.length);
    if (to === i) return;
    if (e.altKey) return onMove(tab.id, to);
    onPick(to);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-orientation="vertical" aria-label={label} className="flex flex-col px-2">
      {tabs.map((tab, i) => {
        const on = i === open;
        const { icon, flag } = tabMark(tab);
        // A row moved down lands under the one it is over, a row moved up lands above it.
        const lands = drag && drag.over === i && drag.from !== i ? (drag.from < i ? 'bottom-0' : 'top-0') : null;
        return (
          <ChipIn key={tab.id}>
            <div
              role="presentation"
              draggable
              onDragStart={() => setDrag({ from: i, over: i })}
              onDragOver={(e) => {
                e.preventDefault();
                if (drag && drag.over !== i) setDrag({ ...drag, over: i });
              }}
              onDragEnd={() => setDrag(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (drag && drag.from !== i) onMove(tabs[drag.from]!.id, i);
                setDrag(null);
              }}
              className={cn('group relative flex min-h-12 w-full items-center gap-1 rounded-chip pe-1 hover:bg-raised', on && 'bg-raised', drag?.from === i && 'opacity-45')}
            >
              {lands && <span aria-hidden className={cn('pointer-events-none absolute inset-x-0 h-0.5 bg-ink', lands)} />}
              {on && <span aria-hidden className="pointer-events-none absolute inset-y-2.5 start-0 w-0.5 bg-ink" />}
              <button
                type="button"
                role="tab"
                aria-selected={on}
                aria-current={on || undefined}
                aria-label={t('nav.pillA11y', { label: tab.full, index: i + 1, count: tabs.length })}
                tabIndex={on ? 0 : -1}
                onClick={() => onPick(i)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className="flex min-h-12 min-w-0 flex-1 cursor-grab items-center gap-3 rounded-chip py-2 ps-3 text-start text-body"
              >
                {flag && <span aria-hidden className="w-5 shrink-0 text-center">{flag}</span>}
                {icon && <Icon name={icon} size={20} className="shrink-0 text-ink-2" />}
                <span className="min-w-0 flex-1 break-words">{tab.label}</span>
              </button>
              {tab.removable && (
                <button
                  type="button"
                  aria-label={t('nav.arrange.removeA11y', { name: tab.label })}
                  onClick={() => onRemove(tab)}
                  className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-surface [@media(hover:none)]:opacity-100"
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
