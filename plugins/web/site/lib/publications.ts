// The publications a news server on this computer can fetch, and which of them are chosen. A row is
// named by its position in `PublicationList.rows`.
import type { PublicationList } from './api';

export interface PublicationSet {
  kind: 'country' | 'language';
  /** Alpha-3, or the language code. */
  code: string;
  name: string;
  /** Rows in the order of the list. */
  rows: number[];
}

/** The three choices of "Which publications should it fetch?", all kept while the reader looks at another. */
export interface Selection {
  way: 'twenty' | 'myself' | 'all';
  /** `twenty`: 20 of each of these. */
  sets: { kind: 'country' | 'language'; code: string }[];
  /** `myself`: the rows ticked. */
  rows: ReadonlySet<number>;
  /** `myself`: pasted addresses, not in the list. */
  addresses: string[];
}

/** By how many publications they have. */
export const sets = (_list: PublicationList, _kind: PublicationSet['kind']): PublicationSet[] => [];
/** The 20 a set gives; of a language, one from each country in turn, `mine` (alpha-3) first. */
export const first20 = (_list: PublicationList, _set: PublicationSet, _mine: readonly string[]): number[] => [];
/** By name, website, country and language; case and accents do not count. */
export const find = (_list: PublicationList, _text: string): { publications: number[]; countries: PublicationSet[]; languages: PublicationSet[] } => ({ publications: [], countries: [], languages: [] });
/** What `twenty` starts with: the reader's countries, else their language, else English. */
export const suggested = (_list: PublicationList, _countries: readonly string[] /* alpha-3 */, _languages: readonly string[] /* navigator.languages */): Selection['sets'] => [];
/** The rows a selection stands for now, each once. Its size with `addresses` is the number the cost is for. */
export const chosenRows = (_list: PublicationList, _selection: Selection, _mine: readonly string[]): ReadonlySet<number> => new Set();
