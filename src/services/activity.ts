// Activity: the last 30 days, counted here from rows the pod already keeps (one per article opened at
// its source, plus what is saved and followed now). Nothing new is recorded and nothing leaves.
import type { ActivityFigures, PodServices } from '../plugin-api';
import type { AreaDeps } from './area';
import { viewContext, viewOfNews } from './article-view';
import { client } from './client';

interface Visited {
  articleId: string | null;
  articleUrl: string | null;
  publicationName: string;
  countryCode: string | null;
  titleEn: string | null;
  titleOriginal: string | null;
  imageUrl: string | null;
  languageCode: string | null;
  pubDate: number | null;
  visitedAt: number;
  visitCount: number;
}
interface Publication {
  publicationName: string;
  countryCode: string | null;
  visitCount: number;
  lastVisitedAt: number;
}
interface Stats {
  publishToRead: { medianHours: number | null };
  days: { dateKey: string; count: number; weekday: number }[];
  daysReadCount: number;
  openedAtSourceCount: number;
}

const visitsService = () =>
  client<{ getAllVisitedArticles(): Promise<Visited[]>; getTopVisitedPublications(): Promise<Publication[]> }>('database/services/publication-visit-service');
const stats = () =>
  client<{
    computeReadingStats(q: { visits: Visited[]; nowMs: number; keptNow: { savedArticles: number; followedStories: number } }): Stats;
    availableCards(s: Stats): ActivityFigures['cards'];
    roundedMedianHours(s: Stats['publishToRead']): number | null;
  }>('stats/reading-stats');
const activityStats = () =>
  client<{
    countryRows(v: Visited[]): { countryCode: string; publications: number; articles: number }[];
    languageRows(v: Visited[]): { languageCode: string; articles: number; share: number }[];
    freshnessBands(v: Visited[]): { counts: number[]; sampled: number; total: number };
    filterVisits(v: Visited[], f: { day?: string; language?: string }): Visited[];
  }>('stats/activity');
const published = () =>
  client<{
    mergeVisitedByName(rows: Publication[]): Publication[];
    calendarDaysAgo(ms: number, nowMs: number): number;
  }>('stats/visited-publications');

const alpha3 = (code: string | null) => client<{ normAlpha3(code: string | null): string | null }>('algorithms/geo-language-priority').normAlpha3(code);

export function createActivity(deps: AreaDeps): { activity: PodServices['activity']; clear?(): void; stop?(): void } {
  const activity: PodServices['activity'] = {
    async figures({ country } = {}) {
      const { getAllVisitedArticles, getTopVisitedPublications } = visitsService();
      const { loadSavedItems } = client<{ loadSavedItems(): Promise<unknown[]> }>('database/services/saved-article-suggestion-service');
      const database = client<{ default: { get(t: string): { query(): { fetch(): Promise<{ status: string }[]> } } } }>('database/index').default;
      const [visits, top, saved, stories] = await Promise.all([
        getAllVisitedArticles(),
        getTopVisitedPublications(),
        loadSavedItems(),
        database.get('tracked_stories').query().fetch(),
      ]);
      const now = Date.now();
      const kept = { savedArticles: saved.length, followedStories: stories.filter((s) => s.status === 'active').length };
      const s = stats().computeReadingStats({ visits, nowMs: now, keptNow: kept });
      const cards = stats().availableCards(s);
      const names = client<{ groupPrefRowsByPublication(rows: { publicationName: string; scopeKind: null }[]): { publisherId: string | null }[] }>(
        'database/services/publisher-source-names',
      );
      const fresh = activityStats().freshnessBands(visits);
      return {
        // Most opened leads the page, as in the app.
        cards: cards.includes('top') ? ['top', ...cards.filter((id) => id !== 'top')] : cards,
        publications: published()
          .mergeVisitedByName(country ? top.filter((p) => alpha3(p.countryCode) === country) : top)
          .map((p) => ({
            name: p.publicationName,
            country: alpha3(p.countryCode),
            publisherId: names.groupPrefRowsByPublication([{ publicationName: p.publicationName, scopeKind: null }])[0]?.publisherId ?? null,
            visits: p.visitCount,
            lastAt: new Date(p.lastVisitedAt).toISOString(),
            daysAgo: published().calendarDaysAgo(p.lastVisitedAt, now),
          })),
        countries: activityStats()
          .countryRows(visits)
          .map((r) => ({ alpha3: alpha3(r.countryCode) ?? r.countryCode, publications: r.publications, articles: r.articles })),
        languages: activityStats()
          .languageRows(visits)
          .map((r) => ({ code: r.languageCode, articles: r.articles, share: r.share })),
        // The client counts the week from Monday; a reply counts it from Sunday.
        days: s.days.map((d) => ({ day: d.dateKey, count: d.count, weekday: (d.weekday + 1) % 7 })),
        daysRead: s.daysReadCount,
        opened: s.openedAtSourceCount,
        fresh: { medianHours: stats().roundedMedianHours(s.publishToRead), bands: fresh.counts, sampled: fresh.sampled, total: fresh.total },
        now: { saved: kept.savedArticles, following: kept.followedStories },
      };
    },

    async opened({ day, language }) {
      const [visits, c] = await Promise.all([visitsService().getAllVisitedArticles(), viewContext(deps.hasAi())]);
      return {
        visits: activityStats()
          .filterVisits(visits, { day, language })
          .flatMap((v) =>
            v.articleId
              ? [
                  {
                    at: new Date(v.visitedAt).toISOString(),
                    article: viewOfNews(
                      {
                        _id: v.articleId,
                        title: v.titleOriginal,
                        title_en: v.titleEn,
                        article_url: v.articleUrl,
                        image_url: v.imageUrl,
                        original_language_code: v.languageCode,
                        pubDate: v.pubDate ? new Date(v.pubDate).toISOString() : null,
                        publicationSource: { publication_name: v.publicationName, country_code: v.countryCode },
                      },
                      c,
                    ),
                  },
                ]
              : [],
          ),
      };
    },
  };
  return { activity };
}
