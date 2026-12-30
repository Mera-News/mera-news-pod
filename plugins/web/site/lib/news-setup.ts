// Setting up a news server on this computer: the choices, kept in this browser, and what to do next.
import type { NewsServerView, Reads, SourcesReply } from './api';
import type { Selection } from './publications';

/** localStorage `mera-news-server-setup`. */
export interface Draft {
  /** `PublicationList.id` the rows belong to. */
  list: string | null;
  screen: 'which' | 'when' | 'last' | 'progress';
  selection: Selection;
  everyMinutes: number | null;
  startWithComputer: boolean;
}
export const readDraft = (): Draft | null => null;
export const saveDraft = (_draft: Draft | null): void => {};

export type Move =
  | { do: 'download' | 'wait' | 'schedule' | 'switch' | 'fetch' | 'done' }
  /** Rows not in the running server yet, and pasted addresses it does not have. */
  | { do: 'load'; rows: number[] }
  | { do: 'addresses'; addresses: string[] }
  | { do: 'stuck'; code: string; message: string | null; next: string | null };
/** From what is true now, so every move can be made twice. `sources` null: they cannot be read yet. */
export const nextMove = (_draft: Draft, _server: NewsServerView, _source: Reads['/api/news-source/'], _sources: SourcesReply | null): Move => ({ do: 'wait' });

/** "Start with this computer" was asked in the setup of a news server, so the first run does not ask again. */
export const loginAsked = (): boolean => false;
