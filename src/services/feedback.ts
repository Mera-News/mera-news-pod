// "What's wrong with this story?", as the Mera News app asks and answers it: the client's feedback
// tree, its writes, and one Undo for everything answered. No headline or fact is ever logged.
import type { FeedbackAnswer, FeedbackLevel, FeedbackRow, PodServices, Words } from '../plugin-api';
import { alpha2Of, type AreaDeps } from './area';
import { findArticle, type FoundRow } from './article';
import { viewContext, viewOfNews, viewOfSuggestion } from './article-view';
import { markViewed } from './card-state';
import { client } from './client';
import { PodError } from './ledger';
import { HEADINGS, labelVars, nodeAnswer, nodeLabel, visible, type TreeContext, type TreeNode } from './ported/feedback-labels';
import { pickMatchedFact, type PickableFact } from './ported/pick-fact';
import { serial } from './serial';
import { hold } from './undo';

type Row = FoundRow & { matchedTopics?: { topicId: string | null; text: string }[] };
type Answer = FeedbackAnswer & { changeLogIds: string[] };
type FactRow = PickableFact;
type PlaceOption = { place: string; label: string; level: string };

interface Subject {
  title: string;
  row: Row | null;
  country: string | null;
  /** What the client's feedback record keeps about the article. */
  snapshot(): string | null;
  context: TreeContext;
}

const PLACE = /^(?:[A-Z]{2}|GLOBAL)$/;
const factService = () =>
  client<{
    getFacts(): Promise<FactRow[]>;
    getFactsForTopicTexts(texts: string[]): Promise<FactRow[]>;
    stopNewsForFact(id: string): Promise<{ changeLogIds: string[] }>;
    setFactPlaces(id: string, places: string[], by: 'user'): Promise<{ applied: boolean; changeLogId?: string | null }>;
    markFactPlacesWrong(id: string): Promise<unknown>;
  }>('database/services/fact-service');
const feedbackService = () =>
  client<{
    recordVerdictFeedback(input: object): Promise<void>;
    recordFeedbackAnswer(articleId: string, answer: object, opts: object): Promise<void>;
    recordFeedbackChangeLogIds(articleId: string, sentiment: 'dislike', ids: string[]): Promise<void>;
    dropLastFeedbackAnswers(articleId: string, count: number): Promise<void>;
  }>('database/services/article-feedback-service');
const tree = () => client<{ BUNDLED_FEEDBACK_TREE: { root: TreeNode[] } }>('algorithms/feedback-tree-snapshot').BUNDLED_FEEDBACK_TREE.root;
const subjects = () =>
  client<{
    feedbackSubjectFromSuggestion(row: Row, surface: string, extras: { category: string | null }): object;
    buildContextJson(subject: object): string | null;
  }>('tracking/feedback-subject');

