// The guides menu's rules (the app's), and which guides this browser has finished.
import { useSyncExternalStore } from 'react';
import { GUIDES } from './chapters';
import type { GuideLevel } from './types';

/** Basic guides to finish before "Go deeper" is drawn. */
const UNLOCK = 3;

export function menuModel(completed: ReadonlySet<string>) {
  const basics = GUIDES.filter((g) => g.level === 'basic' && completed.has(g.id)).length;
  const levels: GuideLevel[] = basics >= UNLOCK ? ['basic', 'advanced'] : ['basic'];
  return {
    sections: levels.map((level) => ({ level, guides: GUIDES.filter((g) => g.level === level) })),
    done: GUIDES.filter((g) => completed.has(g.id)).length,
    total: GUIDES.length,
    remaining: Math.max(0, UNLOCK - basics),
  };
}

const KEY = 'mera:guides-done';
const NONE: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
let completed: ReadonlySet<string> | null = null;

function read(): ReadonlySet<string> {
  if (completed) return completed;
  try {
    return (completed = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]));
  } catch {
    // No storage, or something else is in it: nothing is done yet.
    return (completed = NONE);
  }
}

export function markCompleted(id: string): void {
  if (read().has(id)) return;
  completed = new Set([...read(), id]);
  try {
    localStorage.setItem(KEY, JSON.stringify([...completed]));
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((l) => l());
}

export const useCompleted = (): ReadonlySet<string> =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => NONE,
  );
