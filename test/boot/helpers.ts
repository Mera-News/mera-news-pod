import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeDir } from '../remove-dir';
import { defaultSchemaPath, startFakeDataServer, startFakeModel, type FakeDataServer, type FakeModel } from '../../src/testing';

export const fixture = (name: string) => path.join(__dirname, 'fixtures', name);

export interface World {
  home: string;
  data: FakeDataServer;
  model: FakeModel;
  close(): Promise<void>;
}

/** A temporary home, a pod.json that points at two local fakes, and the fakes. */
export async function world(extraConfig: object = {}): Promise<World> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pod-boot-'));
  const data = await startFakeDataServer({ schemaPath: defaultSchemaPath(), articles: [{ _id: 'a1', title: 'One' }], topics: {} });
  const model = await startFakeModel();
  fs.writeFileSync(path.join(home, 'pod.json'), JSON.stringify({ dataServer: { url: data.origin }, ai: { baseUrl: model.baseUrl, model: 'm' }, language: 'en', ...extraConfig }));
  return {
    home,
    data,
    model,
    async close() {
      await endPods(home);
      await data.close();
      await model.close();
      removeDir(home);
    },
  };
}

export { removeDir };

export interface Child {
  proc: ChildProcess;
  /** Resolves with the first message that is not a log line: { ready } or { error }. */
  first: Promise<{ ready?: true; error?: string }>;
  logs: string[];
  exited: Promise<number | null>;
  /** Rejects, with how the process ended and its last stderr lines, if it ends before answering. */
  ask(cmd: string, arg?: unknown): Promise<any>;
  kill(): void;
}

const alive = new Map<ChildProcess, { home: string; exited: Promise<unknown> }>();
/** Every test file calls this in its `after`, so a failed run leaves no pod behind. */
export const killAll = () => alive.forEach((_, p) => p.kill('SIGKILL'));
/**
 * Ends every pod still running on `home` and waits for it to exit, so its files are closed: a test may
 * end with a pod it never stopped, or one whose stop reply came just before its exit.
 */
export async function endPods(home: string) {
  const ending = [...alive].filter(([, a]) => a.home === home);
  ending.forEach(([p]) => p.kill('SIGKILL'));
  await Promise.all(ending.map(([, a]) => a.exited));
}

export function startPod(home: string, env: NodeJS.ProcessEnv = {}, script = fixture('pod-child.ts')): Child {
  const proc = spawn(process.execPath, ['--import', 'tsx', script], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, MERA_POD_HOME: home, ...env },
  });
  const logs: string[] = [];
  const stderr: string[] = [];
  proc.stderr!.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk);
    stderr.push(...chunk.toString().split('\n').filter(Boolean));
    stderr.splice(0, Math.max(0, stderr.length - 20));
  });
  let ended: Error | undefined;
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let id = 0;
  let resolveFirst!: (v: { ready?: true; error?: string }) => void;
  const first = new Promise<{ ready?: true; error?: string }>((r) => (resolveFirst = r));
  const exited = new Promise<number | null>((r) =>
    proc.once('exit', (code, signal) => {
      alive.delete(proc);
      ended = new Error(`the pod process ended (exit code ${code}, signal ${signal}); last stderr lines:\n${stderr.join('\n') || '(none)'}`);
      waiting.forEach((w) => w.reject(ended!));
      waiting.clear();
      resolveFirst({ error: 'the pod process ended before it reported' });
      r(code);
    }),
  );
  alive.set(proc, { home, exited });
  proc.on('message', (m: any) => {
    if (m.log) logs.push(m.log);
    else if (m.ready || m.error) resolveFirst(m);
    else if (m.id !== undefined) {
      waiting.get(m.id)?.resolve(m.value);
      waiting.delete(m.id);
    }
  });
  return {
    proc,
    first,
    logs,
    exited,
    ask: (cmd, arg) => new Promise((resolve, reject) => {
      if (ended) return reject(ended);
      const n = ++id;
      waiting.set(n, { resolve, reject });
      // With a callback a closed channel is not an 'error' event; the exit handler rejects with the details.
      proc.send({ id: n, cmd, arg }, (error) => {
        if (error && ended) reject(ended);
      });
    }),
    kill: () => proc.kill('SIGKILL'),
  };
}