/** Everything the tree reads about one article. */
async function load(id: string, hasAi: boolean): Promise<Subject> {
  const found = await findArticle(id);
  const c = await viewContext(hasAi);
  const row = (found.row ?? null) as Row | null;
  const view = row ? viewOfSuggestion(row, c) : viewOfNews(found.news!, c);
  const publication = row ? row.publication_name : (found.news!.publicationSource?.publication_name ?? null);
  const country = row ? row.country_code : (found.news!.publicationSource?.country_code ?? null);
  const visits = publication?.trim()
    ? await client<{ getVisitCountForPublication(name: string, country: string | null): Promise<number> }>('database/services/publication-visit-service').getVisitCountForPublication(publication, country)
    : 0;
  const context: TreeContext = { publicationName: publication, countryCode: country, articleTitle: view.titleEn ?? view.title, matchedTopics: [], fact: null, publicationVisits: visits };
  let category: string | null = null;
  if (row) {
    const reads = client<{
      getSuggestionFeedbackContext(o: { suggestionId: string; articleId: string }): Promise<{
        category: string | null;
        clusterSize: number | null;
        geoText: string | null;
        placeValue: string | null;
        entities: string[];
        matchedTopicTexts: string[];
        linkedFacts: { id: string }[];
      } | null>;
    }>('database/services/article-suggestion-reads');
    const extra = await reads.getSuggestionFeedbackContext({ suggestionId: row._id, articleId: id });
    const matched = (row.matchedTopics ?? []).flatMap((m) => (m.topicId ? [{ topicId: m.topicId, text: m.text }] : []));
    const texts = [...new Set([...matched.map((m) => m.text), ...(extra?.matchedTopicTexts ?? [])].filter(Boolean))];
    const linked = new Set(extra?.linkedFacts.map((f) => f.id) ?? row.factIds ?? []);
    const candidates = linked.size ? (await factService().getFacts()).filter((f) => linked.has(f.id)) : texts.length ? await factService().getFactsForTopicTexts(texts) : [];
    const fact = pickMatchedFact(candidates, texts);
    category = extra?.category ?? null;
    Object.assign(context, {
      fact,
      // "Less for this" moves only the fact's own matched topics.
      matchedTopics: fact ? matched.filter((m) => fact.topicTexts.includes(m.text)) : matched,
      category,
      clusterSize: extra?.clusterSize ?? null,
      geoText: extra?.geoText ?? null,
      entity: extra?.entities.find((e) => e.trim()) ?? null,
      placeValue: extra?.placeValue ?? null,
    });
  }
  return {
    title: view.titleEn ?? view.title,
    row,
    country: view.country,
    snapshot: () =>
      subjects().buildContextJson(
        row ? subjects().feedbackSubjectFromSuggestion(row, 'detail', { category }) : { publicationName: publication, countryCode: country },
      ),
    context,
  };
}

async function placeOptions(factId: string, statement: string): Promise<PlaceOption[]> {
  const rows = await client<{ getAll(): Promise<{ countryCode: string | null }[]> }>('database/services/location-service').getAll();
  const facts = await factService().getFacts();
  const places = client<{
    ownCountry(facts: FactRow[], rows: object[]): string | null;
    ownCountryFirst(rows: { countryCode: string | null }[], own: string | null): { countryCode: string | null }[];
    suggestFactPlaceOptions(fact: object, places: { countryCode: string }[]): PlaceOption[];
  }>('news-harness/persona-management/fact-places');
  const ordered = places.ownCountryFirst(rows, places.ownCountry(facts, rows)).map((l) => ({ countryCode: (l.countryCode ?? '').toUpperCase() }));
  return places.suggestFactPlaceOptions(facts.find((f) => f.id === factId) ?? { statement }, ordered);
}

const tell = (hint: string): FeedbackRow => ({ id: 'tell-mera', icon: 'mera', label: { key: 'feedbackTree.menu.tellMera' }, hint: { key: hint }, does: 'tellMera' });

async function placeLevel(subject: Subject): Promise<FeedbackLevel> {
  const fact = subject.context.fact!;
  const options = await placeOptions(fact.id, fact.statement);
  const site = subject.context.publicationName;
  const name = subject.country
    ? client<{ getCountryName(code: string): string | null | undefined }>('algorithms/country-utils').getCountryName(subject.country)
    : null;
  const country = name && client<{ takesThe(name: string): boolean }>('home-statement').takesThe(name) ? `the ${name}` : name;
  const rows: FeedbackRow[] = options.map((o) => ({
    id: o.place,
    icon: o.level === 'global' ? 'public' : 'location-on',
    label: o.level === 'global' ? { key: 'feedbackTree.menu.anyCountry' } : { text: o.label },
    leaf: 'wrong_place',
  }));
  if (options.every((o) => o.level === 'global')) rows.unshift({ id: 'choose-country', icon: 'search', label: { key: 'feedbackTree.menu.chooseCountry' }, leaf: 'wrong_place', does: 'pickCountry' });
  return {
    id: 'wrong_place',
    title: { key: 'feedbackTree.menu.placeTitle', vars: { fact: labelVars(subject.context).fact } },
    ...(site && country ? { note: { key: 'feedbackTree.menu.placeNote', vars: { site, country } } } : {}),
    rows: [...rows, tell('feedbackTree.menu.tellPlace')],
  };
}

