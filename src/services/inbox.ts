// The Inbox: the changes Mera offers to the profile (cards above), then the notes, and the daily
// tune-up. All of it is this computer's own rows and settings, read and written by the client.
import type { Note, Offer, PodServices, TuneUp, Words } from '../plugin-api';
import type { AreaDeps } from './area';
import { client } from './client';
import { genericOptionLabel } from './ported/plan-option-label';
import { serial } from './serial';

interface NoteRow {
  id: string;
  type: string;
  title: string;
  body: string;
  status: string;
  contextJson: string | null;
  actionsJson: string | null;
  createdAt: Date;
}
interface Proposal {
  id: string;
  kind: string;
  subject?: { facts: string[]; topics: string[]; idleWeeks?: number };
  targetFactIds: string[];
  ops: { type: string }[];
}
interface Plan {
  autoChanges: { fingerprint: string; summary: string }[];
  reviewItems: { fingerprint: string; question: string; rationale: string; conflictsWith: { title: string }[]; defaultIndex: number; options: { label: string; action: string }[] }[];
}

const notes = () =>
  client<{ getAll(limit: number): Promise<NoteRow[]>; markAllRead(): Promise<number>; markActioned(id: string): Promise<void>; deleteNotification(id: string): Promise<void> }>(
    'database/services/notification-service',
  );
const hygiene = () =>
  client<{
    getPendingProposals(): Promise<Proposal[]>;
    acceptProposal(id: string): Promise<{ applied: boolean; ok: boolean; needsCloud?: boolean; floorHeld?: boolean }>;
    rejectProposal(id: string): Promise<void>;
    followInsteadTakesFact(p: Proposal): Promise<boolean>;
  }>('database/services/hygiene-service');
const plans = () =>
  client<{
    getPendingPlan(): Promise<Plan | null>;
    acceptPlan(o: { uncheckedAuto: string[]; reviewChoices: Record<string, number> }): Promise<{ applied: boolean }>;
    dismissPlan(): Promise<void>;
  }>('database/services/optimisation-plan-service');

/** Rows the app never draws; `hygiene` has its card instead, and still counts for the dot. */
const NEVER_DRAWN = new Set(['feed_info', 'sync_event', 'migration_done', 'move_to_phone']);
/** The rows that light the dot. */
export const keptNotes = async (): Promise<NoteRow[]> => (await notes().getAll(100)).filter((n) => !NEVER_DRAWN.has(n.type) && !n.type.startsWith('fact_check_'));
export const pendingOffers = () => hygiene().getPendingProposals();

