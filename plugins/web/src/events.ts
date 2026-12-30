// Tells an open page that something changed: one JSON line per change, with a count and nothing else, so
// the page asks its own route again. An empty line every 15 s shows that the connection is alive.
import type http from 'node:http';
import type { PodServices } from 'mera-news-pod/plugin-api';
import type { ChangeLine } from './reply-types';

export const HEARTBEAT_MS = 15_000;

export function createEvents(services: Pick<PodServices, 'events'>) {
  let changed = 0;
  async function stream(req: http.IncomingMessage, res: http.ServerResponse) {
    const line = () => void res.write(`${JSON.stringify({ changed } satisfies ChangeLine)}\n`);
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    // The first line at once: a page that was away asks again, whatever it missed.
    line();
    const stop = services.events.on('changed', () => {
      changed++;
      line();
    });
    const beat = setInterval(() => res.write('\n'), HEARTBEAT_MS);
    res.on('close', () => {
      clearInterval(beat);
      stop();
    });
    if (req.destroyed) res.destroy();
  }
  return { streams: { '/api/events/': stream } };
}
