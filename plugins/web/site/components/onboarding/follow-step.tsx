'use client';

import { useEffect, useState } from 'react';
import { BlankSentence } from '@/components/onboarding/blank-sentence';
import { useContinue } from '@/components/onboarding/continue';
import { GroupNews, groupSettled, pageGroup, StepColumns, useOnboardingNews } from '@/components/onboarding/news-pane';
import { MATCH_MIN_CHARS, MATCH_PAUSE_MS, PickList, type PickRow } from '@/components/onboarding/pick-list';
import { useOnboardingApi, type FollowOption, type StepProps } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';

type Choice = { label: string; search: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const POLL_MS = 2000;

/**
 * "I want to follow ___". An empty blank offers today's hottest stories. Typing offers the reader's own
 * words first, then Mera's versions, asked about 500 ms after the last key from 3 characters (Return
 * asks at once). A pick follows the story at once and shows its news; Continue shows once that news has
 * answered. Editing the blank goes back to picking; the story already followed stays until a new pick
 * replaces it.
 */
export function FollowStep({ state, nth = 1, onSaved, onDone }: StepProps) {
  const api = useOnboardingApi();
  const { groups, reload } = useOnboardingNews();
  const slot = nth === 2 ? 'follow2' : 'follow1';
  // Decided when the page opens: the count rises with this page's own save.
  const [later] = useState(() => state.counts.follows >= nth);
  const [storyId, setStoryId] = useState<string | undefined>(state.slots[slot]);
  const group = groups ? pageGroup(groups, 'follow', nth, storyId) : undefined;
  const savedLabel = later ? group?.subject : undefined;

  const [stage, setStage] = useState<'pick' | 'picked'>(later ? 'picked' : 'pick');
  // null until the reader types: a later visit shows its saved story meanwhile.
  const [typed, setTyped] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Choice | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNow, setSavedNow] = useState(false);
  const [failed, setFailed] = useState(false);

  const value = typed ?? savedLabel ?? '';
  const text = value.trim();
  const keepSaved = later && typed === null;
  const matching = stage === 'pick' && text.length >= 2;

  // Mera's versions of what was typed; Return (`now`) asks at once, even under 3 characters.
  const [now, setNow] = useState<string | null>(null);
  const [options, setOptions] = useState<{ typed: string; rows: FollowOption[] } | null>(null);
  const asking = matching && (text.length >= MATCH_MIN_CHARS || now === text);
  useEffect(() => {
    if (!asking) return undefined;
    let live = true;
    const timer = setTimeout(
      () =>
        api.followOptions(text).then(
          (r) => live && setOptions({ typed: text, rows: r.options }),
          () => live && setOptions({ typed: text, rows: [] }),
        ),
      now === text ? 0 : MATCH_PAUSE_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, asking, text, now]);
  const answer = options?.typed === text ? options.rows : null;

  // Today's hottest stories for the empty blank, asked again while Mera is still choosing them.
  const [hot, setHot] = useState<{ rows: string[] | null; loading: boolean; fromMera: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.hot().then(
        (h) => {
          if (!live) return;
          setHot(h);
          if (h.loading) timer = setTimeout(load, POLL_MS);
        },
        () => live && setHot({ rows: [], loading: false, fromMera: false }),
      );
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api]);

  const persist = async (choice: Choice) => {
    setSaving(true);
    setFailed(false);
    try {
      const r = await api.follow(slot, choice);
      setStoryId(r.storyId);
      setSavedNow(true);
      onSaved();
      reload();
    } catch {
      // Back to picking, so the reader can choose again.
      setFailed(true);
      setStage('pick');
      setChosen(null);
      setTyped(null);
    } finally {
      setSaving(false);
    }
  };

  const pick = (choice: Choice) => {
    if (saving) return;
    setTyped(choice.label);
    setChosen(choice);
    setStage('picked');
    void persist(choice);
  };

  const answered = savedNow || later;
  const ready = stage === 'picked' && (keepSaved ? !!savedLabel : !!chosen) && !saving && answered && groupSettled(group);
  useContinue(ready ? { onPress: onDone } : null);

  // The reader's own words first, then Mera's rows shortest first; a Mera row with the same words takes the own row's place.
  const same = (r: FollowOption) => norm(r.label) === norm(text);
  const meraRows = (answer ?? []).filter((r) => !r.own).sort((a, b) => Number(same(b)) - Number(same(a)) || a.label.length - b.label.length);
  const rows: PickRow[] = [
    ...(meraRows.some(same) ? [] : [{ key: 'own', label: text, onPick: () => pick({ label: text, search: text }) }]),
    ...meraRows.map((r, i) => ({ key: `mera-${i}`, label: r.label, fromMera: true, onPick: () => pick({ label: r.label, search: r.search }) })),
  ];

  // Minus the stories already followed.
  const followed = new Set((groups ?? []).filter((g) => g.kind === 'follow' && g.subject).map((g) => norm(g.subject!)));
  const hotRows: PickRow[] = (hot?.rows ?? [])
    .filter((label) => !followed.has(norm(label)))
    .map((label, i) => ({ key: `hot-${i}`, label, fromMera: hot?.fromMera, onPick: () => pick({ label, search: label }) }));

  return (
    <StepColumns
      question={
        <>
          <BlankSentence
            // The second follow opens with "Let's add one more."
            template={t(nth === 2 ? 'onboarding.v2.follow.sentenceMore' : 'onboarding.v2.follow.sentence')}
            value={value}
            maxLength={80}
            onChange={(next) => {
              setTyped(next);
              if (chosen && next !== chosen.label) setChosen(null);
              if (stage !== 'pick') setStage('pick');
            }}
            fieldLabel={t('onboarding.v2.follow.field')}
            onSubmit={() => setNow(text)}
            autoFocus={!later}
          />
          {failed && (
            <p role="alert" className="text-[14px] text-red-700 dark:text-red-400">
              {t('onboarding.v2.follow.saveFailed')}
            </p>
          )}
          {stage === 'pick' && !text && <PickList rows={hotRows} loading={!hot || hot.loading} label={t('onboarding.v2.follow.field')} />}
          {matching && <PickList line={t('onboarding.v2.follow.pickOne')} rows={rows} loading={asking && answer === null} label={t('onboarding.v2.follow.field')} />}
        </>
      }
      news={
        answered ? (
          <GroupNews kind="follow" group={group} moment={savedNow ? t(nth === 2 ? 'onboarding.v2.moments.secondFollow' : 'onboarding.v2.moments.firstFollow') : undefined} />
        ) : null
      }
    />
  );
}
