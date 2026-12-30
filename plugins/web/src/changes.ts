// The changes to the profile: list them and take one back.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { idOf, NewsError } from './args';
import { refreshHint } from './you';

export function createChanges(services: PodServices, dataDir: string) {
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/changes/': () => services.changes.list(),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/changes/undo/'(body) {
      const id = idOf(body.id, 'change');
      try {
        const done = await services.changes.undo(id);
        // The change taken back may be a fact's or a topic's, which the assistant's session hint counts.
        await refreshHint(services, dataDir);
        return done;
      } catch (e) {
        if ((e as { code?: string }).code !== 'revert_failed') throw e;
        throw new NewsError('revert_failed', "This change can't be reverted right now.", 'Reload the page to see your profile as it is now.');
      }
    },
  };
  return { reads, writes };
}
