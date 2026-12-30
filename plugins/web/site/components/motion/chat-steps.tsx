'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { StepGlyph, type StepGlyphKind } from '@/components/glyphs/step-glyph';
import { cn } from '@/lib/utils';

/** A step is seen at work at least this long, so it can be read. */
const HOLD_MS = 800;

export interface ChatStepsProps {
  steps: { id: string; kind: StepGlyphKind | 'pen'; label: string; done: boolean }[];
  answered: boolean;
  className?: string;
}
export function ChatSteps({ steps, answered, className }: ChatStepsProps): ReactNode {
  // Steps that were there at first mount are history: they never fade in, draw or wait.
  const [history] = useState(() => new Set(steps.map((s) => s.id)));
  const [finished] = useState(() => new Set(steps.filter((s) => s.done || answered).map((s) => s.id)));
  const seen = useRef(new Map<string, number>());
  const [, again] = useState(0);
  const now = Date.now();
  let wait = Infinity;
  const rows = steps.map((s) => {
    if (!seen.current.has(s.id)) seen.current.set(s.id, now);
    const left = seen.current.get(s.id)! + HOLD_MS - now;
    // The answer itself is never held back: once it is there, every step is a tick.
    const ticked = answered || finished.has(s.id) || (s.done && left <= 0);
    if (s.done && !ticked) wait = Math.min(wait, left);
    return { ...s, ticked };
  });
  useEffect(() => {
    if (wait === Infinity) return;
    const timer = setTimeout(() => again((n) => n + 1), wait);
    return () => clearTimeout(timer);
  });
  return (
    <div role="status" className={cn('m', className)}>
      <ul className="grid gap-2">
        {rows.map((s) => (
          <li key={s.id} className={cn('flex items-center gap-2.5 text-ink-2', !history.has(s.id) && !answered && 'animate-[mm-in_.16s_linear_backwards]')}>
            <span className="grid size-5 shrink-0 place-items-center">
              {s.ticked ? (
                <span className={finished.has(s.id) ? undefined : 'mm-play'}>
                  <svg width="20" height="20" viewBox="0 0 20 20" className="mm-draw" aria-hidden focusable="false">
                    <path className="mm-s mm-tick" pathLength="1" strokeWidth="1.8" d="M5 10.5l3 3 7-7" />
                  </svg>
                </span>
              ) : s.kind === 'pen' ? (
                <StateGlyph kind="pen" size={20} moving />
              ) : (
                <StepGlyph kind={s.kind} moving />
              )}
            </span>
            <span className="min-w-0">{s.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
