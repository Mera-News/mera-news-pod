// The built website on the sample replies: every page, with no pod, no AI service and no news server.
//
//   npx tsx web/test/demo.ts [--case ai|agent|none] [--empty] [--setup] [--long] [--news <scene>] [--port 8799]
//
// `--news` puts the news server in one state (NEWS_SCENES in fixtures/news.ts). Setting one up and changing
// it then moves by itself, a stage every few seconds.
//
// Every route answers its sample, whether its server part is written yet or not, so nothing here reads
// or changes this computer. Setup and the news server move from step to step; everything else answers the same each time.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { SetupStep } from 'mera-news-pod/plugin-api';
import type { AiCase, FirstRunStep } from '../src/reply-types';
import { loadSite } from '../src/site';
import { NEWS_SCENES, type NewsScene } from './fixtures/news';
import { samples, type SampleOptions } from './fixtures/replies';

const { values: o } = parseArgs({
  options: { case: { type: 'string', default: 'ai' }, empty: { type: 'boolean' }, setup: { type: 'boolean' }, long: { type: 'boolean' }, news: { type: 'string', default: 'mera' }, port: { type: 'string', default: '0' } },
});
if (!['ai', 'agent', 'none'].includes(o.case)) throw new Error('--case is ai, agent or none');
if (!(NEWS_SCENES as readonly string[]).includes(o.news)) throw new Error(`--news is one of: ${NEWS_SCENES.join(', ')}`);

const files = loadSite(path.join(__dirname, '..', 'site', 'out'));
const options: SampleOptions = { case: o.case as AiCase, empty: o.empty, setup: o.setup, long: o.long, image: '/apple-touch-icon.png', news: o.news as NewsScene };
const s = samples(options);
const get = s.get as unknown as Record<string, unknown>;
const post = s.post as unknown as Record<string, unknown>;
/** Open streams, true for the change stream. */
const streams = new Map<http.ServerResponse, boolean>();

const setupTo = (step: SetupStep, done = false) => {
  const state = { ...s.get['/api/setup/'], step, done };
  s.get['/api/setup/'] = state;
  s.post['/api/setup/go/'] = state;
  s.get['/api/status/'].firstRun = { step: done ? 'done' : 'setup', setup: { done, step } };
};
const STAGE_MS = 4000;
let stage: ReturnType<typeof setTimeout> | undefined;
/** Moves the news server through these states, the first at once. */
const play = (...[scene, ...rest]: NewsScene[]) => {
  clearTimeout(stage);
  options.news = scene;
  const next = samples(options);
  for (const route of ['/api/news-source/', '/api/news-server/', '/api/news-health/', '/api/sources/', '/api/sources/list/']) get[route] = (next.get as unknown as Record<string, unknown>)[route];
  s.get['/api/status/'].dataServer = next.get['/api/status/'].dataServer;
  s.refused = next.refused;
  if (rest.length) stage = setTimeout(() => play(...rest), STAGE_MS);
};
/** What a write changes for the next read: the first run, setup and the news server. */
const moved: Record<string, (body: Record<string, unknown>) => void> = {
  '/api/first-run/': (b) => {
    s.get['/api/status/'].firstRun.step = b.step as FirstRunStep;
    s.post['/api/first-run/'] = { step: b.step as FirstRunStep };
  },
  '/api/setup/go/': (b) => setupTo(b.step as SetupStep),
  '/api/setup/finish/': () => setupTo('ending', true),
  '/api/news-server/download/': () => play('downloading', 'unpacking', 'downloaded'),
  '/api/news-server/cancel/': () => play('new'),
  '/api/news-server/remove/': () => play('mera'),
  '/api/news-server/restart/': () => play('starting', 'own'),
  '/api/news-server/settings/': (b) => {
    options.every = b.everyMinutes as number | null;
    play(options.news!);
  },
  '/api/news-source/': (b) => (b.kind === 'own' ? play('starting', 'own-empty') : play(b.kind === 'other' ? 'other' : 'mera')),
  '/api/sources/change/': () => (options.news === 'own-empty' ? play('model', 'first-fetch', 'own') : undefined),
  '/api/sources/fetch/': () => play('own-fetching', 'own'),
};

const server = http.createServer(async (req, res) => {
  const at = (req.url ?? '/').split('?')[0];
  const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
  if (at === '/api/events/' || at === '/api/chat/stream/') {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    res.write(`${JSON.stringify(at === '/api/events/' ? { changed: 0 } : get['/api/chat/'])}\n`);
    streams.set(res, at === '/api/events/');
    return void res.on('close', () => streams.delete(res));
  }
  if (req.method === 'POST') {
    let text = '';
    for await (const chunk of req) text += chunk;
    if (at === '/api/session/') return json(200, { session: 'demo' });
    if (!(at in post)) return json(404, { error: 'unknown_route', message: `The samples have no POST ${at}.`, next: 'Add it to fixtures/replies.ts.' });
    const body = JSON.parse(text || '{}') as Record<string, unknown>;
    // As in the pod: only a new or restarted Feed starts from the top.
    if (at === '/api/feed/') s.post['/api/feed/'].reset = body.session === null || body.reset === true;
    moved[at]?.(body);
    json(200, post[at]);
    // As in the pod: a change is followed by a line on the change stream.
    if (moved[at]) for (const [stream, changes] of streams) if (changes) stream.write('{"changed":1}\n');
    return;
  }
  if (at in s.refused) return json(400, s.refused[at as keyof typeof s.refused]);
  if (at.startsWith('/api/')) return at in get ? json(200, get[at]) : json(404, { error: 'unknown_route', message: `The samples have no GET ${at}.`, next: 'Add it to fixtures/replies.ts.' });
  const file = files.get(at) ?? files.get('/404.html');
  if (!file) return void res.writeHead(404).end();
  res.writeHead(files.has(at) ? 200 : 404, file.headers).end(file.body);
});
server.listen(Number(o.port), '127.0.0.1', () => console.log(`http://127.0.0.1:${(server.address() as AddressInfo).port}/#c=demo`));
setInterval(() => {
  for (const stream of streams.keys()) stream.write('\n');
}, 15_000);
