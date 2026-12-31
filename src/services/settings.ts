// The settings the website reads and writes, and the person's data: the app's own rows in the app's own
// formats, the two notifiers in pod.json, what is stored on this computer, its export and its clears.
// No reply holds a notifier address or a key: both are secrets.
import fs from 'node:fs';
import path from 'node:path';
import type { NotifyView, PodServices, Prefs, TableRow } from '../plugin-api';
import { readJson, writeJson } from './ai-service';
import type { AreaDeps } from './area';
import { client } from './client';
import { PodError } from './ledger';
import { readPref, writePref } from './prefs';
import { serial } from './serial';

const PAGE = 50;
const TARGETS = ['ntfy', 'webhook'] as const;
/** The app's startup tab rows. Explore is `world` there; `for_you` and `around` are older names. */
const TAB_OF: Record<string, Prefs['startupTab']> = { feed: 'feed', for_you: 'feed', stories: 'stories', world: 'explore', around: 'explore', library: 'library' };
const RELATED = ['best', 'newest', 'oldest'] as const;

const bad = (message: string) => new PodError('bad_input', `${message} Nothing was saved.`, 'check it and try again');

const feedAlgo = async () => client<{ parseFeedAlgo(raw: string | null): { autoInsert: boolean } }>('feed-ordering/feed-algo').parseFeedAlgo(await readPref('feed_algo'));

/** `fills`: an AI service or AI app fills the Feed, so an opening tab nobody chose is the Feed. */
async function prefs(fills: boolean): Promise<Prefs> {
  const [tab, algo, minimap, related] = await Promise.all([readPref('startup_tab'), feedAlgo(), readPref('feed_minimap'), readPref('related_articles_sort')]);
  return {
    startupTab: TAB_OF[tab ?? ''] ?? (fills ? 'feed' : 'explore'),
    autoInsert: algo.autoInsert,
    minimap: minimap === 'true',
    relatedSort: related === 'newest' || related === 'oldest' ? related : 'best',
  };
}

interface Notifier {
  enabled?: boolean;
  url?: string;
}

const hostOf = (url: unknown): string | null => {
  try {
    return new URL(String(url)).host || null;
  } catch {
    return null;
  }
};

function address(value: unknown): string {
  const no = () => bad('A notification address is a web address that starts with https://, with no name or password in it.');
  if (typeof value !== 'string' || value.length > 500) throw no();
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw no();
  }
  // A request to an address with a name or password in it is refused by fetch itself.
  if (url.protocol !== 'https:' || url.username || url.password) throw no();
  return url.href;
}

type Model = { _raw: Record<string, TableRow[string]> & { id: string }; prepareDestroyPermanently(): unknown };
type Db = {
  get(table: string): { query(...clauses: unknown[]): { fetch(): Promise<Model[]>; fetchCount(): Promise<number> } };
  write(fn: () => Promise<void>): Promise<void>;
  batch(ops: unknown[]): Promise<void>;
};
const database = () => client<{ default: Db }>('database/index').default;

/** The tables a paired phone is sent: nothing else is ever shown here, so no secret can be. */
const tableNames = () => client<{ SYNC_TABLES: readonly { name: string }[] }>('sync/tables').SYNC_TABLES.map((t) => t.name);

const rowOf = (model: Model): TableRow => {
  const { _status: _s, _changed: _c, ...row } = model._raw;
  return row;
};

/** The settings table holds private rows too: only the keys a phone is sent are read. */
async function settingRows(): Promise<TableRow[]> {
  const { isSyncSettingKey } = client<{ isSyncSettingKey(key: string): boolean }>('sync/tables');
  const rows = await database().get('settings').query().fetch();
  return rows.map(rowOf).filter((r) => isSyncSettingKey(String(r.key))).map((r) => ({ id: r.id, key: r.key, value: r.value })).sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
}

const sizeOf = (file: string) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};

/** `forgetPicks` drops the verdicts that stood on rows a cleared Feed no longer has. */
type SettingsDeps = AreaDeps & { forgetPicks(): Promise<void> };

/** The same three clears as the app's Your data screen, in its order. */
const CLEARS = {
  async profile(deps: SettingsDeps) {
    await client<{ deleteAllFacts(): Promise<unknown> }>('database/services/fact-service').deleteAllFacts();
    const db = database();
    await db.write(async () => {
      const ops: unknown[] = [];
      for (const table of ['article_suggestions', 'article_suggestion_facts', 'inference_jobs']) ops.push(...(await db.get(table).query().fetch()).map((r) => r.prepareDestroyPermanently()));
      await db.batch(ops);
    });
    // The reasons an AI app wrote say things about the person too.
    await deps.clearVerdicts();
    await CLEARS.feed(deps);
  },
  async history() {
    await client<{ clearAllVisits(): Promise<unknown> }>('database/services/publication-visit-service').clearAllVisits();
    await client<{ clearAllImpressions(): Promise<unknown> }>('database/services/story-impression-service').clearAllImpressions();
  },
  // The client's own function: the order inside it keeps later reads from stopping.
  async feed(deps: SettingsDeps) {
    await client<{ clearFeedCacheAndResync(): Promise<void> }>('services/clear-feed-cache').clearFeedCacheAndResync();
    await deps.forgetPicks();
  },
};

