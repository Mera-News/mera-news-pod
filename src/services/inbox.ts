import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createInbox(_deps: AreaDeps): { inbox: PodServices['inbox']; clear?(): void; stop?(): void } {
  return { inbox: { list: notReady, read: notReady, remove: notReady, answer: notReady, addBack: notReady, plan: notReady, applyPlan: notReady, dropPlan: notReady } };
}
