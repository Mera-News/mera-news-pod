// What a news server on this computer costs the reader, in words, from measured points.
import type { NewsServerView } from './api';

export type CostView = Pick<NewsServerView, 'bytes' | 'diskBytes' | 'modelBytes' | 'dataBytes' | 'state'>;

/** Every line as the reader sees it, "about" included. null: nothing to say. */
export interface Cost {
  firstNews: string;
  /** When all of the first fetch is in. */
  firstAll: string | null;
  eachFetch: string;
  internet: string;
  disk: string;
  diskGrows: string;
  memory: string;
  /** Said when a fetch may not end before the next one is due. */
  fits: string | null;
  /** What the numbers were worked out from. */
  basis: string;
}
/** `everyMinutes` null: only when asked. */
export const costOf = (_publications: number, _everyMinutes: number | null, _view: CostView): Cost => ({
  firstNews: '', firstAll: null, eachFetch: '', internet: '', disk: '', diskGrows: '', memory: '', fits: null, basis: '',
});

export interface Lighter {
  id: 'only20' | 'mera' | 'ownMachine';
  label: string;
  /** What it changes, at the end of its row. */
  effect: string;
}
/** What the reader can do to make it lighter. `country` is the name for "Only 20 from ...". */
export const lighter = (_choice: { publications: number; everyMinutes: number | null; country: string | null }, _view: CostView): Lighter[] => [];
