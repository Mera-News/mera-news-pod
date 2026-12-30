// Every publication the person has tagged (Preferred, Not preferred, Subscribed), one entry each, and
// the preferred countries: the Mera News app's grouping of its two tables.
import { client } from '../client';

export interface PrefRow {
  publicationName: string;
  weight: number;
  status?: string;
  scopeKind?: string | null;
  scopeValue?: string | null;
}
export interface SubscriptionRow {
  id: string;
  publisherId: string;
  publisherName: string;
  countryCode: string | null;
  subscriptionUri: string | null;
  sourceNamesJson: string | null;
  status?: string;
}
export interface TaggedPublication {
  displayName: string;
  publisherId: string | null;
  /** Alpha-3, from a subscription; preference rows carry no country. */
  countryCode: string | null;
  /** Null when only Subscribed. */
  kind: 'boost' | 'mute' | null;
  subscribed: boolean;
  /** Every name its preference is written under. */
  names: string[];
}

export const prefRows = () => client<{ getActive(): Promise<PrefRow[]> }>('database/services/publication-preference-service').getActive();
const subscriptionModule = () =>
  client<{ getActive(): Promise<SubscriptionRow[]>; parseSourceNames(json: string | null): string[]; normalizeSubscriptionName(name: string): string }>('database/services/user-publication-subscription-service');
export const subscriptionRows = () => subscriptionModule().getActive();
export const level = () =>
  client<{
    normalizePrefName(name: string): string;
    publisherPrefNames(...inputs: (string | readonly string[] | null | undefined)[]): string[];
    resolvePrefLevel(rows: readonly PrefRow[], names: readonly string[]): 'none' | 'muted' | 'prioritised';
    isStarInherited(rows: readonly PrefRow[], names: readonly string[], countryAlpha3: string | null): boolean;
  }>('algorithms/publication-pref-level');

export function buildTaggedSources(prefs: readonly PrefRow[], subscriptions: readonly SubscriptionRow[]) {
  const { groupPrefRowsByPublication } = client<{
    groupPrefRowsByPublication(rows: readonly PrefRow[]): { publisherId: string | null; names: string[]; rows: PrefRow[] }[];
  }>('database/services/publisher-source-names');
  const { weightToPrefKind } = client<{ weightToPrefKind(weight: number): 'boost' | 'mute' | 'deprioritize' | null }>('database/services/publication-preference-service');
  const { parseSourceNames, normalizeSubscriptionName } = subscriptionModule();
  const { resolvePrefLevel, publisherPrefNames } = level();
  const countries: PrefRow[] = [];
  const publications: TaggedPublication[] = [];
  const unmatched = new Set(subscriptions);
  for (const group of groupPrefRowsByPublication(prefs)) {
    // The row that stands for the group: its strongest setting, and a mute wins over a preference.
    const muted = group.names.length > 0 && resolvePrefLevel(group.rows, group.names) === 'muted';
    const pref = group.rows.reduce((a, b) => ((muted ? b.weight < a.weight : b.weight > a.weight) ? b : a));
    const kind = weightToPrefKind(pref.weight);
    if (pref.scopeKind != null) {
      if (kind === 'boost') countries.push(pref);
      continue;
    }
    const names = new Set(group.names.map(normalizeSubscriptionName));
    const sub = subscriptions.find(
      (s) => (group.publisherId != null && s.publisherId === group.publisherId) || parseSourceNames(s.sourceNamesJson).some((n) => names.has(normalizeSubscriptionName(n))),
    );
    if (sub) unmatched.delete(sub);
    // A stored Fewer (the retired level) keeps its ranking effect but is not listed.
    if (!sub && kind === 'deprioritize') continue;
    publications.push({
      displayName: sub?.publisherName ?? pref.publicationName,
      publisherId: sub?.publisherId ?? group.publisherId,
      countryCode: sub?.countryCode ?? null,
      kind: kind === 'deprioritize' ? null : kind,
      subscribed: !!sub,
      names: sub ? publisherPrefNames(group.names, parseSourceNames(sub.sourceNamesJson)) : group.names,
    });
  }
  for (const sub of unmatched) {
    publications.push({ displayName: sub.publisherName, publisherId: sub.publisherId, countryCode: sub.countryCode, kind: null, subscribed: true, names: parseSourceNames(sub.sourceNamesJson) });
  }
  publications.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { publications, countries };
}

export const readTagged = async () => buildTaggedSources(...(await Promise.all([prefRows(), subscriptionRows()])));

/** Publisher ids and normalised names of these entries, to ask "is this publication one of them". */
export function idsAndNames(tagged: readonly TaggedPublication[]): Set<string> {
  const { normalizePrefName } = level();
  return new Set(tagged.flatMap((p) => [...(p.publisherId ? [p.publisherId] : []), ...p.names.map(normalizePrefName), normalizePrefName(p.displayName)]));
}
