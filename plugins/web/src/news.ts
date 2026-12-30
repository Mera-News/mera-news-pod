// The countries to choose from, the person's own places first.
import type { PodServices } from 'mera-news-pod/plugin-api';
import { NewsError } from './args';
import { alpha3Of, countryName, flagOf } from './countries';

export { NewsError } from './args';

type Services = Pick<PodServices, 'news' | 'display'>;

const COUNTRIES = 'query AllCountries { allCountries }';

export interface Country {
  code: string;
  name: string;
  flag?: string;
}

const KEY_NEXT = 'Paste a Mera News key (ask for one at https://mera.news/en/api-key) into the Mera News settings of your AI app, or into secrets.json if you run your own pod, then restart it. Or set News server address to a news server you run.';

async function ask<T>(services: Services, operationName: string, query: string, variables: object): Promise<T> {
  let reply: { data?: T; errors?: { extensions?: { code?: string } }[] };
  try {
    reply = (await services.news.graphql({ operationName, query, variables })) as typeof reply;
  } catch {
    reply = { errors: [{}] };
  }
  if (!reply.errors?.length && reply.data) return reply.data;
  const code = reply.errors?.[0]?.extensions?.code;
  // The server's own text never reaches the page.
  if (code === 'UNAUTHENTICATED') throw new NewsError('key_refused', 'Mera News refused the key, or no key is set.', KEY_NEXT);
  throw new NewsError('news_unavailable', 'The news server could not answer.', 'Try again in a minute.');
}

// A copy of the client's `ownCountry` (the plugin imports only types): there is no marked home, so the
// newest residence fact decides (its first country place, else the place row it made), else the
// country the person typed at onboarding (a city-less row they added).
const RESIDENCE_KEY = 'location: neighborhood/area, city, and country (preserve specifics)';
function ownCountryOf(facts: Record<string, unknown>[], places: Record<string, unknown>[]): string | null {
  const time = (f: Record<string, unknown>) => (typeof f.created_at === 'number' ? f.created_at : 0);
  const residence = facts
    .filter((f) => f.questionnaire_attribute === RESIDENCE_KEY || /^\s*lives in\b/i.test(typeof f.statement === 'string' ? f.statement : ''))
    .sort((a, b) => time(b) - time(a));
  const code = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{2}$/.test(v) && alpha3Of(v) ? v.toUpperCase() : null);
  for (const f of residence) {
    let listed: unknown;
    try {
      listed = typeof f.metadata_json === 'string' ? (JSON.parse(f.metadata_json) as { places?: unknown })?.places : undefined;
    } catch {
      listed = undefined;
    }
    for (const p of Array.isArray(listed) ? listed : []) {
      const country = typeof p === 'string' ? code(p === 'UK' ? 'GB' : p.split('|')[0]) : null;
      if (country) return country;
    }
    const row = places.find((l) => l.source_fact_id === f.id && code(l.country_code));
    if (row) return code(row.country_code);
  }
  // The first one added (snapshot rows come in id order); an older family, work, travel or interest row never counts.
  const added = (l: Record<string, unknown>) => (typeof l.created_at === 'number' ? l.created_at : Number.POSITIVE_INFINITY);
  const typed = [...places]
    .sort((a, b) => added(a) - added(b))
    .find((l) => l.provenance === 'user' && !l.city && (l.role == null || l.role === 'place' || l.role === 'home') && code(l.country_code));
  return typed ? code(typed.country_code) : null;
}

/** Tables a countries read already holds, so the next snapshot sends rows for places only. */
export function createCountries(services: Services) {
  let held: Record<string, string> = {};
  return async (): Promise<{ yours: Country[]; all: Country[] }> => {
    const [snapshot, all] = await Promise.all([
      services.display.snapshot({ hashes: held }),
      ask<{ allCountries: string[] }>(services, 'AllCountries', COUNTRIES, {}),
    ]);
    held = Object.fromEntries(Object.entries(snapshot.tables).flatMap(([name, t]) => (name === 'locations' || name === 'facts' ? [] : [[name, t.hash]])));
    const now = Date.now();
    // The person's places as the app orders them: their own country first, then as added; a place that has run out is left out.
    const added = (r: Record<string, unknown>) => (typeof r.created_at === 'number' ? r.created_at : Number.POSITIVE_INFINITY);
    const rows = snapshot.tables.locations?.rows ?? [];
    const own = ownCountryOf(snapshot.tables.facts?.rows ?? [], rows);
    const isOwn = (r: Record<string, unknown>) => Number((r.country_code as string).toUpperCase() === own);
    const places = rows
      .filter((r) => typeof r.country_code === 'string' && !(typeof r.valid_until === 'number' && r.valid_until < now))
      .sort((a, b) => isOwn(b) - isOwn(a) || added(a) - added(b));
    const yours = [...new Set(places.flatMap((r) => alpha3Of(r.country_code as string) ?? []))];
    const codes = [...new Set((Array.isArray(all.allCountries) ? all.allCountries : []).filter((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)))];
    const named = (code: string): Country => {
      const flag = flagOf(code);
      return { code, name: countryName(code), ...(flag ? { flag } : {}) };
    };
    return { yours: yours.map(named), all: codes.map(named).sort((a, b) => a.name.localeCompare(b.name, 'en')) };
  };
}
