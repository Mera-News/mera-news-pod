// "What's wrong with this story?": the menu, each answer, and its end. What the person answers is
// their own data and is never logged.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { bad, idOf } from './args';
import { articleOf, inSiteWords } from './article';

const answerOf = (v: unknown) => idOf(v, 'choice');

export function createFeedback(services: Pick<PodServices, 'feedback'>) {
  const f = () => services.feedback;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    async '/api/feedback/'(q) {
      const id = articleOf(q.get('id'));
      return inSiteWords(() => f().open(id));
    },
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/feedback/answer/'(body) {
      const id = articleOf(body.id);
      const leaf = answerOf(body.leaf);
      if (!Array.isArray(body.path) || !body.path.length || body.path.length > 4) throw bad('This choice could not be found.');
      const path = body.path.map(answerOf);
      const value = body.value === undefined ? undefined : answerOf(body.value);
      return inSiteWords(() => f().answer(id, { leaf, path, ...(value ? { value } : {}) }));
    },
    async '/api/feedback/close/'(body) {
      const id = articleOf(body.id);
      return inSiteWords(() => f().close(id));
    },
  };
  return { reads, writes };
}
