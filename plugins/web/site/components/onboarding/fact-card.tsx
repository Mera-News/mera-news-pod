'use client';

import { ArrowLeftRight, CircleHelp, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useOnboardingApi, type FactCard as Card } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';
import { cn } from '@/lib/utils';

export type FactResolution =
  | { outcome: 'added' | 'kept-both' | 'replaced'; factId: string; statement: string; option: number }
  | { outcome: 'skipped' }
  | { outcome: 'failed' };

const BUTTON = 'h-11 rounded-full border px-5 text-[15px] font-semibold transition-[opacity,background-color,border-color] disabled:cursor-default disabled:border-border disabled:bg-transparent disabled:text-muted-foreground';

/**
 * Mera's readings of what was typed, the words as written last, the first one chosen. Nothing is saved
 * until Add (or Update, or Keep both): each option's plan from the pod says how it lands. An option that
 * replaces the home fact names it and its topics first, and cannot be saved while the pod could not
 * read it. Skip saves nothing.
 */
export function FactCard({ card, onResolved }: { card: Card; onResolved: (r: FactResolution) => void }) {
  const api = useOnboardingApi();
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const plan = card.plans[selected] ?? card.plans[0];
  const single = card.options.length === 1;
  const replaces = card.replaces;
  const isReplace = plan?.isReplace ?? false;
  const blocked = plan?.acceptBlocked ?? false;

  const commit = (mode: 'replace-or-add' | 'keep-both') => async () => {
    if (busy || blocked) return;
    if (mode === 'keep-both' && !plan?.keepBothOffered) return;
    setBusy(true);
    try {
      const r = await api.addFact(card.cardId, selected, mode);
      onResolved({ ...r, option: selected });
    } catch {
      onResolved({ outcome: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const title = isReplace
    ? plan?.canKeepBoth
      ? t('factChoice.titleAlsoAdd')
      : t('factChoice.titleReplace')
    : single
      ? t('factChoice.titleSingle')
      : t('factChoice.titleChoose');
  const Icon = isReplace ? ArrowLeftRight : CircleHelp;

  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-[16px] border bg-card p-4 transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
      <div className="flex items-center gap-2">
        <Icon aria-hidden className="size-[18px] text-muted-foreground" />
        <h3 className="flex-1 text-[15px] font-semibold text-accent-foreground">{title}</h3>
      </div>

      {single ? (
        <p className="px-2 text-[15px] leading-snug">{card.options[0]}</p>
      ) : (
        <div role="radiogroup" aria-label={title} className="flex flex-col gap-1.5">
          {card.options.map((option, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={i === selected}
              disabled={busy}
              onClick={() => setSelected(i)}
              className={cn(
                'flex min-h-11 items-center gap-2.5 rounded-[10px] border px-2.5 py-1.5 text-left text-[15px] leading-snug transition-colors',
                i === selected ? 'border-foreground bg-muted' : 'border-transparent hover:bg-muted/60',
              )}
            >
              <span aria-hidden className={cn('flex size-[18px] shrink-0 items-center justify-center rounded-full border-2', i === selected ? 'border-foreground' : 'border-muted-foreground/60')}>
                {i === selected && <span className="size-2 rounded-full bg-foreground" />}
              </span>
              <span className="line-clamp-3">{option}</span>
            </button>
          ))}
        </div>
      )}

      {plan?.canKeepBoth && replaces && (
        <div className="flex flex-col gap-0.5 border-t pt-2.5 text-[13px]">
          <p className="flex items-center gap-1.5 font-semibold">
            <ArrowLeftRight aria-hidden className="size-4" />
            {t('factChoice.overlapsLabel')}
          </p>
          <p className="ml-[22px] line-clamp-2">{replaces.statement}</p>
          <p className="ml-[22px] text-muted-foreground">{t('factChoice.overlapsReplaceNote')}</p>
        </div>
      )}
      {isReplace && !plan?.canKeepBoth && (
        <div className="flex flex-col gap-0.5 border-t pt-2.5 text-[13px]">
          {replaces && !blocked ? (
            <>
              <p className="flex items-center gap-1.5 font-semibold text-sky-700 dark:text-sky-400">
                <TriangleAlert aria-hidden className="size-4" />
                {t('factChoice.replacesLabel')}
              </p>
              <p className="ml-[22px] line-clamp-2">{replaces.statement}</p>
              <p className="ml-[22px] text-muted-foreground">{t('factChoice.replacesTopics', { count: replaces.topicCount })}</p>
              <p className="mt-0.5 ml-[22px] text-sky-700 dark:text-sky-400">{t('factChoice.replacesNoUndo')}</p>
            </>
          ) : (
            <p className="ml-[22px] text-muted-foreground">{t('factChoice.replacesUnavailable')}</p>
          )}
        </div>
      )}

      {isReplace ? (
        // Stacked, so a long label never squeezes: Update (outlined), Keep both (the filled, safe choice), Skip as text.
        <div className="flex flex-col gap-2 pt-0.5">
          <button type="button" onClick={commit('replace-or-add')} disabled={busy || blocked} className={cn(BUTTON, 'border-sky-600 text-sky-700 hover:bg-sky-600/10 dark:border-sky-400 dark:text-sky-400')}>
            {t('factChoice.replace')}
          </button>
          {plan?.keepBothOffered && (
            <button type="button" onClick={commit('keep-both')} disabled={busy} className={cn(BUTTON, 'border-foreground bg-foreground text-background hover:opacity-90')}>
              {t('factChoice.keepBoth')}
            </button>
          )}
          <button type="button" onClick={() => onResolved({ outcome: 'skipped' })} disabled={busy} className="h-11 self-center px-4 text-[15px] transition-colors hover:text-accent-foreground">
            {t('factChoice.dismiss')}
          </button>
        </div>
      ) : (
        <div className="flex gap-2.5 pt-0.5">
          <button type="button" onClick={() => onResolved({ outcome: 'skipped' })} disabled={busy} className={cn(BUTTON, 'flex-1 hover:bg-muted')}>
            {t('factChoice.dismiss')}
          </button>
          <button type="button" onClick={commit('replace-or-add')} disabled={busy || blocked} className={cn(BUTTON, 'flex-1 border-foreground bg-foreground text-background hover:opacity-90')}>
            {t('factChoice.add')}
          </button>
        </div>
      )}
    </section>
  );
}
