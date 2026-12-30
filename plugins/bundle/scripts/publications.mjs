// publications.json: the news server's feed list as the website shows it before anything is
// downloaded, so a reader chooses (and sees the cost) first. archive.mjs puts it beside
// news-server.json; its id is the news server's, so a row never names what the server's list lacks.

export const FEED_LIST = 'apps/mera-scripts/seed-data/active-feeds-auto-generated.json';

export const FEED_LIST_NOTICE = `The list of publications (publications.json) is made from the news server's feed list (${FEED_LIST}), which started from https://github.com/yavuz/news-feed-list-of-countries, whose package.json declares the MIT licence. That upstream part stays under the MIT licence.`;

const NEWS = new Set(['newspaper', 'tv', 'radio', 'wire_agency']);
const OFFICES = new Set(['government', 'regulator']);

// As the news server's feeds/catalog.ts reads the list. The server loads a chosen row by its address,
// so it must be a web address.
const usable = (f) => f.is_valid !== false && f.gated !== true && f.bot_protection !== true && /^https?:\/\//.test(f.uri);

const SPELLINGS = { bengali: 'bn', cz: 'cs', jp: 'ja', np: 'ne', tm: 'tk', ua: 'uk', ср: 'sr' };
const UNNAMED = new Set(['nag', 'skr']);
const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** One code per language, as the news server stores it; '' when the list names none. */
function languageCode(raw) {
  const first = (raw ?? '').trim().toLowerCase().split(/[-_]/)[0];
  try {
    const code = new Intl.Locale(SPELLINGS[first] ?? first).language;
    if (code === 'nb' || code === 'nn') return 'no';
    return names.of(code) || UNNAMED.has(code) ? code : '';
  } catch {
    return '';
  }
}

function webAddress(raw) {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    return { host, whole: host + u.pathname.replace(/\/+$/, '') };
  } catch {
    return null;
  }
}

/**
 * Rows of [name, alpha3, language, address, website, section?], best known first inside each country,
 * so "20 from a country" is its first 20 rows: general newspapers, TV, radio and news agencies; then the
 * rest; then every row whose name or website came before; government offices and regulators last.
 */
export function publications(list) {
  const taken = new Set();
  const rows = [];
  for (const [country, pubs] of Object.entries(list)) {
    const found = [];
    for (const pub of pubs) {
      const feed = pub.publication_rss_feed_uris.find(usable);
      if (!feed || taken.has(feed.uri)) continue;
      taken.add(feed.uri);
      found.push({ pub, feed, name: pub.publication_name.trim(), site: webAddress(pub.publication_website_uri) });
    }
    const office = (f) => OFFICES.has(f.pub.publication_type);
    const general = (f) => NEWS.has(f.pub.publication_type) && !!f.pub.categories?.includes('general_news');
    const seenNames = new Set();
    const seenSites = new Set();
    const first = [];
    const doubles = new Set();
    for (const f of [...found.filter(general), ...found.filter((f) => !general(f) && !office(f))]) {
      const name = f.name.toLowerCase();
      if (seenNames.has(name) || seenSites.has(f.site?.whole)) doubles.add(f);
      else first.push(f);
      seenNames.add(name);
      if (f.site) seenSites.add(f.site.whole);
    }
    const count = new Map();
    for (const f of found) count.set(f.name.toLowerCase(), (count.get(f.name.toLowerCase()) ?? 0) + 1);
    for (const f of [...first, ...found.filter((f) => doubles.has(f)), ...found.filter(office)]) {
      const row = [f.name, country, languageCode(f.feed.language_code), f.feed.uri, (f.site ?? webAddress(f.feed.uri))?.host ?? ''];
      // Two rows of one name are told apart by their section.
      if (count.get(f.name.toLowerCase()) > 1 && f.feed.category) row.push(f.feed.category);
      rows.push(row);
    }
  }
  return rows;
}
