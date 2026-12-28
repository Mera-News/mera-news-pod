// The Node server around the hosted app.
import { toNodeHandler } from '@modelcontextprotocol/node';
import http from 'node:http';
import { MAX_BODY } from './app';

export function createServer(fetchHandler: (req: Request) => Promise<Response>): http.Server {
  // Only the kind of failure is logged, never the request.
  const onerror = () => console.error(JSON.stringify({ severity: 'ERROR', message: 'A request could not be served.' }));
  const server = http.createServer(toNodeHandler({ fetch: fetchHandler }, { onerror, maxRequestBodySize: MAX_BODY }));
  server.requestTimeout = 30_000;
  return server;
}
