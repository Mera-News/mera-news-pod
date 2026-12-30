// The publication page and the Publications list.
import type { PodServices, PublicationRef } from 'mera-news-pod/plugin-api';
import { alpha3Of, cursorOf, idOf, oneOf, textOf } from './args';
import { countryCodeOf, inSiteWords } from './explore';

const POD_COPY: Record<string, [string, string]> = {
  news_unavailable: ['The news server could not answer, so nothing was changed.', 'Try again in a minute.'],
  unknown_publication: ['Mera News does not know this publication well enough for that.', 'Find it by searching its name.'],
  write_failed: ["Couldn't save that.", 'Try again.'],
  not_found: ['That country is not preferred any more.', 'Reload the page.'],
  search_failed: ['Search is unavailable right now.', 'Try again.'],
};
const say = <T>(fn: () => Promise<T>) => inSiteWords(fn, POD_COPY);

const name = (v: unknown) => textOf(v, 1, 200, "A publication's name");
const refOf = (v: Record<string, unknown>): PublicationRef => ({
  publisherId: v.publisherId ? idOf(v.publisherId, 'publication') : null,
  name: name(v.name),
  country: countryCodeOf(v.country),
});

export function createPublications(services: PodServices) {
  const p = () => services.publications;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    async '/api/publication/'(q) {
      const id = q.get('id');
      const which = id ? { publisherId: idOf(id, 'publication') } : { name: name(q.get('name')), country: countryCodeOf(q.get('country')) };
      return say(() => p().page(which));
    },
    async '/api/publication/articles/'(q) {
      const args = { publisherId: idOf(q.get('id'), 'publication'), sort: oneOf(q.get('sort') || 'latest', ['latest', 'headlines'], 'order'), after: cursorOf(q.get('after')) };
      return say(() => p().articles(args));
    },
    async '/api/publication/history/'(q) {
      const ref = refOf({ publisherId: q.get('id'), name: q.get('name'), country: q.get('country') });
      return say(() => p().history(ref));
    },
    '/api/publications/': () => say(() => p().mine()),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/publications/find/'(body) {
      const text = textOf(body.text, 0, 80, "A publication's name");
      return say(() => p().find(text));
    },
    async '/api/publications/country/'(body) {
      const alpha3 = alpha3Of(body.alpha3);
      const after = cursorOf(body.after);
      return say(() => p().ofCountry(alpha3, after));
    },
    async '/api/publications/set/'(body) {
      const ref = refOf(body);
      const choice = oneOf(body.choice, ['none', 'hidden', 'preferred', 'subscribed'], 'choice');
      return say(() => p().set(ref, choice));
    },
    async '/api/publications/keep/'(body) {
      const undo = idOf(body.undo, 'change');
      return say(() => p().keep(undo));
    },
    async '/api/publications/not-yet/'(body) {
      const ref = refOf(body);
      return say(() => p().notYet(ref));
    },
    async '/api/publications/drop-country/'(body) {
      const alpha3 = alpha3Of(body.alpha3);
      return say(() => p().dropCountry(alpha3));
    },
  };
  return { reads, writes };
}
