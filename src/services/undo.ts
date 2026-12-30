// Changes that can be taken back: a token for each, used once and for a limited time. Kept in memory,
// so a restart ends them. An old one is dropped when it is next looked at, so there is no timer.
import { randomUUID } from 'node:crypto';
import { PodError } from './ledger';

const TTL_MS = 600_000;
const held = new Map<string, { fn: () => unknown; until: number }>();

/** Holds what takes a change back, and answers its token. */
export function hold(fn: () => unknown, { ttlMs = TTL_MS }: { ttlMs?: number } = {}): string {
  const now = Date.now();
  for (const [token, h] of held) if (h.until <= now) held.delete(token);
  const token = randomUUID();
  held.set(token, { fn, until: now + ttlMs });
  return token;
}

/** The change can no longer be taken back. */
export const drop = (token: string): boolean => held.delete(token);

/** Every token, when what they would put back is gone. */
export const dropAllUndo = () => held.clear();

export const undo = {
  async run(token: string): Promise<{ ok: true }> {
    const h = held.get(token);
    held.delete(token); // before the work: a second click finds nothing to run twice
    if (!h || h.until <= Date.now()) throw new PodError('expired', 'Undo is no longer available.', 'make the change by hand');
    await h.fn();
    return { ok: true };
  },
};
