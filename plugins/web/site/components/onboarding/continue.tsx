'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/lib/onboarding-copy';
import { cn } from '@/lib/utils';

// The one Continue of the onboarding: a page says what it does with useContinue, the host draws it.
// A page passes null until its news has answered, so Continue is hidden then, never greyed.

export interface ContinueAction {
  onPress: () => void;
  /** False draws it greyed (Sources before a publication is starred). */
  enabled?: boolean;
  /** Defaults to Continue. */
  label?: string;
}

const Context = createContext<((action: ContinueAction | null) => void) | null>(null);

/** Registers this page's Continue, or none; leaving the page takes it away. */
export function useContinue(action: ContinueAction | null): void {
  const set = useContext(Context);
  // onPress is a new closure each render: keep the latest without registering again.
  const press = useRef(action?.onPress);
  useEffect(() => {
    press.current = action?.onPress;
  });
  const has = action !== null;
  const enabled = action?.enabled ?? true;
  const label = action?.label;
  useEffect(() => {
    if (!set) return undefined;
    set(has ? { enabled, label, onPress: () => press.current?.() } : null);
    return () => set(null);
  }, [set, has, enabled, label]);
}

/** Holds the pages and draws the Continue they register: floating bottom right on a computer, full width at the bottom on a phone. */
export function ContinueHost({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<ContinueAction | null>(null);
  return (
    <Context.Provider value={setAction}>
      {children}
      {action && (
        <div className="pointer-events-none fixed right-6 bottom-6 z-30 max-md:inset-x-0 max-md:right-0 max-md:bottom-0 max-md:px-5 max-md:pt-3 max-md:pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <button
            type="button"
            onClick={action.enabled === false ? undefined : action.onPress}
            aria-disabled={action.enabled === false}
            className={cn(
              'pointer-events-auto h-[54px] min-w-[200px] rounded-full border px-8 text-[17px] font-semibold shadow-[0_8px_24px_rgb(0_0_0/0.25)] transition-[opacity,translate,background-color] duration-200 starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none max-md:w-full',
              action.enabled === false ? 'cursor-default border-border bg-card text-muted-foreground shadow-none' : 'border-foreground bg-foreground text-background hover:opacity-90',
            )}
          >
            {action.label ?? t('onboarding.v2.top.continue')}
          </button>
        </div>
      )}
    </Context.Provider>
  );
}
