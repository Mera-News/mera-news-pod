// The supervisor's control server: what `mera-news status`, `stop` and `update` talk to. Loopback
// only, one bearer token from run.json, and no browser: any Origin header is refused, so a web
// page cannot reach it even if it guesses the port.
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ControlHandlers {
  status(): unknown;
  /** Each runs after the reply is sent. */
  stop(): void;
  restart(): void;
  update(): { updating: boolean; version?: string };
  uninstall(deleteData: boolean): void;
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
    switch (route) {
      case 'GET /status':
        return send(200, h.status());
      case 'POST /stop':
        later(h.stop);
        return send(200, { stopping: true });
      case 'POST /restart':
        later(h.restart);
        return send(200, { restarting: true });
      case 'POST /update':
        return send(200, h.update());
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
