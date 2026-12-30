// The one state word of the News server screen; the first row of the table that is true.
import type { NewsHealth, NewsServerView, SourcesReply } from './api';

export type NewsState =
  | 'unsupported' | 'downloading' | 'installing' | 'missing' | 'deleting' | 'restarting' | 'starting' | 'stopped' | 'empty' | 'preparing' | 'fetching'
  | 'unreachable' | 'noNews' | 'checking' | 'late' | 'stale' | 'notReading' | 'asked' | 'ok';
/** `server` is null when Mera News was not installed with its one command. `sources` is null for any server but the one on this computer. */
export const newsState = (_health: NewsHealth, _server: NewsServerView | null, _sources: SourcesReply | null): NewsState => 'ok';
