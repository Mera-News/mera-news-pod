'use client';

import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { Button } from './button';
import { Sheet } from './sheet';

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  /** The label of a check box under the body. */
  check?: string;
}
type Answer = false | { checked: boolean };
type Asked = ConfirmRequest & { answer: (a: Answer) => void };

let asked: Asked | null = null;
const listeners = new Set<() => void>();
const set = (next: Asked | null) => {
  asked = next;
  listeners.forEach((l) => l());
};

export function confirm(c: ConfirmRequest): Promise<Answer> {
  // A second question takes the first one's place, which counts as a no.
  asked?.answer(false);
  return new Promise((answer) => set({ ...c, answer }));
}

export function ConfirmHost(): ReactNode {
  const ask = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => asked,
    () => null,
  );
  const [checked, setChecked] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  if (!ask) return null;
  const done = (yes: boolean) => {
    set(null);
    ask.answer(yes ? { checked } : false);
    setChecked(false);
  };
  return (
    <Sheet
      open
      size="small"
      title={ask.title}
      onClose={() => done(false)}
      initialFocus={cancel}
      footer={
        <>
          <Button ref={cancel} variant="outline" onClick={() => done(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant={ask.danger ? 'danger' : 'main'} onClick={() => done(true)}>
            {ask.confirm}
          </Button>
        </>
      }
    >
      <div className="text-body text-ink-2">{ask.body}</div>
      {ask.check && (
        <label className="mt-4 flex cursor-pointer items-center gap-3 text-body">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-5 accent-ink" />
          {ask.check}
        </label>
      )}
    </Sheet>
  );
}
