import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createFacts(_deps: AreaDeps): { facts: PodServices['facts']; clear?(): void; stop?(): void } {
  return { facts: { cards: notReady, page: notReady, topicArticles: notReady, edit: notReady } };
}
