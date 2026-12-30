/** The example starts under an empty "What should Mera know?" line: the app's `FactStarters`, without its views. */
export const STARTERS = ['travel', 'commute', 'have', 'drive', 'club', 'fly', 'phone', 'train', 'grow', 'work', 'study', 'tellMe', 'showNews', 'care'] as const;
export type Starter = (typeof STARTERS)[number] | 'live';
/** The starts about a subject rather than the reader's life: the five on show always hold one or two. */
export const SUBJECTS: readonly Starter[] = ['tellMe', 'showNews', 'care'];
export const ENDINGS = ['a', 'b', 'c', 'd'] as const;
export const STEP_MS = 1800;
const SHOWN = 5;
/** The order the rows change in, so no two neighbours swap back to back. */
const ORDER = [2, 0, 3, 1, 4];
const BLANK = '{blank}';

/** The i18n key of a start; 'live' is "I live in". */
export const starterKey = (name: Starter) => (name === 'live' ? 'onboarding.v2.country.sentence' : `sheets.starters.${name}`);

/** What a start puts in the field: the words before the blank, or without any, the words after it. */
export function starterText(template: string): string {
  const head = template.slice(0, Math.max(0, template.indexOf(BLANK)));
  return head.trim() ? head : template.replace(BLANK, '');
}

/** The five on show, then one row changing at a time to the start that has been away longest. */
export function movesOf(names: readonly Starter[]): { first: Starter[]; steps: { slot: number; name: Starter; n: number }[] } {
  const isSubject = (name: Starter) => SUBJECTS.includes(name);
  const everyday = names.filter((n) => !isSubject(n));
  const [subject, ...subjects] = names.filter(isSubject);
  const first = [...everyday.slice(0, SHOWN - 1), subject!];
  const shown = first.map((name) => ({ name, n: 0 }));
  const away = [...everyday.slice(SHOWN - 1), ...subjects].map((name) => ({ name, n: 0 }));
  const steps = Array.from({ length: 2 * names.length }, (_, i) => {
    const slot = ORDER[i % ORDER.length]!;
    const others = shown.filter((row, at) => at !== slot && isSubject(row.name)).length;
    const [next] = away.splice(away.findIndex((row) => [1, 2].includes(others + Number(isSubject(row.name)))), 1);
    away.push({ name: shown[slot]!.name, n: shown[slot]!.n + 1 });
    shown[slot] = next!;
    return { slot, ...next! };
  });
  return { first, steps };
}