function parse<T>(raw: string | null, fallback: T): T {
  try {
    return (JSON.parse(raw ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/** A stored title or body is a key of the app's own words with its values, or plain text. */
function words(stored: string, context: Record<string, unknown>): Words {
  if (!/^[a-z][A-Za-z]*(\.[A-Za-z0-9_]+)+$/.test(stored)) return { text: stored };
  const vars = Object.fromEntries(Object.entries(context).filter((e): e is [string, string | number] => typeof e[1] === 'string' || typeof e[1] === 'number'));
  return { key: stored, vars };
}

/** What a click does, from the row's first action as in the app. With no AI service there is no chat to open. */
function opensOf(n: NoteRow, context: Record<string, unknown>, hasAi: boolean): Note['opens'] {
  if (n.type === 'facts_ended') return { ended: true };
  const first = parse<{ id: string; label?: string; labelKey?: string }[]>(n.actionsJson, [])[0];
  const action = first?.id;
  if (action === 'review-plan') return { plan: true };
  if (!hasAi || (!n.contextJson && !action)) return null;
  // shortcut: the draft is the app's English sentence, send the statement alone when the site has a second language.
  if (action === 'add-fact-back') return { chat: 'profile', draft: `Remember this about me: ${String(context.statement ?? '')}` };
  // The reader's first message, sent at once: Mera asks about the note, not about nothing.
  const note = !first ? words(n.body, context) : action === 'recalibrate' ? words('calibration.chatIntro', context) : words(first.labelKey ?? first.label ?? first.id, {});
  return { chat: 'profile', note };
}

const noteOf = (n: NoteRow, hasAi: boolean): Note => {
  const context = parse<Record<string, unknown>>(n.contextJson, {});
  return {
    id: n.id,
    type: n.type,
    unread: n.status === 'unread',
    at: n.createdAt.toISOString(),
    title: words(n.title, context),
    body: words(n.body, context),
    opens: opensOf(n, context, hasAi),
  };
};

const KINDS: Record<string, Offer['kind']> = {
  duplicate_facts: 'duplicate',
  too_broad_fact: 'broad',
  stale_topic: 'staleTopic',
  stale_fact: 'staleFact',
  incoherent_topics: 'incoherent',
  location_conflict: 'places',
  follow_instead: 'followInstead',
};

/** The suggestion in one line, naming its facts or topics, as the app's card words it. */
function summaryOf(p: Proposal, facts: ReadonlyMap<string, string>): Words {
  if (!p.subject) return { text: p.targetFactIds.flatMap((id) => facts.get(id) ?? []).join('\n') };
  const [fact = '', other = ''] = p.subject.facts;
  const [topic = ''] = p.subject.topics;
  const say = (key: string, vars: Record<string, string | number>): Words => ({ key: `hygiene.summary.${key}`, vars });
  switch (p.kind) {
    case 'duplicate_facts':
      return say('duplicate', { fact, other });
    case 'location_conflict':
      return say('locationConflict', { fact, other });
    case 'stale_fact':
      return say('staleFact', { fact });
    case 'too_broad_fact':
      return say('tooBroad', { fact });
    case 'stale_topic':
      return say('staleTopicNoFeed', { topic, count: p.subject.idleWeeks ?? 0, fact });
    case 'incoherent_topics':
      return say('incoherentTopics', { count: p.subject.topics.length, fact, topics: p.subject.topics.join(', ') });
    default:
      // `fact` is for the confirm before a yes.
      return say(client<{ isNoStakeOffer(p: Proposal): boolean }>('news-harness/persona-management/fact-hygiene').isNoStakeOffer(p) ? 'followInsteadNoStake' : 'followInsteadFlood', { topic, fact });
  }
}

async function offerOf(p: Proposal, facts: ReadonlyMap<string, string>): Promise<Offer> {
  return {
    id: p.id,
    kind: KINDS[p.kind] ?? 'incoherent',
    summary: summaryOf(p, facts),
    // A lost read says the fact goes, the claim that cannot surprise anyone.
    takesFact: p.kind === 'follow_instead' ? await hygiene().followInsteadTakesFact(p).catch(() => true) : p.ops.some((o) => o.type === 'delete_fact'),
  };
}

export function createInbox(deps: AreaDeps): { inbox: PodServices['inbox']; clear?(): void; stop?(): void } {
  const inbox: PodServices['inbox'] = {
    async list() {
      const [rows, proposals, stored] = await Promise.all([
        keptNotes(),
        pendingOffers(),
        client<{ getFacts(): Promise<{ id: string; statement: string }[]> }>('database/services/fact-service').getFacts(),
      ]);
      const facts = new Map(stored.map((f) => [f.id, f.statement]));
      return {
        offers: await Promise.all(proposals.map((p) => offerOf(p, facts))),
        notes: rows.filter((n) => n.type !== 'hygiene').map((n) => noteOf(n, deps.hasAi())),
      };
    },

    async read() {
      await notes().markAllRead();
      return { ok: true };
    },

    async remove(id) {
      await notes().deleteNotification(id);
      return { ok: true };
    },

    answer: (offerId, yes) =>
      serial('inbox', async () => {
        const proposal = (await pendingOffers()).find((p) => p.id === offerId);
        const nothing = { done: false, needsAi: false, followed: null };
        if (!proposal) return nothing;
        if (!yes) {
          await hygiene().rejectProposal(offerId);
          return { ...nothing, done: true };
        }
        // New topics come from the AI service: without one the offer stays.
        if (proposal.kind === 'incoherent_topics' && !deps.hasAi()) return { ...nothing, needsAi: true };
        const r = await hygiene().acceptProposal(offerId);
        const done = r.applied && r.ok && !r.floorHeld;
        return { done, ...(r.floorHeld && { held: true as const }), needsAi: !!r.needsCloud, followed: done && proposal.kind === 'follow_instead' ? (proposal.subject?.topics[0] ?? null) : null };
      }),

    addBack: (noteId) =>
      serial('inbox', async () => {
        const note = (await notes().getAll(100)).find((n) => n.id === noteId);
        // The client has no guard of its own: a second click would save the facts twice.
        if (!note || note.type !== 'facts_ended' || note.status === 'actioned') return { done: false };
        const { restoreEndedFacts } = client<{ restoreEndedFacts(context: object): Promise<boolean> }>('database/services/fact-expiry');
        // Marked only once they are back: a failed try must leave the button working.
        const done = await restoreEndedFacts(parse<object>(note.contextJson, {}));
        if (done) await notes().markActioned(noteId);
        return { done };
      }),

    async plan() {
      const plan = await plans().getPendingPlan();
      if (!plan || !(plan.autoChanges.length + plan.reviewItems.length)) return null;
      const out: TuneUp = {
        changes: plan.autoChanges.map((a) => ({ id: a.fingerprint, text: a.summary })),
        questions: plan.reviewItems.map((r) => ({
          id: r.fingerprint,
          question: r.question,
          why: r.rationale,
          conflicts: r.conflictsWith.map((c) => c.title),
          options: r.options.map((o) => {
            const key = genericOptionLabel(o, (k) => k);
            return key ? { key } : { text: o.label };
          }),
          picked: r.defaultIndex,
        })),
      };
      return out;
    },

    applyPlan: ({ leaveOut, answers }) =>
      serial('inbox', async () => ({ applied: (await plans().acceptPlan({ uncheckedAuto: leaveOut, reviewChoices: answers })).applied })),

    dropPlan: () =>
      serial('inbox', async () => {
        await plans().dismissPlan();
        return { ok: true as const };
      }),
  };
  return { inbox };
}
