// The one state word of the News server screen; the first row of the table that is true.
import type { NewsHealth, NewsServerView, SourcesReply } from './api';

export type NewsState =
  | 'unsupported' | 'downloading' | 'installing' | 'older' | 'missing' | 'deleting' | 'restarting' | 'starting' | 'stopped' | 'empty' | 'preparing' | 'fetching'
  | 'unreachable' | 'noNews' | 'checking' | 'late' | 'stale' | 'notReading' | 'asked' | 'ok';

/** `server` is null when Mera News was not installed with its one command. `sources` is null for any server but the one on this computer. */
export function newsState(health: NewsHealth, server: NewsServerView | null, sources: SourcesReply | null): NewsState {
  const own = health.kind === 'own';
  const has = (code: NewsHealth['problems'][number]['code']) => health.problems.some((p) => p.code === code);
  if (own && server) {
    if (server.state === 'unsupported') return 'unsupported';
    if (server.state === 'downloading') return 'downloading';
    if (server.state === 'unpacking') return 'installing';
    if (server.state === 'not_downloaded') return ['starting', 'ready'].includes(server.running) ? 'older' : 'missing';
    if (server.doing) return server.doing;
    if (server.running === 'starting') return 'starting';
    if (server.running === 'failed') return 'stopped';
  }
  if (own && sources) {
    if (!sources.feeds.length) return 'empty';
    if (['downloading', 'loading'].includes(sources.status.model.state)) return 'preparing';
    if (sources.status.fetching || sources.status.ingest) return 'fetching';
  }
  if (!own && has('unreachable')) return 'unreachable';
  if (health.problems.some((p) => p.stops)) return 'noNews';
  // A server on this computer that does not answer yet is not known to be well either.
  if (own ? !sources : !health.check) return 'checking';
  if (has('late')) return 'late';
  if (has('stale')) return 'stale';
  if (has('not_read')) return 'notReading';
  if (own && server && server.everyMinutes === null) return 'asked';
  return 'ok';
}

/** The problems under the state: never the one the state itself says, nor a slow one while the server is still at work. */
export function shownProblems(state: NewsState, problems: NewsHealth['problems']): NewsHealth['problems'] {
  const said: Partial<Record<NewsState, string>> = { stopped: 'stopped', missing: 'missing', late: 'late', stale: 'stale', notReading: 'not_read' };
  const settled = ['late', 'stale', 'notReading', 'asked', 'ok', 'noNews', 'unreachable'].includes(state);
  const first = state === 'noNews' ? problems.find((p) => p.stops)?.code : state === 'unreachable' ? 'unreachable' : said[state];
  return problems.filter((p) => p.code !== first && (settled || !['stopped', 'missing', 'late', 'stale', 'not_read'].includes(p.code)));
}
