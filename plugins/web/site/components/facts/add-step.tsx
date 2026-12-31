'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LockMark } from '@/components/glyphs/small-marks';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { useConnection } from '@/components/session';
import { BlankSentence } from '@/components/ui/blank-field';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { PaneHeader } from '@/components/shell/panes';
import { ApiError, useRead, useWrite, type FactCard as Fact, type FactReading } from '@/lib/api';
import { STARTERS, starterKey, starterText, type Starter } from '@/lib/fact-starters';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { cn } from '@/lib/utils';
import { FactChoice, type FactChoiceProps } from './choice';
import { FactStarters } from './starters';

/** A start with nothing after it is not yet a fact. */
const startOnly = (text: string) => (['live', ...STARTERS] as Starter[]).some((s) => starterText(t(starterKey(s))).trim() === text);

export interface AddFactStepProps {
  host: 'pane' | 'dialog';
  onClose: () => void;
  onSaved: (id: string) => void;
}
/** "What should Mera know?": a sentence to finish, Mera's reading of it, and the yes that saves it. */
export function AddFactStep({ host, onClose, onSaved }: AddFactStepProps): ReactNode {
  const write = useWrite();
  const connection = useConnection();
  const setup = useSetup();
  const { panes } = useLayout();
  const facts = useRead<{ facts: Fact[] }>('/api/facts/').data?.facts;
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [card, setCard] = useState<FactReading | null>(null);
  const [answered, setAnswered] = useState(0);
  const [readError, setReadError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saved, setSaved] = useState<{ id: string; statement: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const asked = useRef(0);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);

  const words = text.trim();
  const ready = words.length >= 2 && !startOnly(words);

  const ask = useCallback(
    async (typed: string) => {
      clearTimeout(waiting.current);
      const n = ++asked.current;
      setReading(true);
      setReadError(null);
      setSaveFailed(false);
      try {
        const next = await write<FactReading>('/api/fact/read/', { text: typed });
        // A newer sentence has been sent since: this reading is of the old one.
        if (n === asked.current) setCard(next);
      } catch (e) {
        if (n === asked.current) setReadError(e as ApiError);
      }
      if (n === asked.current) setReading(false);
    },
    [write],
  );

  const change = (value: string) => {
    setText(value);
    clearTimeout(waiting.current);
    asked.current++;
    setCard(null);
    setReading(false);
    setReadError(null);
    const typed = value.trim();
    if (!typed) setAnswered(0);
    if (typed.length >= 3 && !startOnly(typed)) waiting.current = setTimeout(() => void ask(typed), 500);
  };
  useEffect(() => () => clearTimeout(waiting.current), []);

  const focus = () => {
    const field = root.current?.querySelector('textarea');
    field?.focus({ preventScroll: true });
    // After the value lands, or the cursor stays where the old text ended.
    requestAnimationFrame(() => field?.setSelectionRange(field.value.length, field.value.length));
  };
  useEffect(focus, []);

  const add: FactChoiceProps['onAdd'] = async (option, mode, days) => {
    if (!card) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const done = await write<{ factId: string; statement: string }>('/api/fact/add/', { card: card.cardId, option, mode, ...days });
      const agentOnly = setup.on && connection.kind === 'ready' && !connection.status.ai && connection.status.agent;
      if (agentOnly) setSaved({ id: done.factId, statement: done.statement });
      else onSaved(done.factId);
    } catch (e) {
      // A card the pod no longer holds is read again, so the next tap saves.
      if ((e as ApiError).code === 'unknown_card') void ask(words);
      else setSaveFailed(true);
    }
    setSaving(false);
  };

  const skip = () => {
    asked.current++;
    setCard(null);
    setReading(false);
  };
  const question = card && answered < 2 ? card.ask : null;

  return (
    <>
      {host === 'pane' && (
        <PaneHeader
          // With one pane the header has its own way back, and with no fact yet there is nowhere to close to.
          end={
            panes > 1 && facts?.length !== 0 && (
              <IconButton icon="close" label={t('floatingChat.close')} onClick={onClose} />
            )
          }
        />
      )}
      {/* A dialog has its own sides. */}
      <div ref={root} className={cn('mx-auto flex w-full max-w-[720px] flex-col gap-4 pb-6', host === 'pane' && 'px-4 md:px-5')}>
        {saved ? (
          <>
            <p className="text-sentence break-words">{saved.statement}</p>
            <p className="text-body text-ink-2">{t('web.facts.agentNext')}</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void navigator.clipboard.writeText(t('web.facts.agentSay'))}>
                {t('common.copy')}
              </Button>
              <Button onClick={() => onSaved(saved.id)}>{t('common.done')}</Button>
            </div>
          </>
        ) : (
          <>
            <BlankSentence
              lit={setup.on && !words}
              sentence={t('onboarding.v2.facts.sentence')}
              name={t('onboarding.v2.facts.field')}
              value={text}
              onChange={change}
              onDone={() => void ask(words)}
              canDone={ready && !saving}
              max={300}
            />
            {!text.trim() && (
              <div className="flex items-center gap-3 text-small text-ink-2">
                <LockMark size={32} />
                <p>
                  <span className="block font-semibold">{t('onboarding.v2.facts.secured', { protocol: t('meraProtocol.title') })}</span>
                  <span className="block text-ink-3">{t('onboarding.v2.facts.securedBody')}</span>
                </p>
              </div>
            )}
            {reading && (
              <div role="status" className="flex flex-col items-center gap-2 py-6 text-small text-ink-2">
                <StateGlyph kind="sheet" size={56} moving />
                <span className="sr-only">{t('onboarding.v2.news.reading')}</span>
              </div>
            )}
            {readError && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-body">
                <span>{readError.message}</span>
                <Button variant="outline" size="sm" onClick={() => void ask(words)}>
                  {t('common.retry')}
                </Button>
              </div>
            )}
            {saveFailed && (
              <p role="alert" className="text-body text-negative">
                {t('onboarding.v2.facts.saveFailed')}
              </p>
            )}
            {question && (
              <div role="group" aria-label={question.question} className="flex flex-col items-start gap-2 rounded-card border border-line bg-raised p-4">
                <p className="text-body font-semibold">{question.question}</p>
                <div className="flex flex-wrap gap-2">
                  {question.options.map((answer) => (
                    <Button
                      key={answer}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const next = `${words}, ${answer}`.slice(0, 300);
                        setText(next);
                        setCard(null);
                        setAnswered(answered + 1);
                        void ask(next);
                      }}
                    >
                      {answer}
                    </Button>
                  ))}
                  <Button variant="text" size="sm" onClick={() => setAnswered(2)}>
                    {t('factChoice.dismiss')}
                  </Button>
                </div>
              </div>
            )}
            {card && !question && (
              <div inert={saving} className={saving ? 'opacity-60' : undefined}>
                <FactChoice key={card.cardId} card={card} onAdd={add} onSkip={skip} />
              </div>
            )}
            {!reading && !card && (!words || startOnly(words)) && (
              <FactStarters
                home={!facts || facts.some((f) => f.home)}
                onPick={(value) => {
                  change(value);
                  focus();
                }}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
