'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import type { FactReading, PodServices } from '@/lib/api';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { dayFromToday, dayWords } from './logic';

type AddFact = Parameters<PodServices['onboarding']['addFact']>;
export type FactDays = AddFact[3];
type Start = 'weekBefore' | 'now' | 'pick';

export interface FactChoiceProps {
  card: FactReading;
  onAdd: (option: number, mode: AddFact[2], days: AddFact[3]) => void;
  onSkip: () => void;
  /** The days as they are picked now, for a button that saves several cards at once. */
  onDays?: (days: FactDays) => void;
}
/** What Mera understood, asked before anything is saved: which reading, from which day, and what it takes the place of. */
export function FactChoice({ card, onAdd, onSkip, onDays }: FactChoiceProps): ReactNode {
  const [option, setOption] = useState(0);
  const { startsAt: firstDay, weekBefore, endsAt } = card.days;
  const [start, setStart] = useState<Start>(weekBefore ? 'weekBefore' : 'now');
  const [picked, setPicked] = useState(firstDay ?? '');
  const plan = card.plans[option] ?? card.plans[0];
  const replaces = plan?.isReplace ? card.replaces : null;
  const both = !!plan?.canKeepBoth && !!replaces;
  const startsAt = start === 'weekBefore' ? weekBefore : start === 'pick' ? picked || null : null;
  const days: FactDays = firstDay || endsAt ? { ...(firstDay && { startsAt }), ...(endsAt && { endsAt }) } : undefined;
  useEffect(() => onDays?.(days), [startsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (mode: AddFact[2]) => onAdd(option, mode, days);
  const title = plan?.isReplace ? (plan.canKeepBoth ? 'factChoice.titleAlsoAdd' : 'factChoice.titleReplace') : card.options.length === 1 ? 'factChoice.titleSingle' : 'factChoice.titleChoose';
  return (
    <div role="group" aria-label={t(title)} className="flex flex-col gap-3 rounded-card border border-line bg-raised p-4">
      <p className="flex items-center gap-2 text-body font-semibold">
        <Icon name={plan?.isReplace ? 'swap-horiz' : 'help-outline'} size={18} />
        {t(title)}
      </p>
      {card.options.length === 1 ? (
        <p className="text-title font-medium break-words">{card.options[0]}</p>
      ) : (
        <div role="radiogroup" aria-label={t(title)} className="flex flex-col gap-1">
          {card.options.map((words, i) => (
            <label key={i} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-chip border px-3 py-2 text-body', i === option ? 'border-ink' : 'border-line hover:border-ink-3')}>
              <input type="radio" name={card.cardId} checked={i === option} onChange={() => setOption(i)} className="size-4 shrink-0 accent-ink" />
              <span className="min-w-0 break-words">{words}</span>
            </label>
          ))}
        </div>
      )}
      {firstDay && (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="pb-1.5 text-small text-ink-2">{t('factChoice.startQuestion')}</legend>
          {([...(weekBefore ? (['weekBefore'] as const) : []), 'now', 'pick'] as Start[]).map((choice) => (
            <Button key={choice} size="sm" variant={start === choice ? 'main' : 'outline'} aria-pressed={start === choice} onClick={() => setStart(choice)}>
              {t(choice === 'pick' ? 'you.fact.ends.pick' : `you.fact.starts.${choice}`)}
            </Button>
          ))}
          {start === 'pick' && <Input type="date" aria-label={t('you.fact.ends.pick')} min={dayFromToday(0)} max={endsAt ?? undefined} value={picked} onChange={(e) => setPicked(e.target.value)} />}
        </fieldset>
      )}
      {(firstDay || endsAt) && (
        <div className="text-small text-ink-2">
          {firstDay && (
            <p>
              {t('you.fact.starts.title')}: {startsAt ? dayWords(startsAt) : t('you.fact.starts.now')}
            </p>
          )}
          {endsAt && (
            <p>
              {t('you.fact.ends.title')}: {dayWords(endsAt)}
            </p>
          )}
        </div>
      )}
      {plan?.isReplace && (
        <div className={cn('rounded-chip border p-3 text-small', both ? 'border-line' : 'border-work')}>
          {replaces ? (
            <>
              <p className={cn('flex items-center gap-1.5 font-semibold', !both && 'text-work')}>
                <Icon name={both ? 'swap-horiz' : 'warning-amber'} size={16} />
                {t(both ? 'factChoice.overlapsLabel' : 'factChoice.replacesLabel')}
              </p>
              <p className="my-1 text-body break-words">{replaces.statement}</p>
              <p className="text-ink-2">{both ? t('factChoice.overlapsReplaceNote') : t('factChoice.replacesTopics', { count: replaces.topicCount })}</p>
              {!both && <p className="mt-1">{t('factChoice.replacesNoUndo')}</p>}
            </>
          ) : (
            <p>{t('factChoice.replacesUnavailable')}</p>
          )}
        </div>
      )}
      {plan?.isReplace ? (
        <div className="flex flex-col gap-2">
          <Button variant="outline" className="border-work text-work" disabled={plan.acceptBlocked} onClick={() => add('replace-or-add')}>
            {t('factChoice.replace')}
          </Button>
          {plan.keepBothOffered && <Button onClick={() => add('keep-both')}>{t('factChoice.keepBoth')}</Button>}
          <Button variant="text" onClick={onSkip}>
            {t('factChoice.dismiss')}
          </Button>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <Button variant="text" onClick={onSkip}>
            {t('factChoice.dismiss')}
          </Button>
          <Button disabled={!plan || plan.acceptBlocked} onClick={() => add('replace-or-add')}>
            {t('factChoice.add')}
          </Button>
        </div>
      )}
    </div>
  );
}
