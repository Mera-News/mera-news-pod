// The supervisor's control server: what `mera-news status`, `stop` and `update` talk to. Loopback
// only, one bearer token from run.json, and no browser: any Origin header is refused, so a web
// page cannot reach it even if it guesses the port.
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NewsServerView } from '../../../web/src/app-home';
import { NewsError } from '../../../web/src/news';

export interface ControlHandlers {
  status(): unknown;
  /** Each runs after the reply is sent. */
  stop(): void;
  restart(): void;
  /** Checks for a new version first. `error`: none is known and it could not be asked. */
  update(): Promise<{ updating: boolean; version?: string; error?: string }>;
  /** The update that runs, or why the last one asked for failed. */
  updateState(): { updating: { version: string; doneBytes: number; bytes: number | null } | null; error: string | null };
  uninstall(deleteData: boolean): void;
  newsServer(): NewsServerView;
  /** A refusal is thrown as a NewsError. */
  downloadNewsServer(): NewsServerView;
  cancelNewsServer(): NewsServerView;
  removeNewsServer(deleteData: boolean): Promise<NewsServerView>;
  /** These three answer at once, and `doing` says the work is still to come. */
  newsServerSettings(everyMinutes: number | null): NewsServerView;
  restartNewsServer(): NewsServerView;
  deleteOldNews(days: number): NewsServerView;
}

const digest = (s: string) => createHash('sha256').update(s).digest();

export async function startControl(token: string, h: ControlHandlers): Promise<{ port: number; close(): Promise<void> }> {
  const want = digest(`Bearer ${token}`);
  let port = 0;
  const server = http.createServer((req, res) => {
    const send = (code: number, body?: unknown) => {
      res.writeHead(code, body === undefined ? {} : { 'content-type': 'application/json' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (req.headers.origin !== undefined || !hosts.includes(req.headers.host ?? '')) return send(403);
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), want)) return send(401);
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = `${req.method} ${url.pathname}`;
    const later = (fn: () => void) => res.once('finish', fn);
    const orRefusal = async (fn: () => NewsServerView | Promise<NewsServerView>) => {
      try {
        send(200, await fn());
      } catch (e) {
        if (e instanceof NewsError) return send(409, { code: e.code, message: e.message, next: e.next });
        console.error(`Mera News hit a problem: ${(e as Error).message}`);
        send(500);
      }
    };
    const badInput = () => {
      throw new NewsError('bad_input', 'That is not a value the news server takes.', 'Reload the page and try again.');
    };
    switch (route) {
      case 'GET /news-server':
        return orRefusal(h.newsServer);
      case 'POST /news-server/download':
        return orRefusal(h.downloadNewsServer);
      case 'POST /news-server/cancel':
        return orRefusal(h.cancelNewsServer);
      case 'POST /news-server/remove':
        return orRefusal(() => h.removeNewsServer(url.searchParams.get('deleteData') === '1'));
      case 'POST /news-server/settings': {
        // 0 is "only when you ask"; a missing number must not be read as 0.
        const given = url.searchParams.get('everyMinutes') ?? '';
        const n = /^\d+$/.test(given) ? Number(given) : NaN;
        return orRefusal(() => (n === 0 || (n >= 30 && n <= 1440) ? h.newsServerSettings(n || null) : badInput()));
      }
      case 'POST /news-server/restart':
        return orRefusal(h.restartNewsServer);
      case 'POST /news-server/delete-old': {
        const days = Number(url.searchParams.get('days'));
        return orRefusal(() => ([7, 30, 90].includes(days) ? h.deleteOldNews(days) : badInput()));
      }
      case 'GET /status':
        return send(200, h.status());
      case 'POST /stop':
        later(h.stop);
        return send(200, { stopping: true });
      case 'POST /restart':
        later(h.restart);
        return send(200, { restarting: true });
      case 'POST /update':
        return void h.update().then((r) => send(200, r), () => send(500));
      case 'GET /update':
        return send(200, h.updateState());
      case 'POST /uninstall': {
        const deleteData = url.searchParams.get('deleteData') === '1';
        later(() => h.uninstall(deleteData));
        return send(200, { removing: true });
      }
      default:
        return send(404);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = (server.address() as AddressInfo).port;
  return {
    port,
    close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}
