'use client';

import { useSyncExternalStore } from 'react';
import type { ArticleView, StoryFilter } from './api';

/** The dialogs any page may open. On their own tab, Follow and Add a fact are a pane (`add=1`) instead. */
export type SheetRequest =
  | { kind: 'follow'; article?: ArticleView }
  | { kind: 'addFact' }
  | { kind: 'export'; what: 'saved' | 'archive' | 'story'; storyId?: string; filter?: StoryFilter };

let open: SheetRequest | null = null;
const listeners = new Set<() => void>();
const set = (next: SheetRequest | null) => {
  open = next;
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const openSheet = (s: SheetRequest) => set(s);
export const closeSheet = () => set(null);
/** The dialog that is open, or null. */
export const useSheet = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => null,
  );
