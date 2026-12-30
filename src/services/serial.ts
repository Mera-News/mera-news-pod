// One job at a time per key. Two tabs that read a settings row, change it and write it back would
// otherwise lose one of the changes.
const chains = new Map<string, Promise<unknown>>();

export function serial<T>(key: string, job: () => T | Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(job);
  chains.set(key, run.catch(() => {}));
  return run;
}
