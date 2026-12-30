'use client';

import { useSyncExternalStore } from 'react';

export type ToastTone = 'success' | 'info' | 'warning' | 'error' | 'neutral';
export interface ToastRequest {
  tone?: ToastTone;
  title: string;
  body?: string;
  /** Shows "Undo", then "Change undone". */
  undo?: () => Promise<void>;
  action?: { label: string; run(): void };
  /** Closed without undo. */
  onGone?: () => void;
}
export type ToastItem = ToastRequest & { id: number };

// One shows at a time and the rest wait, first in first out.
let queue: ToastItem[] = [];
let made = 0;
const listeners = new Set<() => void>();
const set = (next: ToastItem[]) => {
  queue = next;
  listeners.forEach((l) => l());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function toast(t: ToastRequest): void {
  // The same notice asked twice (a locked row clicked again) is shown once.
  if (!t.undo && !t.action && !t.onGone && queue.some((q) => q.title === t.title && q.body === t.body)) return;
  set([...queue, { ...t, id: ++made }]);
}

/** The Toaster only. */
export const dropToast = (id: number) => set(queue.filter((q) => q.id !== id));
export const useToast = () =>
  useSyncExternalStore(
    subscribe,
    () => queue[0] ?? null,
    () => null,
  );
