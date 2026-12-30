// What the person saw or opened on the Feed: the `feed_card_state_v1` row the Mera News app keeps, in
// its own format. The client's feed-order store writes the same row, but it is one per process and
// never loaded in a pod, so only its pure functions are used here.
import { client } from './client';
import { serial } from './serial';

type CardState = { state: 'viewed' | 'skipped'; at: number; keys?: string[] };
type States = Record<string, CardState>;

const KEY = 'feed_card_state_v1';
/** As long as the client remembers an opened story; older marks have no article left. */
const KEPT_MS = 30 * 24 * 3600_000;

const settings = () => client<{ getSetting(key: string): Promise<string | null>; setSetting(key: string, value: string): Promise<void> }>('database/services/setting-service');

export async function readCardStates(): Promise<States> {
  return client<{ parseCardState(raw: string | null): States }>('feed-ordering/read-snapshot').parseCardState(await settings().getSetting(KEY));
}

/** `edit` answers false when it changed nothing, and then nothing is written. */
const change = (edit: (states: States, now: number) => boolean): Promise<void> =>
  serial(KEY, async () => {
    const states = await readCardStates();
    const now = Date.now();
    if (!edit(states, now)) return;
    for (const [id, s] of Object.entries(states)) if (now - s.at > KEPT_MS) delete states[id];
    await settings().setSetting(KEY, client<{ serializeCardState(states: States): string }>('stores/feed-order-store').serializeCardState(states));
  });

/** Was on screen. Only where there is no mark yet: the first time counts, and an opened card stays opened. */
export const markSkipped = (rows: { id: string; stableClusterId: string | null; storyKey: string | null }[]): Promise<void> =>
  change((states, now) => {
    const fresh = rows.filter((r) => !states[r.id]);
    for (const r of fresh) {
      const keys = [r.stableClusterId, r.storyKey && `sk:${r.storyKey}`].filter((k): k is string => !!k);
      states[r.id] = { state: 'skipped', at: now, ...(keys.length ? { keys } : {}) };
    }
    return fresh.length > 0;
  });

/** Opened, saved or asked about. `keys` names its story once its row is gone: other article ids, the stable cluster id, `sk:<storyKey>`. */
export const markViewed = (id: string, keys: string[]): Promise<void> =>
  change((states, now) => {
    if (states[id]?.state === 'viewed') return false;
    states[id] = { state: 'viewed', at: now, ...(keys.length ? { keys } : {}) };
    return true;
  });
