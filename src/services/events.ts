// Tells plugins when what a snapshot serves has changed. WatermelonDB reports every write to a
// table, because runtime writes never use raw SQL, so one subscription sees reads, jobs and commands.
import type { PodServices } from '../plugin-api';
import { client } from './client';

type Subscription = { unsubscribe(): void };

export const DEBOUNCE_MS = 2000;

export function createEvents(log: (line: string) => void): { events: PodServices['events']; poke(): void; stop(): void } {
  const { default: database } = client<{ default: { withChangesForTables(tables: string[]): { subscribe(next: () => void): Subscription } } }>('database/index');
  const { SYNC_TABLES } = client<{ SYNC_TABLES: { name: string }[] }>('sync/tables');
  const changed = new Set<() => void>();
  let timer: NodeJS.Timeout | undefined;

  // The window opens at the first change and does not move, so a steady stream of writes still fires.
  const poke = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      for (const listener of [...changed]) {
        try {
          Promise.resolve(listener()).catch((error) => log(`A change listener failed: ${(error as Error).message}`));
        } catch (error) {
          log(`A change listener failed: ${(error as Error).message}`);
        }
      }
    }, DEBOUNCE_MS);
    timer.unref();
  };
  // The settings table is in the list, so this also sees a changed setting a snapshot serves.
  const sub = database.withChangesForTables(SYNC_TABLES.map((t) => t.name)).subscribe(poke);

  return {
    events: {
      on(event: 'changed' | 'notify', listener: any) {
        // 'notify' is accepted for old plugins and never fires: the Mera News app no longer pairs with pods.
        if (event !== 'changed') return () => {};
        changed.add(listener);
        return () => void changed.delete(listener);
      },
    } as PodServices['events'],
    poke,
    stop() {
      sub.unsubscribe();
      clearTimeout(timer);
      timer = undefined;
      changed.clear();
    },
  };
}
