'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useCalm } from '@/components/motion/use-runs';
import { ENDINGS, movesOf, STARTERS, STEP_MS, starterKey, starterText, type Starter } from '@/lib/fact-starters';
import { t } from '@/lib/i18n';

/** Counts up every step while `running`. */
function useSteps(running: boolean, last: number) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!running || step >= last) return;
    const timer = setTimeout(() => setStep(step + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [running, step, last]);
  return step;
}

/** A start in ink and an example ending in grey: an ending is someone else's fact, so it never goes in the field. */
function Words({ name, n }: { name: Starter; n: number }) {
  const [head = '', tail = ''] = t(starterKey(name)).split('{blank}');
  return (
    <>
      {head}
      <span className="text-ink-3">{name === 'live' ? t('web.facts.liveExample') : t(`sheets.starterEnds.${name}.${ENDINGS[n % ENDINGS.length]}`)}</span>
      {tail}
    </>
  );
}

/** Five starts, one line changing at a time; a touch stops it, and with motion off every start stands still. */
export function FactStarters({ home, onPick }: { home: boolean; onPick: (value: string) => void }): ReactNode {
  const calm = useCalm();
  const names: Starter[] = home ? [...STARTERS] : ['live', ...STARTERS];
  const moves = movesOf(names);
  const [stopped, setStopped] = useState(false);
  const step = useSteps(!calm && !stopped, moves.steps.length);
  const rows = (calm ? names : moves.first).map((name) => ({ name, n: 0 }));
  if (!calm) for (const m of moves.steps.slice(0, step)) rows[m.slot] = m;
  return (
    <div onPointerEnter={() => setStopped(true)} onFocus={() => setStopped(true)}>
      <p className="text-small font-semibold text-ink-3">{t('chatSample.profileLabel')}</p>
      {rows.map(({ name, n }, i) => (
        <button
          key={i}
          type="button"
          title={t('sheets.starterHint')}
          onClick={() => onPick(starterText(t(starterKey(name))))}
          className="block min-h-11 w-full cursor-pointer rounded-chip text-start text-title font-medium hover:bg-surface"
        >
          <span key={name} className={step ? 'm mm-land block' : 'block'}>
            <Words name={name} n={n} />
          </span>
        </button>
      ))}
    </div>
  );
}

/** One example on an empty Profile, another every few seconds. */
export function ExampleLine({ onClick }: { onClick: () => void }): ReactNode {
  const calm = useCalm();
  const step = useSteps(!calm, 2 * STARTERS.length);
  return (
    <button type="button" aria-label={t('tutorials.askMera')} onClick={onClick} className="block w-full cursor-pointer rounded-chip py-2 text-start hover:bg-surface">
      <span className="block text-small font-semibold text-ink-3">{t('chatSample.profileLabel')}</span>
      <span key={step} className={step ? 'm mm-land block text-title font-medium' : 'block text-title font-medium'}>
        <Words name={STARTERS[step % STARTERS.length]!} n={Math.floor(step / STARTERS.length)} />
      </span>
    </button>
  );
}
