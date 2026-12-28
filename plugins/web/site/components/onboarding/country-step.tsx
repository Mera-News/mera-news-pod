'use client';

import { useEffect, useState } from 'react';
import { useContinue } from '@/components/onboarding/continue';
import { BLANK_TOKEN, BlankSentence } from '@/components/onboarding/blank-sentence';
import { StepColumns, TopNews } from '@/components/onboarding/news-pane';
import { useOnboardingApi, type CountryHit, type StepProps } from '@/lib/onboarding';
import { t } from '@/lib/onboarding-copy';

// English names that take "the" after "in", as the app's home statement spells them.
// shortcut: English only and short, as in the app; extend when a country reads wrong.
const TAKES_THE = new Set([
  'Netherlands', 'United States', 'United States of America', 'United Kingdom', 'Philippines',
  'United Arab Emirates', 'Bahamas', 'Gambia', 'Czech Republic', 'Maldives', 'Seychelles', 'Comoros',
  'Marshall Islands', 'Solomon Islands', 'Central African Republic', 'Dominican Republic',
  'Democratic Republic of the Congo', 'Republic of the Congo', 'Cayman Islands', 'Cook Islands',
  'Faroe Islands', 'Turks and Caicos Islands',
]);
const inSentence = (name: string) => (TAKES_THE.has(name) ? `the ${name}` : name);

/** The browser's region (NL in nl-NL) as the first suggestion; none when the language names no region. */
function browserRegion(): string | undefined {
  try {
    return new Intl.Locale(navigator.language).region;
  } catch {
    return undefined;
  }
}

/**
 * "I live in ___". Typing asks the pod for matching countries, the browser's region first. A pick saves
 * the country and stays on the page: the answered sentence can be clicked to change it, and the
 * country's news shows under it. Continue shows once that news has answered.
 */
export function CountryStep({ state, onSaved, onDone }: StepProps) {
  const api = useOnboardingApi();
  const saved = state.counts.country;
  const [region, setRegion] = useState<string | undefined>();
  const [typed, setTyped] = useState('');
  const [focused, setFocused] = useState(false);
  const [hits, setHits] = useState<{ query: string; countries: CountryHit[] } | null>(null);
  const [picked, setPicked] = useState<CountryHit | null>(null);
  const [savedHit, setSavedHit] = useState<CountryHit | null>(null);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState<string | null>(null);

  useEffect(() => setRegion(browserRegion()), []);

  // A saved country, coming back: its name and alpha-3 for the sentence and the news.
  useEffect(() => {
    if (!saved || picked) return undefined;
    let live = true;
    api.countries('', saved).then(
      (r) => live && setSavedHit(r.countries.find((c) => c.alpha2 === saved) ?? null),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, saved, picked]);

  const query = typed.trim();
  // An empty field suggests the browser's region while focused; typing asks for matches.
  useEffect(() => {
    if (!query && !(focused && region)) return undefined;
    let live = true;
    api.countries(query, region).then(
      (r) => live && setHits({ query, countries: r.countries }),
      () => live && setHits({ query, countries: [] }),
    );
    return () => {
      live = false;
    };
  }, [api, query, focused, region]);
  const shown = hits?.query === query ? hits.countries : [];
  const suggestions = query || focused ? shown : [];

  const answered = picked ?? savedHit ?? (saved ? { alpha2: saved, alpha3: '', name: saved } : null);
  useContinue(answered && !editing && settled === answered.alpha3 && answered.alpha3 ? { onPress: onDone } : null);

  const pick = async (hit: CountryHit) => {
    const before = picked;
    setPicked(hit);
    setTyped('');
    setEditing(false);
    setFailed(false);
    try {
      await api.saveCountry(hit.alpha2);
      onSaved();
    } catch {
      setPicked(before);
      setFailed(true);
    }
  };

  const template = t('onboarding.v2.country.sentence');
  const question =
    answered && !editing ? (
      <button type="button" onClick={() => setEditing(true)} className="min-h-11 text-left text-[30px] leading-[1.5] font-semibold tracking-[-0.02em] text-balance hover:text-accent-foreground max-md:text-[26px]">
        {template.replace(BLANK_TOKEN, inSentence(answered.name))}
      </button>
    ) : (
      <>
        <BlankSentence
          template={template}
          value={typed}
          onChange={setTyped}
          fieldLabel={t('onboarding.v2.country.field')}
          onSubmit={() => shown[0] && void pick(shown[0])}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus
        />
        {query && hits?.query === query && shown.length === 0 && (
          <p aria-live="polite" className="text-[14px] text-muted-foreground">
            {t('onboarding.v2.country.noMatch')}
          </p>
        )}
        {suggestions.length > 0 && (
          <ul aria-label={t('onboarding.v2.country.field')} className="-mt-1.5 flex flex-col">
            {suggestions.map((hit) => (
              <li key={hit.alpha2} className="border-b">
                <button
                  type="button"
                  // Before the field's blur hides the list.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void pick(hit)}
                  className="flex min-h-[52px] w-full items-center gap-3 py-2 text-left text-[17px] font-medium transition-colors hover:text-accent-foreground"
                >
                  <span className="flex-1">{hit.name}</span>
                  <span aria-hidden className="w-8 text-center text-[24px]">
                    {flag(hit.alpha2)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </>
    );

  return (
    <StepColumns
      question={
        <>
          {question}
          {failed && (
            <p role="alert" className="text-[14px] text-red-700 dark:text-red-400">
              {t('onboarding.v2.country.saveFailed')}
            </p>
          )}
        </>
      }
      news={
        answered?.alpha3 ? (
          <TopNews
            key={answered.alpha3}
            scope={answered.alpha3}
            onSettled={() => setSettled(answered.alpha3)}
            lead={<h2 className="text-[17px] font-semibold">{t('onboarding.v2.news.heading')}</h2>}
          />
        ) : null
      }
    />
  );
}

/** A country's flag from its two letters, as regional indicator symbols. */
const flag = (alpha2: string) => String.fromCodePoint(...[...alpha2.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
