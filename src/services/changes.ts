// The latest changes to the profile, as the Mera News app's "Changes to your profile" lists them.
import type { PodServices } from '../plugin-api';
import type { AreaDeps } from './area';
import { client } from './client';
import { PodError } from './ledger';
import { changeSummary, isRevertible, sourceLabelKey, targetIdOf, undoNeedsTarget, type ChangeRow, type ChangeTarget } from './ported/change-summary';

type Row = ChangeRow & { source: string; reverted: boolean; createdAt: Date };

const log = () =>
  client<{
    getRecent(limit: number): Promise<Row[]>;
    getChangeTargets(ids: string[]): Promise<Map<string, ChangeTarget>>;
    revertChange(id: string): Promise<boolean>;
  }>('database/services/persona-change-log-service');

const revertFailed = () => new PodError('revert_failed', "This change can't be reverted right now.", 'call changes.list for what can be undone');

async function read() {
  const rows = await log().getRecent(100);
  // A publication preference names its publication itself.
  const targets = await log().getChangeTargets(rows.filter((r) => r.actionType !== 'set_publication_pref').map(targetIdOf).filter(Boolean));
  const ctx = { targets, rowsById: new Map(rows.map((r) => [r.id, r])) };
  const canUndo = (r: Row) => !r.reverted && isRevertible(r.actionType) && (!undoNeedsTarget(r.actionType) || targets.has(targetIdOf(r)));
  return { rows, ctx, canUndo };
}

export function createChanges(_deps: AreaDeps): { changes: PodServices['changes']; clear?(): void; stop?(): void } {
  return {
    changes: {
      async list() {
        const { rows, ctx, canUndo } = await read();
        return {
          changes: rows.map((r) => ({
            id: r.id,
            at: r.createdAt.toISOString(),
            source: sourceLabelKey(r.source),
            text: changeSummary(r, ctx),
            undone: r.reverted,
            canUndo: canUndo(r),
          })),
        };
      },
      async undo(id) {
        const { rows, canUndo } = await read();
        const row = rows.find((r) => r.id === id);
        if (!row || !canUndo(row) || !(await log().revertChange(row.id).catch(() => false))) throw revertFailed();
        return { ok: true };
      },
    },
  };
}
