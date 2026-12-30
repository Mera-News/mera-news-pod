// The built website on the sample replies: every page, with no pod, no AI service and no news server.
//
//   npx tsx web/test/demo.ts [--case ai|agent|none] [--empty] [--long] [--chat] [--setup <step>] [--first-run <step>]
//                            [--news <scene>] [--port 8799]
//
// `--setup live|trust|follow|facts|feed|ending` stands in the middle of setup. `--first-run welcome|source|
// starters|ai|login|setup|done` stands there in the first run. `--chat` has one of every card in the chat.
// `--news` puts the news server in one state (NEWS_SCENES in fixtures/news.ts). Setting one up and changing
// it then moves by itself, a stage every few seconds.
//
// Nothing here reads or changes this computer. What the reader changes stays until the demo is stopped
// (fixtures/demo-pod.ts).
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { SetupStep } from 'mera-news-pod/plugin-api';
import type { AiCase, FirstRunStep } from '../src/reply-types';
import { loadSite } from '../src/site';
import { PICTURES } from './fixtures/catalog';
import { demoPod } from './fixtures/demo-pod';
import { NEWS_SCENES, type NewsScene } from './fixtures/news';
import { setupSteps } from './fixtures/replies';

const { values: o } = parseArgs({
  options: {
    case: { type: 'string', default: 'ai' }, empty: { type: 'boolean' }, long: { type: 'boolean' }, chat: { type: 'boolean' },
    setup: { type: 'string' }, 'first-run': { type: 'string' }, news: { type: 'string', default: 'mera' }, port: { type: 'string', default: '0' },
  },
});
const one = (flag: string, value: string | undefined, of: readonly string[]) => {
  if (value !== undefined && !of.includes(value)) throw new Error(`${flag} is one of: ${of.join(', ')}`);
};
one('--case', o.case, ['ai', 'agent', 'none']);
one('--news', o.news, NEWS_SCENES);
one('--setup', o.setup, setupSteps(o.case as AiCase));
one('--first-run', o['first-run'], ['welcome', 'source', 'starters', 'ai', 'login', 'setup', 'done']);

const files = loadSite(path.join(__dirname, '..', 'site', 'out'));
const pictures = new Map(PICTURES.map((svg, i) => [`/demo/picture-${i + 1}.svg`, svg]));
const pod = demoPod({
  case: o.case as AiCase, empty: o.empty, long: o.long, chat: o.chat, setup: o.setup as SetupStep | undefined,
  firstRun: o['first-run'] as FirstRunStep | undefined, news: o.news as NewsScene, pictures: [...pictures.keys()],
});

/** Open streams, true for the change stream. */
const streams = new Map<http.ServerResponse, boolean>();
const line = (stream: http.ServerResponse, changes: boolean) => stream.write(`${JSON.stringify(changes ? { changed: 1 } : pod.chat())}\n`);
const tell = () => {
  for (const [stream, changes] of streams) line(stream, changes);
};
pod.watch(tell);

const server = http.createServer(async (req, res) => {
  const [at = '/', query] = (req.url ?? '/').split('?');
  const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
  if (at === '/api/events/' || at === '/api/chat/stream/') {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    streams.set(res, at === '/api/events/');
    line(res, at === '/api/events/');
    return void res.on('close', () => streams.delete(res));
  }
  if (req.method === 'POST') {
    let text = '';
    for await (const chunk of req) text += chunk;
    if (at === '/api/session/') return json(200, { session: 'demo' });
    const reply = pod.post(at, JSON.parse(text || '{}') as Record<string, unknown>);
    json(reply.status, reply.body);
    // As in the pod: a change is followed by a line on the change stream.
    if (reply.changed) tell();
    return;
  }
  if (at.startsWith('/api/')) {
    const reply = pod.get(at, new URLSearchParams(query));
    return void json(reply.status, reply.body);
  }
  const picture = pictures.get(at);
  if (picture) return void res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(picture);
  const file = files.get(at) ?? files.get('/404.html');
  if (!file) return void res.writeHead(404).end();
  res.writeHead(files.has(at) ? 200 : 404, file.headers).end(file.body);
});
server.listen(Number(o.port), '127.0.0.1', () => console.log(`http://127.0.0.1:${(server.address() as AddressInfo).port}/#c=demo`));
setInterval(() => {
  for (const stream of streams.keys()) stream.write('\n');
}, 15_000);