export function createSettings(deps: SettingsDeps): { settings: PodServices['settings']; clear?(): void; stop?(): void } {
  let clearing = false;

  const notifyFile = () => {
    try {
      return readJson(deps.paths.configFile);
    } catch {
      throw new PodError('config_unreadable', 'pod.json could not be read.', 'Fix or remove the file, then try again.');
    }
  };
  const notifiers = (config: Record<string, unknown>) => (config.notify && typeof config.notify === 'object' ? (config.notify as Record<string, Notifier | undefined>) : {});

  const settings: PodServices['settings'] = {
    prefs: (o) => prefs(deps.hasAi() || !!o?.agent),

    async setPrefs(change, o) {
      const { startupTab, autoInsert, minimap, relatedSort } = change;
      if (startupTab !== undefined && !['feed', 'stories', 'explore', 'library'].includes(startupTab)) throw bad('That is not a tab Mera News can open on.');
      if ([autoInsert, minimap].some((v) => v !== undefined && typeof v !== 'boolean')) throw bad('A switch is on or off.');
      if (relatedSort !== undefined && !RELATED.includes(relatedSort)) throw bad('That is not an order for related articles.');
      if (startupTab !== undefined) await writePref('startup_tab', startupTab === 'explore' ? 'world' : startupTab);
      if (autoInsert !== undefined) await serial('feed_algo', async () => writePref('feed_algo', JSON.stringify({ ...(await feedAlgo()), autoInsert })));
      if (minimap !== undefined) await writePref('feed_minimap', minimap ? 'true' : 'false');
      if (relatedSort !== undefined) await writePref('related_articles_sort', relatedSort === 'best' ? 'relevance' : relatedSort);
      return prefs(deps.hasAi() || !!o?.agent);
    },

    async notify() {
      const saved = notifiers(notifyFile());
      const view = (entry: Notifier | undefined) => {
        const host = hostOf(entry?.url);
        return { on: !!entry?.enabled && !!host, saved: !!host, host };
      };
      return { ntfy: view(saved.ntfy), webhook: view(saved.webhook) } satisfies NotifyView;
    },

    async setNotify(change) {
      // Read, changed and renamed in one synchronous step, so it cannot undo an AI or news source change.
      const config = notifyFile();
      const next = { ...notifiers(config) };
      for (const name of TARGETS) {
        const wanted = change[name];
        if (wanted === undefined) continue;
        if (typeof wanted?.on !== 'boolean') throw bad('Say whether notifications are on or off.');
        const url = wanted.url === undefined ? next[name]?.url : address(wanted.url);
        if (wanted.on && !url) throw bad('Give an address to send notifications to.');
        next[name] = { ...next[name], enabled: wanted.on, ...(url ? { url } : {}) };
      }
      writeJson(deps.paths.configFile, { ...config, notify: next });
      return { set: true as const };
    },

    async data() {
      const rows = [];
      for (const key of tableNames()) rows.push({ key, count: key === 'settings' ? (await settingRows()).length : await database().get(key).query().fetchCount() });
      let freeBytes: number | null = null;
      try {
        const disk = fs.statfsSync(path.dirname(deps.paths.dbFile));
        freeBytes = Number(disk.bavail) * Number(disk.bsize);
      } catch {
        // an unreadable disk is reported as unknown
      }
      return { bytes: sizeOf(deps.paths.dbFile) + sizeOf(`${deps.paths.dbFile}-wal`), freeBytes, rows };
    },

    async table(key, after) {
      if (!tableNames().includes(key)) throw new PodError('bad_input', 'That table is not one Mera News shows.', 'pass a key that settings.data names');
      let rows: TableRow[];
      if (key === 'settings') rows = (await settingRows()).filter((r) => after === null || String(r.id) > after);
      else {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { Q } = require('@nozbe/watermelondb') as { Q: { asc: unknown; sortBy(c: string, o: unknown): unknown; take(n: number): unknown; where(c: string, v: unknown): unknown; gt(v: string): unknown } };
        const clauses = [Q.sortBy('id', Q.asc), Q.take(PAGE + 1), ...(after === null ? [] : [Q.where('id', Q.gt(after))])];
        rows = (await database().get(key).query(...clauses).fetch()).map(rowOf);
      }
      const items = rows.slice(0, PAGE);
      return { items, cursor: rows.length > PAGE ? String(items[PAGE - 1].id) : null };
    },

    async exportHistory(windowNote) {
      const visits = await client<{ getAllVisitedArticles(): Promise<unknown[]> }>('database/services/publication-visit-service').getAllVisitedArticles();
      const { buildReadingHistoryExport } = client<{ buildReadingHistoryExport(v: unknown[], o: { windowNote: string }): { exportedAt: string } }>('reading-history-export');
      const out = buildReadingHistoryExport(visits, { windowNote });
      return { name: `mera-news-reading-history-${out.exportedAt.slice(0, 10)}.json`, text: JSON.stringify(out, null, 2) };
    },

    async clear(what) {
      if (!Object.hasOwn(CLEARS, what)) throw bad('That is not something Mera News can clear.');
      if (clearing) throw new PodError('busy', 'Something is already being cleared.', 'try again in a moment');
      clearing = true;
      try {
        await CLEARS[what](deps);
      } finally {
        clearing = false;
        // Every open Feed and Undo stood on the data that went.
        deps.dropAll();
      }
      return { ok: true as const };
    },
  };
  return { settings };
}