async function level(id: string, title: Words, nodes: TreeNode[], subject: Subject, hint: string): Promise<FeedbackLevel> {
  const { context } = subject;
  const site = context.publicationName;
  const rows: FeedbackRow[] = [];
  for (const node of nodes.filter((n) => visible(n, context))) {
    const row: FeedbackRow = { id: node.id, icon: node.icon, label: nodeLabel(node, context) };
    if (node.children?.length) {
      const heading = HEADINGS[node.id];
      row.opens = await level(node.id, { key: heading?.key ?? node.labelKey, vars: labelVars(context) }, node.children, subject, heading?.tell ?? 'feedbackTree.menu.tellRoot');
    } else if (node.leaf?.nudge === 'place_picker') {
      row.opens = await placeLevel(subject);
    } else {
      row.leaf = node.id;
      if (node.leaf?.nudge === 'open_fact' && context.fact) Object.assign(row, { does: 'openFact', factId: context.fact.id });
      if (node.leaf?.confirm && node.leaf.actions?.length) {
        row.confirm = {
          title: { key: 'feedbackTree.confirmMuteTitle' },
          body: site ? { key: 'feedbackTree.confirmMuteBody', vars: { publication: site } } : { key: 'feedbackTree.confirmMuteBodyUnnamed' },
        };
      }
    }
    rows.push(row);
  }
  return { id, title, rows: [...rows, tell(hint)] };
}

/** A visible leaf and the root row it sits under. */
function findLeaf(id: string, context: TreeContext, nodes = tree(), rootId?: string): { node: TreeNode; rootId: string } | null {
  for (const node of nodes.filter((n) => visible(n, context))) {
    if (node.id === id && node.leaf) return { node, rootId: rootId ?? node.id };
    const below = node.children && findLeaf(id, context, node.children, rootId ?? node.id);
    if (below) return below;
  }
  return null;
}

