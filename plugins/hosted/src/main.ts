import { createHosted } from './app';
import { createServer } from './server';

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
};

const server = createServer(
  createHosted({
    origin: new URL(need('PUBLIC_ORIGIN')).origin,
    newsUrl: need('NEWS_API_URL'),
    secret: need('MCP_TOKEN_SECRET'),
    edgeToken: process.env.NEWS_EDGE_TOKEN || undefined,
    anyKey: process.env.ACCEPT_ANY_KEY === 'true',
  }),
);
server.listen(Number(process.env.PORT ?? 8080));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
