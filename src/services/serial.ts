// One job at a time per key. Two tabs that read a settings row, change it and write it back would
// otherwise lose one of the changes.
const chains = new Map<string, Promise<unknown>>();

export function serial<T>(key: string, job: () => T | Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(job);
  // Holds no result, and a key that has nothing waiting is forgotten: some keys name one page or one article.
  const settled = run.then(
    () => {},
    () => {},
  );
  chains.set(key, settled);
  void settled.then(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
  return run;
}
