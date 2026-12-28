'use client';

import { useEffect, useRef, useState } from 'react';
import { BlankSentence } from '@/components/onboarding/blank-sentence';
import { useContinue } from '@/components/onboarding/continue';
import { FactCard, type FactResolution } from '@/components/onboarding/fact-card';
import { pageGroup, useOnboardingNews } from '@/components/onboarding/news-pane';
import { MATCH_MIN_CHARS, MATCH_PAUSE_MS } from '@/components/onboarding/pick-list';
import { TopicsCard } from '@/components/onboarding/topics-card';
import { useOnboardingApi, type FactCard as Card, type StepProps } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';

type Stage = 'pick' | 'thinking' | 'topics';

/** The thinking mark stays at least this long, so it never flashes. */
const THINKING_MIN_MS = 800;
const SAMPLE_HOLD_MS = 4500;
const SAMPLE_LINES = 3;

/** A few of the pod's example profile lines under the empty blank, a new few every few seconds. None when it has none. */
function Samples({ samples }: { samples: readonly string[] }) {
  const [at, setAt] = useState(() => Math.floor(Math.random() * Math.max(1, samples.length)));
  useEffect(() => {
    if (samples.length <= SAMPLE_LINES) return undefined;
    const timer = setInterval(() => setAt((n) => n + SAMPLE_LINES), SAMPLE_HOLD_MS);
    return () => clearInterval(timer);
  }, [samples.length]);
  if (samples.length === 0) return null;
  const lines = Array.from({ length: Math.min(SAMPLE_LINES, samples.length) }, (_, i) => samples[(at + i) % samples.length]);
  return (
    <ul aria-hidden className="flex flex-col gap-1 pt-2 opacity-80">
      {lines.map((line, i) => (
        <li key={`${at}-${i}`} className="truncate text-[18px] font-medium text-muted-foreground transition-opacity duration-400 starting:opacity-0 motion-reduce:transition-none">
          {line}
        </li>
      ))}
    </ul>
  );
}