export function createFeedback(deps: AreaDeps): { feedback: PodServices['feedback']; clear?(): void; stop?(): void } {
  /** What each open article has answered since it was last closed. */
  const answered = new Map<string, Answer[]>();

  /** The writes of one answer, and what the row then says. */
  async function apply(node: TreeNode, subject: Subject, place: string | undefined): Promise<{ said: Words; changeLogIds: string[]; value?: string }> {
    const leaf = node.leaf!;
    const { context } = subject;
    const fact = context.fact;
    if (leaf.nudge === 'place_picker') {
      if (!place) {
        await factService().markFactPlacesWrong(fact!.id);
        return { said: { key: 'feedbackTree.menu.willRecheck' }, changeLogIds: [] };
      }
      const option = (await placeOptions(fact!.id, fact!.statement)).find((o) => o.place === place);
      const res = await factService().setFactPlaces(fact!.id, [place], 'user');
      const name = option?.label ?? client<{ getCountryName(code: string): string | null | undefined }>('algorithms/country-utils').getCountryName(place) ?? place;
      return { said: place === 'GLOBAL' ? { key: 'feedbackTree.menu.anyCountry' } : { text: name }, changeLogIds: res.changeLogId ? [res.changeLogId] : [], value: place };
    }
    if (leaf.nudge === 'stop_news') return { said: nodeAnswer(node, context), changeLogIds: (await factService().stopNewsForFact(fact!.id)).changeLogIds };
    if (leaf.nudge === 'open_fact') return { said: nodeLabel(node, context), changeLogIds: [] };
    const actions = client<{ resolveLeafActions(leaf: object, context: TreeContext): object[] }>('news-harness/feedback-tree/resolve-leaf-actions').resolveLeafActions(leaf, context);
    const results = actions.length
      ? await client<{ applyPersonaActions(actions: object[], source: string): Promise<{ applied: boolean; changeLogId?: string | null }[]> }>('database/services/persona-action-executor').applyPersonaActions(actions, 'feedback')
      : [];
    return {
      said: nodeAnswer(node, context),
      changeLogIds: results.flatMap((r) => (r.applied && r.changeLogId ? [r.changeLogId] : [])),
      ...(leaf.cause === 'system' && fact ? { value: fact.id } : {}),
    };
  }

  /** The record of the first answer: a dislike, and the article counts as opened. */
  async function verdict(id: string, subject: Subject): Promise<void> {
    const row = subject.row;
    const stableClusterId = row?.clusters?.find((x) => x.stableClusterId)?.stableClusterId ?? null;
    await feedbackService().recordVerdictFeedback({
      articleId: id,
      suggestionId: row?._id ?? null,
      sentiment: 'dislike',
      title: subject.title,
      origin: row ? 'suggestion' : 'article',
      surface: 'detail',
      contextJson: subject.snapshot(),
    });
    await client<{ recordOpen(input: object): Promise<void> }>('database/services/story-impression-service').recordOpen({ articleId: id, suggestionId: row?._id ?? null, stableClusterId, surface: 'swipe' });
    await markViewed(id, [stableClusterId, row?.storyKey && `sk:${row.storyKey}`].filter((k): k is string => !!k));
  }

  return {
    feedback: {
      async open(id) {
        const subject = await load(id, deps.hasAi());
        const root = await level('root', { key: 'feedbackTree.menu.title' }, tree(), subject, 'feedbackTree.menu.tellRoot');
        return {
          title: subject.title,
          because: subject.context.fact?.statement ?? null,
          root,
          answers: (answered.get(id) ?? []).map(({ leaf, said, cause }) => ({ leaf, said, cause })),
        };
      },

      // Two taps at once must not record the verdict twice.
      answer: (id, a) =>
        serial(`feedback:${id}`, async () => {
          const subject = await load(id, deps.hasAi());
          // The tree as it was when the menu opened: the facts a leaf needs are still there.
          const found = findLeaf(a.leaf, subject.context);
          if (!found) throw new PodError('unknown_answer', 'This answer is not available any more.', 'open the menu again');
          const picked = a.value ?? a.path[1]?.match(PLACE)?.[0];
          // The country picker answers alpha-3.
          const place = picked && /^[A-Z]{3}$/.test(picked) ? (alpha2Of(picked) ?? picked) : picked;
          if (place && found.node.leaf!.nudge === 'place_picker' && !PLACE.test(place)) throw new PodError('unknown_answer', 'This place is not on the list.', 'open the menu again');
          const list = answered.get(id) ?? [];
          const cause = found.node.leaf!.cause ?? 'config';
          // The change first, and kept at once: whatever fails after it, closing still offers its Undo.
          const { said, changeLogIds, value } = await apply(found.node, subject, place);
          answered.set(id, [...list, { leaf: a.leaf, said, cause, changeLogIds }]);
          if (!list.length) await verdict(id, subject);
          await feedbackService().recordFeedbackAnswer(
            id,
            { leafId: a.leaf, path: a.path, cause, ...(value ? { value } : {}) },
            { applied: changeLogIds.length > 0, factId: subject.context.fact?.id ?? null },
          );
          await feedbackService().recordFeedbackChangeLogIds(id, 'dislike', changeLogIds);
          return { said, cause };
        }),

      close: (id) =>
        serial(`feedback:${id}`, () => {
          const list = answered.get(id);
          answered.delete(id);
          if (!list?.length) return null;
          const ids = list.flatMap((a) => a.changeLogIds);
          return {
            changed: list.filter((a) => a.cause === 'config').length,
            mistakes: list.filter((a) => a.cause === 'system').length,
            undo: hold(async () => {
              const { revertChange } = client<{ revertChange(id: string): Promise<unknown> }>('database/services/persona-change-log-service');
              // Newest first; one that cannot be taken back does not keep the others.
              for (const changeId of [...ids].reverse()) await revertChange(changeId).catch(() => deps.log('warning', 'A change from a story answer could not be undone.'));
              await feedbackService().dropLastFeedbackAnswers(id, list.length);
            }),
          };
        }),
    },
    clear() {
      answered.clear();
    },
  };
}
