import type { PodServices } from '../plugin-api';
import { notReady, type AreaDeps } from './area';

export function createArticle(_deps: AreaDeps): { article: PodServices['article']; clear?(): void; stop?(): void } {
  return { article: { get: notReady, visits: notReady, related: notReady, opened: notReady, visited: notReady } };
}
