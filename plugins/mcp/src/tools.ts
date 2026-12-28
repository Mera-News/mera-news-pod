import { McpServer, type CallToolResult, type ToolAnnotations } from '@modelcontextprotocol/server';
import path from 'node:path';
import type { JudgeResult, PickView, PluginContext, PodStatus, ProfileSetup, ProfileStory, ProfileView, StoriesSummary } from 'mera-news-pod/plugin-api';
import { z } from 'zod';
import { DIGEST_FILE, HINT_FILE, hintOf, isDue, lastMoment, MISSED_AFTER_MS, readJson, serially, TIME, writeJson, type DigestSchedule } from './digest';
import { siteLink } from './link';
import { decode, LIMIT_MAX, more, start } from './paging';
import { advertise, CURSOR_MAX, newsSchemas, PER_REPLY, registerNewsTools, saysCode, withNext } from './news-tools';
import { fail, fit, ok, within } from './reply';
import { descriptions, instructions, newsOnlyLine, prompts, showNext, showOf, titles } from './text';

const statement = z.string().min(1).max(300);
const statements = z.array(z.union([statement, z.object({ statement, topics: z.array(z.string().trim().min(1).max(80)).min(1).max(12).optional() })])).min(1).max(10);
const ids = z.array(z.string().min(1)).min(1).max(20);

const schemas = {
  ...newsSchemas,
  get_profile: z.object({ offset: z.number().int().min(0).optional(), waitSeconds: z.number().min(0).max(45).optional() }),
  add_facts: z.object({ statements }),
  remove_facts: z.object({ ids }),
  edit_topics: z.object({
    remove: z.array(z.string().min(1)).optional(),
    weight: z.array(z.object({ topicId: z.string().min(1), weight: z.number().min(-1).max(1) })).optional(),
    reviewed: ids.optional(),
  }),
  get_suggestions: z.object({
    since: z.string().min(1).max(CURSOR_MAX).optional(),
    limit: z.number().int().min(1).max(LIMIT_MAX).default(10),
  }),
  news_for_profile: z.object({ after: z.string().min(1).max(CURSOR_MAX).optional(), limit: z.number().int().min(1).max(LIMIT_MAX).default(20) }),
  rate_stories: z.object({
    stories: z
      .array(
        z.object({
          id: z.string().min(1).max(100),
          verdict: z.enum(['picked', 'left_out']),
          level: z.enum(['emergency', 'high', 'medium', 'low']).optional(),
          reason: z.string().trim().min(1).max(300),
        }),
      )
      .min(1)
      .max(500),
  }),
  get_status: z.object({}),
  set_reading: z.object({
    paused: z.boolean().optional(),
    everyMinutes: z.number().int().min(5).max(1440).optional(),
    digestTimes: z.array(z.string().regex(TIME)).max(48).optional(),
    digestEveryMinutes: z.number().int().min(1).max(10080).nullable().optional(),
  }),
  digest_done: z.object({}),
  open_news_site: z.object({}),
};

/** The version 2 context: add_facts needs `profile.addTopics`. */
export type McpContext = Extract<PluginContext, { podApi: 2 }>;

const readOnly: ToolAnnotations = { readOnlyHint: true };
const writes: ToolAnnotations = { readOnlyHint: false, destructiveHint: false };
const destructive: ToolAnnotations = { readOnlyHint: false, destructiveHint: true };

// Only the named fields leave: a service that ever hands back article text is not passed through.
// Text from a feed is capped, so one pick always fits a reply on its own.
const pickOut = (p: PickView) => {
  const title = p.title.slice(0, 500);
  const publication = p.publication.slice(0, 200);
  return { id: p.id, title, publication, url: p.url, publishedAt: p.publishedAt, level: p.level, lang: p.lang, reason: p.reason.slice(0, 1000), facts: p.facts.slice(0, 10), show: showOf(title, p.url, publication) };
};

/** What an older pod takes: 50 stories a news_for_profile page, 50 verdicts a rate_stories call. */
const OLD_POD_MAX = 50;
// The older pod's own refusals of those caps, word for word: any other bad_input is the caller's to fix.
const OLD_POD_PAGE = 'limit must be a whole number from 0 to 50.';
const OLD_POD_VERDICTS = 'Pass 1 to 50 verdicts.';
const oldPodSays = (e: unknown, message: string) => saysCode(e) && e.code === 'bad_input' && e.message === message;
/** Refusals listed per code in a rate_stories reply, and codes listed, so 500 refusals still fit. */
const REFUSED_IDS = 10;
const REFUSED_CODES = 5;

