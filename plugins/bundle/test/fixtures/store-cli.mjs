// Stands in for the store's local/dist/cli.mjs. `config set <key> <value>` writes the setting into
// the home; `serve` answers /health/ready and passes every other request to a fake data server,
// and stops when its parent's IPC channel closes, as the real store does.
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { defaultSchemaPath, startFakeDataServer } = require('mera-news-pod/testing');
const args = process.argv.slice(2);
const opt = (name) => args[args.indexOf(name) + 1];
const home = opt('--home');

if (args[0] === 'config' && args[1] === 'set') {
  // A test makes setting up a new store home fail by leaving this file beside it.
  if (fs.existsSync(path.join(path.dirname(home), 'store-config-fails'))) {
    console.error('config set failed');
    process.exit(1);
  }
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ [args[2]]: args[3] }));
} else if (args[0] === 'serve') {
  const port = Number(opt('--port'));
  const fake = await startFakeDataServer({
    schemaPath: defaultSchemaPath(),
    articles: [{ _id: 's1', title: 'Bakery opens on the canal' }],
    topics: { 'utrecht bakeries': ['s1'] },
  });
  const server = http.createServer(async (req, res) => {
    if (req.url === '/health/ready') return res.writeHead(200).end('ok');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = {};
    for (const k of ['content-type', 'accept', 'x-api-key']) if (req.headers[k]) headers[k] = req.headers[k];
    const up = await fetch(fake.origin + req.url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    res.writeHead(up.status, { 'content-type': up.headers.get('content-type') ?? 'application/json' });
    res.end(Buffer.from(await up.arrayBuffer()));
  });
  server.listen(port, '127.0.0.1', () => console.error(JSON.stringify({ event: 'serve_start', port })));
  process.once('disconnect', async () => {
    server.close();
    await fake.close();
    console.error(JSON.stringify({ event: 'serve_stop' }));
    process.exit(0);
  });
} else {
  console.error(`unknown command: ${args.join(' ')}`);
  process.exit(2);
}
