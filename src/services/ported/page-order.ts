// Explore's tab order, from the Mera News app: one stored array of page ids holds both sides.

/** A stored row as a list of ids, or null when absent or malformed. */
export function parsePageOrder(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    return null;
  }
}

/** `order` with a new Explore tab in it: the one rule for every way a tab is added. World is first, a
 *  country goes before its own first region or town, else after the last country; a region (`place:NL|utrecht|`)
 *  before its own first town, else after its country's other places; a town after its region and that region's
 *  towns, else after its country's places (with no such tab, after the last country); a publication after the last publication or at the end. No tab already there moves. */
export function placeTab(order: readonly string[], id: string): string[] {
  if (order.includes(id)) return [...order];
  const last = (prefix: string) => order.map((other) => other.startsWith(prefix)).lastIndexOf(true);
  /** The place after the tab at `i` and the regions and towns right behind it. */
  const after = (i: number, places: string) => {
    let at = i + 1;
    while (order[at]?.startsWith(places)) at += 1;
    return at;
  };
  const country = last('country:');
  let at: number;
  if (id === 'world') at = 0;
  else if (id.startsWith('country:')) {
    const town = order.findIndex((other) => other.startsWith(`place:${id.slice('country:'.length)}|`));
    if (town >= 0) at = town;
    else at = country < 0 ? order.indexOf('world') + 1 : after(country, `place:${order[country].slice('country:'.length)}|`);
  } else if (id.startsWith('place:')) {
    const code = id.slice('place:'.length, id.indexOf('|'));
    const area = id.slice(0, id.lastIndexOf('|') + 1);
    const own = order.indexOf(`country:${code}`);
    const region = order.indexOf(area);
    const town = id === area ? order.findIndex((other) => other.startsWith(area)) : -1;
    if (town >= 0) at = town;
    else if (region >= 0) at = after(region, area);
    else at = own < 0 ? after(country < 0 ? order.indexOf('world') : country, 'place:') : after(own, `place:${code}|`);
  } else at = (last('pub:') + 1) || order.length;
  return [...order.slice(0, at), id, ...order.slice(at)];
}

/** Explore's two sides, each with its own row of tabs. The one stored order holds both. */
export type ExploreSide = 'places' | 'publications';

export function sideOfPage(id: string): ExploreSide {
  return id.startsWith('pub:') ? 'publications' : 'places';
}

/** The order to store once one side's tabs are `ids`: the other side's keep theirs. */
export function withSideOrder(stored: readonly string[] | null, side: ExploreSide, ids: readonly string[]): string[] {
  const other = (stored ?? []).filter((id) => sideOfPage(id) !== side);
  return side === 'places' ? [...ids, ...other] : [...other, ...ids];
}

/** Stored order over the defaults: unknown ids dropped, duplicates dropped,
 *  missing ids placed by `placeTab`, in default order. */
export function applyPageOrder<T extends string>(
  stored: readonly string[] | null | undefined,
  defaults: readonly T[],
): T[] {
  const known = new Set<string>(defaults);
  const kept = [...new Set(stored ?? [])].filter((id) => known.has(id));
  return defaults.reduce<string[]>(placeTab, kept) as T[];
}