/** One news query. The store's own error text never reaches the reply. */
const KEY_FIX =
  "ask the person to paste a Mera News key (they ask for one at https://mera.news/en/api-key) into the Mera News extension or plugin settings in their AI app, or to set News server address there to a news server they run (for a pod they run themselves: dataApiKey in secrets.json in the pod's folder), then start a new conversation; never ask them to paste the key in the chat";

const SITE_FIX =
  'tell the person they can turn on "Also run the Mera News website on this computer" in the Mera News extension or plugin settings of their AI app, then restart the app; a person who runs their own pod adds the web plugin to pod.json and restarts it';

// shortcut: each setup list is cut to 10 statements (one add_facts call) so a reply always fits; upgrade if people review more at once.
const setupOut = (s: ProfileSetup): ProfileSetup => ({ ...s, findingTopics: s.findingTopics.slice(0, 10), toReview: s.toReview.slice(0, 10), noTopics: s.noTopics.slice(0, 10) });
// Only setup.findingTopics: a pending fact in a pod with no AI service never gets topics on its own.
const stillFinding = (p: ProfileView) => p.setup.findingTopics.length > 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A page of news_for_profile: the run's summary numbers, the stories still to judge grouped by fact,
 * and the stories judged before with their verdicts. Only the named fields leave. The summary's
 * topic and fact lists are the same on every page, so only the first page carries them.
 */
function profileNews(page: { summary: StoriesSummary; stories: ProfileStory[]; shownBefore: number }, first: boolean, paging?: ReturnType<typeof more>) {
  const head = (s: ProfileStory) => ({ id: s.id, title: s.title, ...(s.titleEn ? { title_en: s.titleEn } : {}), link: s.link, publisher: s.publisher, reports: s.reports, show: showOf(s.title, s.link, s.publisher, { reports: s.reports, titleEn: s.titleEn }) });
  const toJudge = new Map<string, { factId: string; fact: string; stories: object[] }>();
  const picked: object[] = [];
  const leftOut: object[] = [];
  for (const s of page.stories) {
    const facts = s.facts.map((f) => f.statement);
    if (!s.verdict) {
      const f = s.facts[0] ?? { id: '', statement: '' };
      if (!toJudge.has(f.id)) toJudge.set(f.id, { factId: f.id, fact: f.statement, stories: [] });
      toJudge.get(f.id)!.stories.push({ ...head(s), publishedAt: s.publishedAt, language: s.language, ...(facts.length > 1 ? { alsoFacts: facts.slice(1) } : {}) });
    } else if (s.verdict.verdict === 'picked') picked.push({ ...head(s), level: s.verdict.level, reason: s.verdict.reason, facts });
    else leftOut.push({ ...head(s), reason: s.verdict.reason, facts });
  }
  const { topics, facts, ...light } = page.summary;
  const summary = first ? page.summary : light;
  const next = paging
    ? `Read every page before you pick or answer. ${showNext} ${paging.next}`
    : page.summary.unjudged > 0
      ? `This is the last page. Judge every story in toJudge, on every page, with rate_stories: picked, with a level and one sentence on why it matters to the person, or left_out, with one short reason. Then show the summary numbers, the picks by level with emergency first, and everything left out, each by its show line with its reason. ${showNext}`
      : `This is the last page, and every story is judged. Show the summary numbers, the picks by level with emergency first, and everything left out, each by its show line with its reason. ${showNext}`;
  return {
    summary,
    toJudge: [...toJudge.values()],
    picked,
    leftOut,
    ...(paging ? { nextCursor: paging.nextCursor, remaining: paging.remaining } : {}),
    ...(page.shownBefore ? { shownBefore: page.shownBefore } : {}),
    next,
  };
}

/** Room left in a reply for its state, hint, cursor and the like. */
const ENVELOPE_TOKENS = 400;

/** The pod's own suggestions cursor (epoch and sequence). */
const POD_CURSOR = /^[0-9a-f]+\.\d+$/;

/**
 * `old` holds the tools whose paged query this news server refused as unknown: kept by the plugin for
 * the life of the process, since a server is built per request.
 */