const Mark = ({ label, size }: { label: string; size: 'small' | 'large' }) => (
  <div role="progressbar" aria-label={label} className={size === 'large' ? 'flex justify-center py-16' : 'flex justify-center py-6'}>
    {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
    <img src="/mark.png" alt="" width={96} height={96} className={`${size === 'large' ? 'size-24 rounded-[24px]' : 'size-14 rounded-[14px]'} animate-pulse motion-reduce:animate-none`} />
  </div>
);

/**
 * "About me: ___", in three stages. PICK: an empty blank shows example lines; typing asks for a fact
 * card about 500 ms after the last key from 3 characters (Return at once), Mera's mark standing in
 * while it is written. Nothing is saved until the card's Add. THINKING: Mera's mark for at least
 * 800 ms. TOPICS: the fact's topics, and Continue once they are in, which records the fact for this
 * page. Editing the blank or Back after a save takes the fact back (a home it replaced comes back).
 * A later visit shows the saved statement; a click edits it, and its replacement takes its place on
 * Continue.
 */
export function FactsStep({ state, nth = 1, onSaved, onDone, onBackHook }: StepProps & { onBackHook?: (hook: (() => boolean) | null) => void }) {
  const api = useOnboardingApi();
  const { groups } = useOnboardingNews();
  const slot = nth === 2 ? 'fact2' : 'fact1';
  const held = state.slots[slot];
  // Decided when the page opens: the count rises with this page's own save.
  const [later] = useState(() => state.counts.facts >= nth);
  const group = later && groups ? pageGroup(groups, 'fact', nth, held) : undefined;
  const answer = group?.factId && group.subject ? { id: group.factId, statement: group.subject } : undefined;

  const [editing, setEditing] = useState(!later);
  const keepSaved = !editing;
  const [stage, setStage] = useState<Stage>(later ? 'topics' : 'pick');
  const [typed, setTyped] = useState('');
  const [saved, setSaved] = useState<{ factId: string; skillId?: string } | null>(null);
  const [skippedFor, setSkippedFor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [topicsIn, setTopicsIn] = useState(false);
  const text = typed.trim();
  const typedNow = useRef(text);
  typedNow.current = text;
  // A fact this visit saved and Continue has not recorded: leaving the page any other way takes it back.
  const unconfirmed = useRef<string | null>(null);

  // The card for what was typed; Return (`now`) asks at once. A newer ask drops the one in flight.
  const matching = stage === 'pick' && text.length >= 2;
  const [now, setNow] = useState<{ text: string; n: number } | null>(null);
  const [card, setCard] = useState<{ text: string; card: Card | null } | null>(null);
  const asking = matching && skippedFor !== text && (text.length >= MATCH_MIN_CHARS || now?.text === text);
  useEffect(() => {
    if (!asking) return undefined;
    let live = true;
    const timer = setTimeout(
      () =>
        api.factCard(text).then(
          (c) => live && setCard({ text, card: c }),
          () => live && setCard({ text, card: null }),
        ),
      now?.text === text ? 0 : MATCH_PAUSE_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, asking, text, now]);
  const shownCard = asking && card?.text === text ? card.card : null;
  const writingCard = asking && card?.text !== text;

  const takeBack = () => {
    const id = unconfirmed.current;
    unconfirmed.current = null;
    if (id) void api.takeBackFact(id).then(onSaved, () => {});
  };
  // Back to PICK with the words: the fact this visit saved goes.
  const undo = () => {
    takeBack();
    setSaved(null);
    setTopicsIn(false);
    setStage('pick');
  };

  // Leaving without Continue (Skip, or the tab closing the flow) takes back what was not recorded.
  useEffect(() => () => takeBack(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Back after a save returns to PICK instead of leaving the page.
  const back = useRef<() => boolean>(() => false);
  back.current = () => {
    if (keepSaved || stage === 'pick') return false;
    undo();
    return true;
  };
  useEffect(() => {
    onBackHook?.(() => back.current());
    return () => onBackHook?.(null);
  }, [onBackHook]);

  const resolve = (forText: string, c: Card) => (r: FactResolution) => {
    if (r.outcome === 'failed') return setFailed(true);
    setFailed(false);
    if (r.outcome === 'skipped') return setSkippedFor(forText);
    if (typedNow.current !== forText) {
      // An edit came first: take the fact back now that it exists.
      void api.takeBackFact(r.factId).catch(() => {});
      return;
    }
    unconfirmed.current = r.factId;
    setSaved({ factId: r.factId, skillId: c.roles[r.option]?.skillId ?? c.topSkillId ?? undefined });
    setStage('thinking');
    onSaved();
  };

  useEffect(() => {
    if (stage !== 'thinking') return undefined;
    const timer = setTimeout(() => setStage('topics'), THINKING_MIN_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  const confirm = async () => {
    if (keepSaved) return onDone();
    if (!saved) return;
    try {
      await api.confirmFact(slot, saved.factId);
      unconfirmed.current = null;
      onSaved();
      onDone();
    } catch {
      setFailed(true);
    }
  };

  const shownFactId = keepSaved ? answer?.id : saved?.factId;
  useContinue(stage === 'topics' && topicsIn && shownFactId ? { onPress: () => void confirm() } : null);

  return (
    <div className="flex w-full max-w-[520px] flex-col gap-[18px] pb-28">
      {keepSaved ? (
        answer ? (
          <button
            type="button"
            onClick={() => {
              setTyped(answer.statement);
              setEditing(true);
              setTopicsIn(false);
              setStage('pick');
            }}
            className="min-h-11 text-left text-[30px] leading-[1.5] font-semibold tracking-[-0.02em] text-balance hover:text-accent-foreground max-md:text-[26px]"
          >
            {answer.statement}
          </button>
        ) : (
          <Mark label={t('common.loading')} size="small" />
        )
      ) : (
        <BlankSentence
          template={t(nth === 2 ? 'onboarding.v2.facts.sentenceMore' : 'onboarding.v2.facts.sentence')}
          value={typed}
          maxLength={300}
          onChange={(next) => {
            if (stage !== 'pick') undo();
            setTyped(next);
          }}
          fieldLabel={t('onboarding.v2.facts.field')}
          onSubmit={() => setNow((p) => ({ text, n: (p?.n ?? 0) + 1 }))}
          autoFocus
        />
      )}
      {failed && (
        <p role="alert" className="text-[14px] text-red-700 dark:text-red-400">
          {t('onboarding.v2.facts.saveFailed')}
        </p>
      )}
      {stage === 'pick' && !text && <Samples samples={state.samples} />}
      {writingCard && <Mark label={t('onboarding.v2.news.reading')} size="small" />}
      {shownCard && <FactCard key={shownCard.cardId} card={shownCard} onResolved={resolve(text, shownCard)} />}
      {stage === 'thinking' && <Mark label={t('onboarding.v2.topics.thinking')} size="large" />}
      {stage === 'topics' && shownFactId && (
        <div className="flex flex-col gap-3 pt-2">
          <p className="text-[14px] text-muted-foreground">{t('onboarding.v2.topics.line')}</p>
          <TopicsCard key={shownFactId} factId={shownFactId} skillId={keepSaved ? undefined : saved?.skillId} onSettled={setTopicsIn} />
        </div>
      )}
    </div>
  );
}
