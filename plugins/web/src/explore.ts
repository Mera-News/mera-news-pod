// Explore and Search. Towns, search words and what is typed in the add field go in request bodies, and
// no refusal repeats them.
import type { ExploreAdd, PlaceRef, PodServices } from 'mera-news-pod/plugin-api';
import { alpha2Of, bad, cursorOf, idOf, NewsError, oneOf, textOf } from './args';

const SIDES = ['places', 'publications'] as const;

/** The pod's errors are written for an assistant; these are the ones the page can meet, in its own words. */
const POD_COPY: Record<string, [string, string]> = {
  not_found: ['That tab is not there any more.', 'Reload the page.'],
  search_failed: ['Search is unavailable right now.', 'Try again.'],
  news_unavailable: ['The news server could not answer, so nothing was changed.', 'Try again in a minute.'],
  write_failed: ["Couldn't save that.", 'Try again.'],
};
export async function inSiteWords<T>(fn: () => Promise<T>, copies: Record<string, [string, string]> = POD_COPY): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    const copy = Object.hasOwn(copies, code) ? copies[code] : undefined;
    if (copy) throw new NewsError(code, copy[0], copy[1]);
    throw e;
  }
}

/** A publication's country as the news server writes it, or null: one the site's own list lacks still passes. */
export function countryCodeOf(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[A-Z]{2,6}$/.test(v)) throw bad('This country could not be found.');
  return v;
}

/** A tab's id: a place's holds bars, spaces and letters of any script. */
const tabId = (v: unknown) => textOf(v, 1, 300, "A tab's id");

function placeOf(v: unknown): PlaceRef {
  if (!v || typeof v !== 'object') throw bad('This place could not be found.');
  const p = v as Record<string, unknown>;
  return {
    countryCode: alpha2Of(p.countryCode),
    region: p.region === null || p.region === undefined ? null : textOf(p.region, 1, 120, "A region's name"),
    city: textOf(p.city, 0, 120, "A town's name"),
    normalized: textOf(p.normalized, 0, 120, "A town's name"),
  };
}

function addOf(body: Record<string, unknown>): ExploreAdd {
  const kind = oneOf(body.kind, ['country', 'place', 'publication'], 'kind of tab');
  if (kind === 'country') return { kind, alpha2: alpha2Of(body.alpha2) };
  if (kind === 'place') return { kind, place: placeOf(body.place) };
  const country = countryCodeOf(body.country);
  return { kind, publisherId: idOf(body.publisherId, 'publication'), name: textOf(body.name, 1, 200, "A publication's name"), country, ...(body.star === true ? { star: true as const } : {}) };
}

export function createExplore(services: PodServices) {
  const e = () => services.explore;
  const reads: Record<string, (q: URLSearchParams) => Promise<unknown>> = {
    '/api/explore/': () => e().tabs(),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/explore/add/'(body) {
      const what = addOf(body);
      return inSiteWords(() => e().add(what, body.setup === true ? { setup: true } : {}));
    },
    async '/api/explore/remove/'(body) {
      const side = oneOf(body.side, SIDES, 'side');
      const id = tabId(body.id);
      return inSiteWords(() => e().remove(side, id));
    },
    async '/api/explore/order/'(body) {
      const side = oneOf(body.side, SIDES, 'side');
      if (!Array.isArray(body.ids) || body.ids.length > 500) throw bad('This order could not be read.');
      const ids = body.ids.map(tabId);
      return inSiteWords(() => e().order(side, ids));
    },
    async '/api/explore/list/'(body) {
      const q = { id: tabId(body.id), sort: oneOf(body.sort, ['headlines', 'latest'], 'order'), after: cursorOf(body.after) };
      return inSiteWords(() => e().list(q));
    },
    async '/api/explore/find-place/'(body) {
      const text = textOf(body.text, 0, 80, 'A place');
      return inSiteWords(() => e().findPlaces(text));
    },
    async '/api/explore/find-publication/'(body) {
      const text = textOf(body.text, 0, 80, "A publication's name");
      return inSiteWords(() => e().findPublications(text));
    },
    async '/api/search/'(body) {
      const text = textOf(body.text, 1, 200, 'A search');
      const after = cursorOf(body.after);
      return inSiteWords(() => e().search(text, after));
    },
  };
  return { reads, writes };
}
