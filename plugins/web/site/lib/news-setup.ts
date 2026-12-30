// Setting up a news server on this computer: the choices, kept in this browser, and what to do next.
import type { NewsServerView, PublicationList, Reads, SourcesReply } from './api';
import { chosenRows, type Selection } from './publications';

/** localStorage `mera-news-server-setup`. */
export interface Draft {
  /** `PublicationList.id` the rows belong to. */
  list: string | null;
  screen: 'which' | 'when' | 'last' | 'progress';
  selection: Selection;
  everyMinutes: number | null;
  startWithComputer: boolean;
  /** The reader's countries, alpha-3: they order "20 in a language", so the same 20 are shown and loaded. */
  mine?: string[];
  /** An earlier news server is used again: what it has is what it fetches. */
  again?: boolean;
  /** Pasted addresses already given to the server, taken or refused. */
  sent?: string[];
  /** The refused ones, with the server's sentence. */
  failed?: { address: string; message: string }[];
  /** A fetch was asked for. */
  asked?: boolean;
  /** The choices are in the server: from here on only the News server screen changes them. */
  loaded?: boolean;
}

const DRAFT = 'mera-news-server-setup';
const LOGIN = 'mera-news-login-asked';

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; the choices then last until the page is left.
  }
};

export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(stored(DRAFT) ?? 'null') as (Omit<Draft, 'selection'> & { selection: Omit<Selection, 'rows'> & { rows: number[] } }) | null;
    return d && Array.isArray(d.selection?.rows) ? { ...d, selection: { ...d.selection, rows: new Set(d.selection.rows) } } : null;
  } catch {
    return null;
  }
}
export const saveDraft = (draft: Draft | null): void => store(DRAFT, draft && JSON.stringify({ ...draft, selection: { ...draft.selection, rows: [...draft.selection.rows] } }));

export type Move =
  | { do: 'download' | 'wait' | 'schedule' | 'switch' | 'fetch' | 'done' }
  /** Rows not in the running server yet, and pasted addresses it does not have. */
  | { do: 'load'; rows: number[] }
  | { do: 'addresses'; addresses: string[] }
  | { do: 'stuck'; code: string; message: string | null; next: string | null };

const stuck = (code: string, message: string | null = null, next: string | null = null): Move => ({ do: 'stuck', code, message, next });
const WAIT: Move = { do: 'wait' };

/** From what is true now, so every move can be made twice. `sources` null: they cannot be read yet. */
export function nextMove(draft: Draft, server: NewsServerView, source: Reads['/api/news-source/'], sources: SourcesReply | null, list: PublicationList): Move {
  if (server.state === 'unsupported') return stuck('news_server_unsupported');
  if (server.state === 'not_downloaded') return server.error ? stuck(server.error.code, server.error.message, server.error.next) : { do: 'download' };
  if (server.state !== 'downloaded' || server.doing) return WAIT;
  // Before the switch, so the first start already has it.
  if (!draft.loaded && server.everyMinutes !== draft.everyMinutes) return { do: 'schedule' };
  if (source.kind !== 'own') return { do: 'switch' };
  if (server.running === 'failed') return stuck('stopped', server.fault?.message ?? null);
  if (server.running !== 'ready' || !sources) return WAIT;

  const { feeds, status } = sources;
  const have = new Set(feeds.map((f) => f.url));
  if (!draft.again && !draft.loaded) {
    if (draft.list !== list.id) return stuck('list_changed');
    const rows = [...chosenRows(list, draft.selection, draft.mine ?? [])].filter((i) => !have.has(list.rows[i]![3]));
    if (rows.length) return { do: 'load', rows };
    const addresses = draft.selection.way === 'myself' ? draft.selection.addresses.filter((a) => !draft.sent?.includes(a) && !have.has(a)) : [];
    if (addresses.length) return { do: 'addresses', addresses };
  }
  if (!feeds.length) return stuck('no_publications');
  if (status.model.state === 'failed') return stuck('model', status.model.message);
  if (status.fetching || status.ingest) return WAIT;
  // It is on its way: the fetch waits for the model.
  if (draft.asked && status.model.state !== 'ready') return WAIT;
  const unfetched = feeds.some((f) => f.status === 'not_fetched');
  // The route starts no second fetch while the one from the server's start still waits for the model.
  if (!status.lastIngestAt || (!draft.asked && (unfetched || draft.again))) return { do: 'fetch' };
  return unfetched || status.model.state !== 'ready' ? WAIT : { do: 'done' };
}

/** "Start with this computer" was asked in the setup of a news server, so the first run does not ask again. */
export const loginAsked = (): boolean => stored(LOGIN) === '1';
export const noteLoginAsked = (): void => store(LOGIN, '1');
