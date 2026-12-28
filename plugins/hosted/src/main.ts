import { toNodeHandler } from '@modelcontextprotocol/node';
import http from 'node:http';
import { createHosted } from './app';

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
};

const fetchHandler = createHosted({
  origin: new URL(need('PUBLIC_ORIGIN')).origin,
  newsUrl: need('NEWS_API_URL'),
  secret: need('MCP_TOKEN_SECRET'),
  edgeToken: process.env.NEWS_EDGE_TOKEN || undefined,
});
// Only the kind of failure is logged, never the request.
const onerror = () => console.error(JSON.stringify({ severity: 'ERROR', message: 'A request could not be served.' }));
const server = http.createServer(toNodeHandler({ fetch: fetchHandler }, { onerror }));
server.requestTimeout = 30_000;
server.listen(Number(process.env.PORT ?? 8080));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
