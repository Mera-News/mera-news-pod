// What Mera did in each turn, and two small chat card rules. Ported from the Mera News app's
// floating-chat/{agent-step-labels,derive-steps}.ts, the pure part only. A step's arguments can hold a
// fact: they reach the person's own page and are never logged.
import type { ChatStep, Words } from '../../plugin-api';

interface Call { name: string; input?: unknown; result?: unknown; status?: string }
interface Msg { id: string; role: string; content?: string; toolCalls?: Call[] | null }
export interface LiveTool { toolName: string; args?: unknown }

const MAX_ARG = 48;

const LABEL: Record<string, string> = {
  load_skill: 'agentSteps.loadSkill',
  find_similar_facts: 'agentSteps.findSimilarFacts',
  read_profile: 'agentSteps.findSimilarFacts',
  lookup_place: 'agentSteps.lookupPlace',
  saveExtractedFacts: 'agentSteps.writeUp',
  deleteUserFacts: 'agentSteps.removing',
  ask_choice: 'agentSteps.asking',
  proposeChanges: 'agentSteps.proposeChanges',
  applyProposal: 'agentSteps.applyProposal',
  cancelProposal: 'agentSteps.cancelProposal',
  proposeTrack: 'agentSteps.proposeTrack',
  searchNews: 'agentSteps.searchNews',
};

const KIND: Record<string, ChatStep['kind']> = {
  find_similar_facts: 'facts',
  read_profile: 'facts',
  lookup_place: 'place',
  saveExtractedFacts: 'pen',
  deleteUserFacts: 'remove',
  ask_choice: 'ask',
  load_skill: 'skill',
};

// The words of `skillPhrase.*`: a step's `vars` cannot name a second key.
// shortcut: English only, give Words a nested key when the site gets a second language.
const SKILL: Record<string, string> = {
  'facts/residence': 'where you live',
  'facts/profession': 'your work',
  'facts/interest': 'what you like',
  'facts/origin': "where you're from",
  'facts/family': 'your family',
  'conversation/feed-tuning': 'your feed',
  'conversation/follow-story': 'the story to follow',
};

const FAILED: Record<string, string> = {
  lookup_place: 'lookupPlace',
  find_similar_facts: 'findSimilarFacts',
  read_profile: 'findSimilarFacts',
  load_skill: 'loadSkill',
  saveExtractedFacts: 'writeUp',
  deleteUserFacts: 'removing',
};

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const arg = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_ARG) : '');

function label(name: string, input: unknown): Words {
  const key = LABEL[name];
  if (!key) return { key: 'agentSteps.working' };
  if (name === 'load_skill') {
    const topic = SKILL[arg(record(input).id)];
    return topic ? { key, vars: { topic } } : { key: 'agentSteps.loadSkillGeneric' };
  }
  if (name === 'lookup_place') {
    const query = arg(record(input).query);
    return query ? { key, vars: { query } } : { key: 'agentSteps.working' };
  }
  return { key };
}

function stepsOf(message: Msg): ChatStep[] {
  return (message.toolCalls ?? []).flatMap<ChatStep>((c, i) => {
    const result = record(c.result);
    // A search the loop refused never ran: no row says it did.
    if (result.refused === true) return [];
    const id = `${message.id}::${i}`;
    const kind = KIND[c.name] ?? 'think';
    // A refused card draws nothing, so its row carries the one failure line.
    if (c.name === 'proposeChanges' && typeof result.error === 'string') return [{ id, kind, label: { key: 'agentSteps.cardRefused' }, state: 'failed' }];
    if (c.status === 'error') return [{ id, kind, label: { key: `agentSteps.consequence.${FAILED[c.name] ?? 'generic'}` }, state: 'failed' }];
    return [{ id, kind, label: label(c.name, c.input), state: c.status === 'pending' ? 'now' : 'done' }];
  });
}

const RANK = { done: 0, now: 1, failed: 2 } as const;

/** One row per repeated line, keeping the first id and the worst state. */
function merged(steps: ChatStep[]): ChatStep[] {
  const out: ChatStep[] = [];
  for (const step of steps) {
    const prev = out[out.length - 1];
    if (!prev || prev.kind !== step.kind || JSON.stringify(prev.label.vars ?? null) !== JSON.stringify(step.label.vars ?? null) || prev.label.key !== step.label.key) out.push(step);
    else if (RANK[step.state] > RANK[prev.state]) out[out.length - 1] = { ...step, id: prev.id };
  }
  return out;
}

/**
 * The steps of each turn, under the first of Mera's messages in it that says something (the first one
 * until then). A turn is what follows one of the person's messages; a turn with no tool has none. An older turn keeps its steps only when one failed.
 */
export function turnSteps(messages: readonly Msg[], o: { busy: boolean; liveTool: LiveTool | null; stale: boolean }): Map<string, ChatStep[]> {
  const turns: Msg[][] = [];
  for (const m of messages) {
    if (m.role === 'user' || !turns.length) turns.push([]);
    if (m.role !== 'user') turns[turns.length - 1].push(m);
  }
  const out = new Map<string, ChatStep[]>();
  turns.forEach((turn, at) => {
    const last = at === turns.length - 1;
    const active = !o.stale && last && o.busy;
    let steps = turn.flatMap(stepsOf);
    if (!steps.length) return;
    if (!active) steps = steps.map((s) => (s.state === 'now' ? { ...s, state: 'failed' as const, label: { key: 'agentSteps.consequence.interrupted' } } : s));
    if (!(last && !o.stale) && !steps.some((s) => s.state === 'failed')) return;
    const id = turn[0].id;
    out.set((turn.find((m) => m.content) ?? turn[0]).id, [
      { id: `${id}::leg`, kind: 'think', label: { key: 'agentSteps.legStart' }, state: 'done' },
      ...merged(steps),
      // The live row names the tool running right now, so the box is never all done mid-turn.
      ...(active
        ? [{ id: `${id}::live`, kind: (o.liveTool && KIND[o.liveTool.toolName]) || 'think', label: o.liveTool ? label(o.liveTool.toolName, o.liveTool.args) : { key: 'agentSteps.working' }, state: 'now' as const }]
        : []),
    ]);
  });
  return out;
}

/** The last turn put a card or choices on screen, so "nothing to add" is not said beside it. */
export function lastTurnOffered(messages: readonly Msg[]): boolean {
  const at = messages.map((m) => m.role).lastIndexOf('user');
  return messages.slice(at + 1).some((m) =>
    (m.toolCalls ?? []).some((c) => {
      const r = c.result && typeof c.result === 'object' ? (c.result as Record<string, unknown>) : null;
      if (!r || typeof r.error === 'string') return false;
      if (c.name === 'ask_choice') return r.awaiting === 'user';
      if (c.name === 'saveExtractedFacts') return Array.isArray(r.pendingFacts) || (Array.isArray(r.savedFacts) && r.savedFacts.length > 0);
      return ['saveAsWritten', 'proposeChanges', 'proposeTrack', 'deleteUserFacts'].includes(c.name);
    }),
  );
}

/** Does Mera's text already ask this question? Then the choices stand under it without a second one. */
export function bubbleCarries(content: string, question: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').replace(/[?.!\s]+$/, '').trim();
  const q = norm(question);
  return (q.length > 0 && norm(content).includes(q)) || /\?\s*$/.test(content.trim());
}
