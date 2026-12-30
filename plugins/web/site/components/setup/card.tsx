'use client';

// The question card: how far, one question, Back and Continue. Its light says how the question went. From
// 1024 px it is a column before the page; under that it stands below the page. Its arrow points at the tab.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SetupLight, SetupRay } from '@/components/motion/setup';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { cardOf, TAB_OF, type Question, type Tone } from '@/lib/setup-lines';
import { cn } from '@/lib/utils';

/** From the green, or a question that starts with the ray, to the ray. */
const RAY_WAIT_MS = 600;
const INK: Record<Tone, string> = { ask: 'var(--work)', added: 'var(--positive)', sure: 'var(--mark)' };
const HALF_ARROW = 7;

/** Where the arrow sits on the card's edge: level with the tab in the rail, or above it in the bottom bar. */
function useArrow(card: React.RefObject<HTMLElement | null>, tab: string | null, edge: 'start' | 'bottom' | null) {
  const [at, setAt] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const box = card.current;
    if (!box || !tab || !edge) return setAt(null);
    const place = () => {
      const item = document.querySelector(`[data-tab="${tab}"]`)?.getBoundingClientRect();
      if (!item) return setAt(null);
      const own = box.getBoundingClientRect();
      // Kept clear of the round corners.
      const within = (n: number, size: number) => Math.min(Math.max(n - HALF_ARROW, 18), size - 32);
      setAt(edge === 'start' ? { top: within(item.top + item.height / 2 - own.top, own.height) } : { left: within(item.left + item.width / 2 - own.left, own.width) });
    };
    place();
    const seen = new ResizeObserver(place);
    seen.observe(box);
    window.addEventListener('resize', place);
    return () => {
      seen.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [card, tab, edge]);
  return at;
}

export interface SetupCardProps {
  step: Question;
  view: ReturnType<typeof cardOf>;
  busy: boolean;
  /** Absent on the first question. */
  onBack?: () => void;
  onContinue: () => void;
}
export function SetupCard({ step, view, busy, onBack, onContinue }: SetupCardProps): ReactNode {
  const { line, more, tone, added, current, total } = view;
  const { docked, phone } = useLayout();
  const card = useRef<HTMLDivElement>(null);
  const edge = docked === 'setup' ? 'start' : phone ? 'bottom' : null;
  const arrow = useArrow(card, added || step === 'feed' ? TAB_OF[step] : null, edge);

  const [greenFor, setGreenFor] = useState<Question | null>(null);
  useEffect(() => {
    if (tone !== 'added') return;
    const timer = setTimeout(() => setGreenFor(step), RAY_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setGreenFor(null);
    };
  }, [tone, step]);

  // The first question has no Back, so the focus that was on it goes to Continue.
  const main = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  const first = !onBack;
  useEffect(() => {
    if (first && pressed.current) main.current?.focus();
    pressed.current = false;
  }, [first]);

  const label = t('onboarding.v2.top.step', { current, total });
  const ink = { '--work': INK[tone] } as CSSProperties;
  return (
    <div className="p-3 min-[1024px]:p-4 min-[1024px]:pt-20">
      <div
        ref={card}
        className="relative flex flex-col gap-3 rounded-[22px] border border-line bg-raised p-5 max-[1023px]:max-h-[30dvh] max-[1023px]:gap-2 max-[1023px]:p-4 dark:border-[#555555]"
      >
        {/* The card's own light, beside the content so the ray inside stays blue. */}
        <div aria-hidden className="pointer-events-none absolute -inset-px" style={ink}>
          <SetupLight tone="ask" className="size-full rounded-[22px]">
            {null}
          </SetupLight>
        </div>
        <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={current} className="h-1 shrink-0 overflow-hidden rounded-full bg-line">
          <div className="m h-full origin-left transition-[scale,background-color] duration-200 rtl:origin-right" style={{ scale: `${current / total} 1`, background: INK[tone] }} />
        </div>
        <div aria-live="polite" className="flex min-h-21 flex-col justify-center gap-1 overflow-y-auto max-[1023px]:min-h-0">
          <div className="flex gap-2">
            {tone === 'added' && <Icon name="check-circle" size={24} className="mt-1 shrink-0 text-positive" />}
            <p className={cn('min-w-0 flex-1 font-bold break-words', tone === 'sure' ? 'text-[1.25rem] leading-[1.75rem]' : 'text-[1.4375rem] leading-[2.0625rem]')}>{line}</p>
          </div>
          {more && <p className="text-[1.0625rem] leading-6 text-ink-2">{more}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {onBack && (
            <button
              type="button"
              aria-label={t('onboarding.v2.top.back')}
              title={t('onboarding.v2.top.back')}
              onClick={() => {
                pressed.current = true;
                onBack();
              }}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-ink-2 hover:text-ink active:opacity-85 dark:border-[#555555]"
            >
              <Icon name="chevron-left" size={24} className="rtl:-scale-x-100" />
            </button>
          )}
          <SetupRay on={step === 'feed' || (tone === 'added' && greenFor === step)} className="w-full min-w-0 flex-1">
            <Button ref={main} focusableWhenDisabled className="min-h-11 w-full max-md:min-h-11" busy={busy} onClick={onContinue}>
              {t('onboarding.v2.top.continue')}
            </Button>
          </SetupRay>
        </div>
        {arrow && (
          <span
            aria-hidden
            style={arrow}
            className={cn('absolute size-3.5 rotate-45 border-b bg-raised dark:border-[#555555]', edge === 'start' ? '-start-2 border-s rtl:-scale-y-100' : '-bottom-2 border-r')}
          />
        )}
      </div>
    </div>
  );
}
