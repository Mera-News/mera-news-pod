// What a request sent, checked one value at a time. A refused value is never repeated in the answer or
// the log: it can hold a fact, a town or a search.
import { alpha3Of as toAlpha3, flagOf } from './countries';

export class NewsError extends Error {
  constructor(
    public code: string,
    message: string,
    public next: string,
  ) {
    super(message);
  }
}

export const bad = (message: string) => new NewsError('bad_input', message, 'Check it and try again.');

/** An id the pod or the news server gave. `what` is what it names, such as "story". */
export function idOf(v: unknown, what: string): string {
  if (typeof v !== 'string' || !/^[\w.:-]{1,100}$/.test(v)) throw bad(`This ${what} could not be found.`);
  return v;
}

/** Text of `min` to `max` characters once spaces are tidied. `what` starts the sentence, such as "A fact". */
export function textOf(v: unknown, min: number, max: number, what: string): string {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : null;
  if (t === null || t.length < min || t.length > max) throw bad(`${what} is ${min} to ${max} characters.`);
  return t;
}

/** `what` is what is chosen, such as "order". */
export function oneOf<const T extends string>(v: unknown, allowed: readonly T[], what: string): T {
  if (!(allowed as readonly unknown[]).includes(v)) throw bad(`This ${what} is not one Mera News knows.`);
  return v as T;
}

/** `what` is the whole question, such as "Say whether reading is paused.". */
export function boolOf(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw bad(what);
  return v;
}

/** A route whose code is not written yet. */
export const notReady = async (): Promise<never> => {
  throw new NewsError('not_ready', 'This is not ready yet.', 'Update Mera News.');
};

const noCountry = () => bad('This country could not be found.');

/** A two-letter country code, in capitals. */
export function alpha2Of(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Z]{2}$/.test(v) || !toAlpha3(v)) throw noCountry();
  return v;
}

/** A three-letter country code, in capitals. */
export function alpha3Of(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Z]{3}$/.test(v) || !flagOf(v)) throw noCountry();
  return v;
}

/** Where the last page ended, or null for the first page. */
export function cursorOf(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[\w.:+/=-]{1,500}$/.test(v)) throw bad('This part of the list could not be found.');
  return v;
}