export function buildServer(ctx: McpContext, old: Set<string> = new Set()): McpServer {
  const { services, estimateTokens: estimate } = ctx;
  const digestFile = path.join(ctx.dataDir, DIGEST_FILE);
  const digestView = (d = readJson<DigestSchedule>(digestFile)) => {
    const times = Array.isArray(d?.times) ? d.times : [];
    const schedule = { times, everyMinutes: d?.everyMinutes };
    const lastAt = d?.lastAt ? new Date(d.lastAt) : undefined;
    const now = new Date();
    const moment = lastMoment(schedule, lastAt, now);
    // A chosen time over an hour ago with no digest shown: most likely no scheduled task runs it.
    const missed = !!moment && now.getTime() - moment.getTime() > MISSED_AFTER_MS;
    return { times, everyMinutes: d?.everyMinutes ?? null, due: isDue(schedule, lastAt, now), ...(missed ? { missed: true } : {}) };
  };
  const changeDigest = (change: (d: DigestSchedule) => DigestSchedule) =>
    serially(digestFile, () => {
      const d = change(readJson<DigestSchedule>(digestFile) ?? { times: [] });
      writeJson(digestFile, d);
      return digestView(d);
    });
  // The session hint reads the fact count from this file, so it never has to start the pod.
  const noteFacts = (s: PodStatus) => {
    try {
      writeJson(path.join(ctx.dataDir, HINT_FILE), hintOf(s));
    } catch {
      ctx.log.warn('The session hint file could not be written.');
    }
  };
  const statusAndHint = () =>
    services.reading.status().then(
      (s) => (noteFacts(s), s),
      () => undefined,
    );
  const server = new McpServer({ name: 'mera-news-pod-mcp', version: '0.1.0' }, { instructions });

  function tool<K extends keyof typeof schemas>(
    name: K,
    annotations: ToolAnnotations,
    run: (input: z.output<(typeof schemas)[K]>) => Promise<CallToolResult>,
  ) {
    server.registerTool(name, { title: titles[name], description: descriptions[name], inputSchema: advertise(schemas[name]), annotations }, async (raw: unknown) => {
      const parsed = schemas[name].safeParse(raw);
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path.join('.') || 'input';
        return fail('bad_input', `The field "${field}" is not valid for ${name}.`, `correct "${field}" and call ${name} again`);
      }
      try {
        return await run(parsed.data as z.output<(typeof schemas)[K]>);
      } catch (e) {
        if (saysCode(e)) return fail(e.code, e.message, e.next);
        ctx.log.error(`${name} failed`);
        const message = e instanceof Error ? e.message : 'The pod could not do that.';
        return fail('failed', message, 'try again, and if it keeps failing ask the person to run node build/cli.js check in the mera-news-pod folder');
      }
    });
  }

  tool('get_profile', readOnly, async ({ offset, waitSeconds }) => {
    const read = () => services.profile.get(offset === undefined ? undefined : { offset });
    let profile = await read();
    // Lets the assistant show "Generating topics for:" and wait within one turn, under the bridge's minute.
    for (const end = Date.now() + (waitSeconds ?? 0) * 1000; stillFinding(profile) && Date.now() < end; profile = await read()) {
      await sleep(Math.min(1000, end - Date.now()));
    }
    const base = offset ?? 0;
    const setup = setupOut(profile.setup);
    const make = (facts: typeof profile.facts, cut: boolean) =>
      cut ? { facts, nextOffset: base + facts.length, truncated: true, setup } : { facts, ...(profile.nextOffset === undefined ? {} : { nextOffset: profile.nextOffset }), setup };
    let { kept, cut } = fit(profile.facts, make, estimate);
    if (cut && kept.length === 0 && profile.facts.length > 0) {
      // One fact with a huge topic list: show it with the topics that fit.
      const first = profile.facts[0];
      kept = [{ ...first, topics: fit(first.topics, (topics) => make([{ ...first, topics }], true), estimate).kept }];
    }
    return ok(make(kept, cut), estimate);
  });

  tool('add_facts', writes, async ({ statements: items }) => {
    const result = await services.profile.addFacts(items.map((i) => (typeof i === 'string' ? i : i.statement)));
    const saved = [...result.added, ...result.already];
    // The pod's own key for a saved statement: case and spacing ignored.
    const key = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ');
    const idOf = (s: string) => (saved.find((f) => f.statement === s.trim()) ?? saved.find((f) => key(f.statement) === key(s)))?.id;
    const refused = new Set(result.refused.map((r) => key(String(r.statement))));
    // Topics go to facts already saved too, which mends a fact an earlier call left without topics.
    const topics: object[] = [];
    let withTopics = 0;
    for (const item of items) {
      if (typeof item === 'string' || !item.topics) continue;
      const id = idOf(item.statement);
      if (!id) {
        if (!refused.has(key(item.statement))) topics.push({ statement: item.statement, error: 'This fact was not saved, so its topics were not saved either.' });
        continue;
      }
      withTopics++;
      try {
        topics.push({ factId: id, ...(await services.profile.addTopics(id, item.topics)) });
      } catch (e) {
        topics.push({ factId: id, error: saysCode(e) ? e.message : 'These topics could not be saved.' });
      }
    }
    const s = await statusAndHint();
    const review = s?.setup
      ? ' Setup is not finished: show the person each fact\'s topics, let them remove any they do not want, then call edit_topics with reviewed set to those fact ids. Every topic they did not remove is kept.'
      : '';
    const note = s?.ai
      ? `Saved. Topics are made from the saved facts within a minute or two: call get_profile with waitSeconds to wait for them.${review}`
      : withTopics < saved.length
        ? 'This pod makes no topics on its own. Call add_facts again with the same statements and 4 to 8 news topics for each.'
        : `Saved.${review || ' Call get_profile to see the topics.'}`;
    return ok({ ...result, ...(topics.length ? { topics } : {}), note }, estimate);
  });

  tool('remove_facts', destructive, async ({ ids }) => {
    const removed = await services.profile.removeFacts(ids);
    await statusAndHint();
    return ok(removed, estimate);
  });

  tool('edit_topics', destructive, async ({ remove, weight, reviewed }) => {
    const result = await services.profile.editTopics({ ...(remove ? { remove } : {}), ...(weight ? { weight } : {}), ...(reviewed ? { reviewed } : {}) });
    if (reviewed) await statusAndHint();
    return ok(result, estimate);
  });

  tool('get_suggestions', readOnly, async ({ since, limit }) => {
    // `since` is 'all', a cursor of the pod's own, or this tool's cursor carrying the rest of the limit.
    const ours = since !== undefined && since !== 'all' && !POD_CURSOR.test(since);
    const p = ours ? decode('get_suggestions', '', since, 'since') : start('get_suggestions', '', limit);
    const pass = ours ? (p.c ?? undefined) : since;
    // The services cut the page until it fits and count only the picks returned as delivered.
    const fits = (picks: PickView[]) => within(JSON.stringify(picks.map(pickOut)), estimate, ENVELOPE_TOKENS);
    const got = await services.suggestions.get({ ...(pass ? { since: pass } : {}), limit: Math.min(p.r, PER_REPLY), fits });
    const r = p.r - got.picks.length;
    return ok({ ...got, picks: got.picks.map(pickOut), ...withNext(false, got.more && r > 0 ? more('get_suggestions', {}, 'since', { ...p, c: got.cursor, r }) : undefined) }, estimate);
  });

  registerNewsTools((name, run) => tool(name, readOnly, run as Parameters<typeof tool>[2]), { graphql: (body) => services.news.graphql(body), estimate, old, fixes: { key: KEY_FIX, unavailable: 'try again later; if it keeps failing, call get_status, which names what to fix' } });

  // Not read-only: the unjudged stories it returns are recorded, and wait 72 hours before a later run returns them.
  tool('news_for_profile', writes, async ({ after, limit }) => {
    const p = after ? decode('news_for_profile', '', after) : start('news_for_profile', '', limit);
    const first = !after;
    const read = (limit: number) =>
      services.stories.forProfile({
        ...(p.c ? { after: p.c } : {}),
        limit,
        // The services cut the page until the whole reply fits, and record only the stories returned.
        fits: (stories, summary) => within(JSON.stringify(profileNews({ summary, stories, shownBefore: 0 }, first)), estimate, ENVELOPE_TOKENS),
      });
    const most = old.has('news_for_profile') ? OLD_POD_MAX : PER_REPLY;
    const page = await read(Math.min(p.r, most)).catch((e) => {
      // An older pod takes pages of up to 50: ask it for that, and keep to it for the life of the process.
      if (!(oldPodSays(e, OLD_POD_PAGE) && Math.min(p.r, most) > OLD_POD_MAX)) throw e;
      old.add('news_for_profile');
      return read(OLD_POD_MAX);
    });
    const r = p.r - page.stories.length;
    return ok(profileNews(page, first, page.nextCursor && r > 0 ? more('news_for_profile', {}, 'after', { ...p, c: page.nextCursor, r }) : undefined), estimate);
  });

  tool('rate_stories', writes, async ({ stories }) => {
    const result = await services.stories.judge(stories).catch(async (e) => {
      // An older pod takes 50 verdicts a call. A verdict saved twice keeps its first, so a retry is safe.
      if (!(oldPodSays(e, OLD_POD_VERDICTS) && stories.length > OLD_POD_MAX)) throw e;
      const parts: JudgeResult[] = [];
      for (let i = 0; i < stories.length; i += OLD_POD_MAX) parts.push(await services.stories.judge(stories.slice(i, i + OLD_POD_MAX)));
      return { saved: parts.flatMap((x) => x.saved), already: parts.flatMap((x) => x.already), refused: parts.flatMap((x) => x.refused) };
    });
    // Counts, and per refusal code its first ids and one message: 500 verdicts with every id and message would not fit a reply.
    const byCode = new Map<string, { code: string; count: number; ids: string[]; message: string }>();
    for (const x of result.refused) {
      const g = byCode.get(x.code) ?? byCode.set(x.code, { code: String(x.code).slice(0, 40), count: 0, ids: [], message: String(x.message ?? '').slice(0, 300) }).get(x.code)!;
      g.count++;
      if (g.ids.length < REFUSED_IDS) g.ids.push(String(x.id).slice(0, 100));
    }
    const refused = [...byCode.values()].slice(0, REFUSED_CODES);
    const note = [
      byCode.has('reason_not_grounded')
        ? 'Some picks were not saved: their reason shares no word with the headline. Call rate_stories again for those with a reason that names something the headline says.'
        : `Saved. Each story keeps this verdict, so it is never judged again. When every story is judged, show the person the summary numbers, then the picks by level with emergency first, then everything left out, each by its show line with its reason. ${showNext}`,
      byCode.has('not_available') ? 'Stories refused as not_available were muted or already read: show them as left out and do not rate them again.' : '',
      result.refused.length > refused.reduce((n, g) => n + g.ids.length, 0) ? `refused gives each code's count and only its first ${REFUSED_IDS} ids.` : '',
    ].filter(Boolean).join(' ');
    return ok({ saved: result.saved.length, already: result.already.length, refused, note }, estimate);
  });

  // A pod with no AI service reads only when asked, so it is never shown as paused.
  const status = (s: PodStatus, extra: object = {}) =>
    ok({ ...s, ...(s.ai ? {} : { reading: 'when_asked', readingNote: newsOnlyLine }), ...(s.setup ? { setup: setupOut(s.setup) } : {}), digest: digestView(), ...extra }, estimate);
  tool('get_status', readOnly, async () => {
    const s = await services.reading.status();
    noteFacts(s);
    return status(s);
  });
  tool('set_reading', destructive, async ({ paused, everyMinutes, digestTimes, digestEveryMinutes }) => {
    let next: object = {};
    if (digestTimes !== undefined || digestEveryMinutes !== undefined) {
      const d = await changeDigest((d) => {
        const next: DigestSchedule = { times: digestTimes ? [...new Set(digestTimes)].sort() : d.times, lastAt: d.lastAt ?? new Date().toISOString() };
        const every = digestEveryMinutes === undefined ? d.everyMinutes : (digestEveryMinutes ?? undefined);
        return every ? { ...next, everyMinutes: every } : next;
      });
      const when = [...d.times, ...(d.everyMinutes ? [`every ${d.everyMinutes} minutes`] : [])];
      // Choosing a time is the person's go-ahead for the scheduled task.
      if (when.length) {
        const said = when.join(' and ');
        next = {
          next: `If you can schedule tasks, create one now that runs the daily_digest prompt ${d.times.length ? 'at' : ''} ${said}, then tell the person: "Your news will come ${d.times.length ? 'at ' : ''}${said}. If this app is closed then, it comes when you next open it.", naming the AI app they use in place of "this app". If you cannot schedule tasks, tell them how to set one up.`.replace(/\s+/g, ' '),
        };
      }
    }
    const change = { ...(paused === undefined ? {} : { paused }), ...(everyMinutes === undefined ? {} : { everyMinutes }) };
    return status(Object.keys(change).length ? await services.reading.set(change) : await services.reading.status(), next);
  });
  tool('digest_done', writes, async () => ok({ digest: await changeDigest((d) => ({ ...d, lastAt: new Date().toISOString() })) }, estimate));

  // The web plugin's data folder sits beside this one; its address and key files exist only while it runs.
  tool('open_news_site', readOnly, async () => {
    let url: string;
    try {
      url = siteLink(path.join(ctx.dataDir, '..', 'web'));
    } catch {
      return fail('site_off', 'The Mera News website is not running on this computer.', SITE_FIX);
    }
    return ok({ url, label: 'Open in Mera News', note: 'The link works once and for 10 minutes.' }, estimate);
  });

  for (const [name, p] of Object.entries(prompts)) {
    server.registerPrompt(name, { description: p.description }, () => ({
      messages: [{ role: 'user' as const, content: { type: 'text' as const, text: p.text } }],
    }));
  }
  return server;
}
