'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useChatRequest } from './chat';
import { useSetup } from './setup';

export interface Layout {
  panes: 1 | 2 | 3;
  rail: 'wide' | 'narrow' | 'none';
  docked: 'chat' | 'setup' | null;
  phone: boolean;
}

export const RAIL_PX = { wide: 208, narrow: 84, none: 0 };
const DOCK_PX = { chat: 400, setup: 360 };

/** The one rule for a window: the pane count follows the free area, not the window. */
export function layoutFor(width: number, { chat, setup }: { chat: boolean; setup: boolean }): Layout {
  const rail = width >= 1600 ? 'wide' : width >= 768 ? 'narrow' : 'none';
  // Under 1024 the chat floats over the page and setup's card stands under it: neither takes room.
  const docked = width < 1024 ? null : setup ? 'setup' : chat ? 'chat' : null;
  const area = width - RAIL_PX[rail] - (docked ? DOCK_PX[docked] : 0);
  const panes = area >= 1100 ? 3 : area >= 740 ? 2 : 1;
  return { panes: setup && panes === 3 ? 2 : panes, rail, docked, phone: width < 768 };
}

const onResize = (fn: () => void) => {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
};

export function useLayout(): Layout {
  const width = useSyncExternalStore(
    onResize,
    () => window.innerWidth,
    () => 1440,
  );
  const chat = useChatRequest() !== null;
  const { on, step } = useSetup();
  // Setup's last page is a page of its own, with no card beside it.
  const setup = on && step !== 'ending';
  return useMemo(() => layoutFor(width, { chat, setup }), [width, chat, setup]);
}
