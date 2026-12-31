// Chat with Mera, run by the client's own chat session as the Mera News app runs it: its stores, its
// engine and its cards. This file only does what the app's chat view does around them: keep the one
// conversation, open it on a context, turn a tap into the client's card action, and draw a plain view.
// Message text is never logged.
import type { ChatAction, ChatCardView, ChatMessageView, ChatOpenedOn, ChatPage, ChatView, FactReading, PodServices } from '../plugin-api';
import { markViewed } from './card-state';
import { client } from './client';
import { PodError } from './ledger';
import { checkDays } from './onboarding';
import { bubbleCarries, lastTurnOffered, turnSteps, type LiveTool } from './ported/chat-steps';
import { hold } from './undo';

/** The setting holding the current conversation, so a restart resumes it. */
const CONVERSATION_KEY = 'pod_chat_conversation_id';
/** What "Follow this story" sends, as the app's English seed does. */
const FOLLOW_SEED = 'I want to follow this story.';
/** What the feedback sheet's "Tell Mera" sends (the app's `articleFeedback.thumbsDownMessage`). */
const dislikeSeed = (title: string) => `I don't want articles like this: "${title}". Help me adjust my suggestions.`;
const MAX_TEXT = 2000;
const OLDER_PAGE = 20;
/** How long a card offers Undo, as `undo` holds its tokens. */
const UNDO_MS = 600_000;
const WATCH_MS = 50;
const PAGES: readonly ChatPage[] = ['feed', 'interest', 'stories', 'world', 'checks', 'library', 'profile', 'facts', 'sources', 'settings'];
/** The pages whose chat edits facts, as the app marks them. */
const FACT_PAGES: ReadonlySet<ChatPage> = new Set(['profile', 'facts', 'sources', 'interest']);
const ARTICLE = 'query GetArticlesForTopicsByIds($articleIds: [ID!]!) { articlesForTopicsByIds(articleIds: $articleIds) { articles { _id title title_en description_en pubDate publication_name clusters { stableClusterId confidence } } } }';

type Rec = Record<string, unknown>;
interface ToolCall { id: string; name: string; input?: unknown; result?: Rec; status?: string }
interface Message { id: string; role: 'user' | 'assistant'; content: string; toolCalls?: ToolCall[] | null; failed?: boolean; stopped?: boolean; hidden?: boolean; createdAt?: number }
interface Proposal { id: string; explanation: string; expectedEffects: string; actions: { type: string; label?: string }[]; chooseOne?: boolean }
interface Engine { send(text: string): void; retry?(turn: { text: string; heldMessageId: string }): boolean }
interface Store<S> { getState(): S; subscribe(fn: () => void): () => void }
interface Floating {
  context: Rec & { kind: string };
  conversationId: string | null;
  isGenerating: boolean;
  proposal: Proposal | null;
  resolvedProposals: Record<string, 'applied' | 'cancelled'>;
  toolCallResults: Record<string, Rec>;
  expand(context: Rec): void;
  openArticleFeedback(context: Rec, seed: string): void;
  consumePendingInitialMessage(): string | null;
  setConversationId(id: string | null): void;
  requestNewChat(): void;
  resolveProposal(status: 'applied' | 'cancelled'): void;
}
interface Cloud { messages: Message[]; isBlocked: boolean; error: string | null; agentTerminal: string | null }

const stores = () => ({
  floating: client<{ useFloatingChatStore: Store<Floating> }>('stores/floating-chat-store').useFloatingChatStore,
  cloud: client<{ useCloudChatStore: Store<Cloud> }>('stores/cloud-chat-store').useCloudChatStore,
  phase: client<{ useChatPhaseStore: Store<{ view: { kind: string; id?: string }; liveTool: LiveTool | null }> }>('llm/chat-phase-store').useChatPhaseStore,
});
const session = () =>
  client<{
    attachChatSession(o: { conversationId: string; kind: 'cloud'; agent: unknown; persistedIds: string[] }): Engine;
    stopChatTurn(): void;
    canRetryChatTurn(): boolean;
    retryChatTurn(): boolean;
    resetChatSession(): void;
  }>('chat-session/chat-session');
const conversations = () =>
  client<{
    createConversation(surface: 'ONBOARDING' | 'CONFIG'): Promise<string>;
    fetchMessagesForConversation(id: string): Promise<Message[]>;
    fetchMessagesBefore(cursor: { createdAt: number; id: string } | null, limit: number, exclude?: string): Promise<{ items: Message[]; nextCursor: { createdAt: number; id: string } | null; hasMore: boolean }>;
  }>('database/services/conversation-service');
const settings = () => client<{ getSetting(k: string): Promise<string | null>; setSetting(k: string, v: string): Promise<void> }>('database/services/setting-service');
const proposals = () => client<{ deriveProposal(tc: ToolCall): Proposal | null; deriveTrackProposal(tc: ToolCall): Proposal | null }>('chat-session/cards/derive-proposals');
interface Saved { id: string; statement: string }
const factCards = () =>
  client<{
    deriveCard(tc: ToolCall): { action: string; statements: string[]; factIds: string[] } | null;
    readSavedFacts(raw: unknown): Saved[] | null;
    saveAsWrittenOf(tc: ToolCall, resultKey: string): { offer: object; saved: Saved[] | null } | null;
  }>('chat-session/cards/derive-fact-cards');
const factActions = () =>
  client<{
    resolveGroup(key: string, group: string, r: object | undefined, base: Rec): void;
    confirmPendingDelete(p: object, choice: string): Promise<void>;
    followFactInstead(card: object): Promise<boolean>;
    commitSaveAsWritten(offer: object): Promise<void>;
  }>('chat-session/cards/fact-choice-actions');
const trackActions = () =>
  client<{
    followTickedOptions(s: object, p: Proposal, labels: string[]): Promise<unknown>;
    dismissTrackCard(s: object, id: string): void;
    addTrackAsFact(s: object, p: Proposal): Promise<boolean>;
    loadMoreTrackOptions(s: object, p: Proposal): Promise<{ state: string | null }>;
  }>('chat-session/cards/track-card-actions');
const factPick = () => client<{ isFactPickChoice(options: unknown): boolean; joinFactPick(options: string[]): string }>('mera-harness/core/fact-pick');

/** The answers a question offers, as the model gave them. */
const optionsOf = (call: ToolCall): string[] => {
  const options = ((call.input ?? {}) as Rec).options;
  return Array.isArray(options) ? options.filter((o): o is string => typeof o === 'string') : [];
};
/** Answers that are each a fact of their own, so all of them can be saved. */
const allFacts = (call: ToolCall) => ((call.input ?? {}) as Rec).somethingElse !== true && factPick().isFactPickChoice(optionsOf(call));
/** Facts saved by a tap that left no fact card: the card the app draws for them. */
const savedCard = (id: string, saved: Saved[], stale: boolean): ChatCardView => {
  const statements = saved.map((f) => f.statement);
  return { kind: 'facts', id, options: statements, replaces: null, status: 'saved', saved: statements, stale, factId: saved[0].id };
};
const resolution = () =>
  client<{
    readGroupResolutions(r: Rec): Record<string, { status: string; statements?: string[]; savedFacts?: Saved[]; label?: string }> | null;
    readPendingGroups(r: Rec): { index: number; options: string[]; questionnaireAttribute: string | null; replaces?: string | null; topicSkillId?: string | null; endsAt?: string; firstDay?: string }[];
    groupIdOf(g: unknown): string;
  }>('chat-tools/fact-choice-resolution');
const plan = () =>
  client<{
    factCardPlan(i: object): { questionnaireAttribute: string | null; skillId: string | null; isReplace: boolean; acceptBlocked: boolean; canKeepBoth: boolean; keepBothOffered: boolean };
  }>('chat-session/cards/fact-card-plan');
const trackOptions = () =>
  client<{ readTrackOutcomes(r: unknown): Record<string, 'following' | 'already' | 'failed'>; normaliseTrackText(s: string): string; trackCardStatus(i: object): 'pending' | 'followed' | 'addedToProfile' | 'dismissed' | 'expired' }>('chat-session/cards/track-options');

/** CONFIG once the person has facts, as the app picks it. */
const surface = async () =>
  (await client<{ getFacts(): Promise<unknown[]> }>('database/services/fact-service').getFacts()).length > 0 ? ('CONFIG' as const) : ('ONBOARDING' as const);

/** A card id: the tool call's result key, plus the group for a fact card. */
const keyOf = (messageId: string, index: number) => `${messageId}::${index}`;

interface Found {
  message: Message;
  index: number;
  call: ToolCall;
  /** The staged result, the base every card write merges into. */
  base: Rec;
  /** The result as it is now: the staged one with the card's writes over it. */
  result: Rec;
  superseded: boolean;
}

export function createChat(deps: { hasAi(): boolean; news: PodServices['news'] }): { chat: PodServices['chat']; stop(): void } {
  /** The persisted messages of the current conversation, read when it was opened. */
  let resume: Message[] = [];
  let resumedFor: string | null = null;
  /** Set once the saved conversation has been put back in the store, so a later null id means "start a new one". */
  let started = false;
  /** The saved conversation being put back, and a conversation being made, so callers at once share one. */
  let resuming: Promise<void> | null = null;
  let creating: Promise<string> | null = null;
  /** The engine of the open conversation, once one was attached. */
  let attached: Engine | null = null;
  let openedOn: ChatOpenedOn | null = null;
  const replaceTargets = new Map<string, Promise<{ statement: string; topicCount?: number } | null>>();
  /** The Undo a card offers, by card id. `until: 0` once used, so it is not offered again. */
  const undos = new Map<string, { token: string; until: number }>();
  /** The article the chat is on, and what names its story, to mark it viewed when the person asks. */
  let asked: { id: string; keys: string[] } | null = null;
  const watchers = new Set<() => void>();

  const bad = (message: string) => new PodError('bad_input', message, 'check the arguments');
  const needAi = () => {
    if (!deps.hasAi()) throw new PodError('no_ai_service', 'No AI service is set, so Mera cannot chat.', "set an AI service in the pod's settings");
  };

  /**
   * Puts the conversation saved at the last run back in the store, once, before any context switch, so
   * the store's own rule decides whether a new context keeps it.
   */
  function resumeSaved(): Promise<void> {
    resuming ??= (async () => {
      const saved = await settings().getSetting(CONVERSATION_KEY);
      const { floating } = stores();
      if (saved && !floating.getState().conversationId) floating.getState().setConversationId(saved);
      started = true;
    })().catch((error) => {
      resuming = null;
      throw error;
    });
    return resuming;
  }

  /** The current conversation: the one in the store, else a new one when the store asks for one. */
  async function ensureConversation(): Promise<string> {
    await resumeSaved();
    const { floating } = stores();
    let id = floating.getState().conversationId;
    if (!id) {
      creating ??= (async () => {
        try {
          session().resetChatSession();
          const made = await conversations().createConversation(await surface());
          await settings().setSetting(CONVERSATION_KEY, made);
          floating.getState().setConversationId(made);
          return made;
        } finally {
          creating = null;
        }
      })();
      id = await creating;
    }
    if (resumedFor !== id) {
      resume = await conversations().fetchMessagesForConversation(id);
      resumedFor = id;
    }
    return id;
  }

  /** The engine for the current context, as the app's chat view attaches it. */
  async function engine(): Promise<Engine> {
    const conversationId = await ensureConversation();
    const { floating } = stores();
    const { createAgentForContext } = client<{ createAgentForContext(c: Rec, userId: string, surface: string): unknown }>('chat-session/cards/agent-registry');
    const agent = createAgentForContext(floating.getState().context, 'pod', await surface());
    return (attached = session().attachChatSession({ conversationId, kind: 'cloud', agent, persistedIds: resume.map((m) => m.id) }));
  }

  /** Sends a turn. A question about a story marks it viewed, as in the app. */
  async function ask(live: Engine, text: string) {
    live.send(text);
    const context = stores().floating.getState().context;
    if (context.kind === 'article-suggestion' && asked && context.articleId === asked.id) await markViewed(asked.id, asked.keys).catch(() => {});
  }

  /** Keeps what takes a card's change back, while the same conversation is open. */
  function offerUndo(card: string, revert: () => unknown) {
    const conversation = stores().floating.getState().conversationId;
    const entry = { token: '', until: Date.now() + UNDO_MS };
    entry.token = hold(async () => {
      if (stores().floating.getState().conversationId !== conversation) throw new PodError('expired', 'Undo is no longer available.', 'make the change by hand');
      entry.until = 0;
      await revert();
      for (const w of watchers) w();
    });
    undos.set(card, entry);
  }
  const undoOf = (card: string): { undo?: string } => {
    const entry = undos.get(card);
    return entry && entry.until > Date.now() ? { undo: entry.token } : {};
  };
  const revertAll = async (ids: string[]) => {
    const { revertChange } = client<{ revertChange(id: string): Promise<unknown> }>('database/services/persona-change-log-service');
    let kept = 0;
    // Newest first; one that cannot be taken back does not keep the others.
    for (const id of [...ids].reverse()) await revertChange(id).catch(() => kept++);
    if (kept) throw new PodError('write_failed', 'Some changes could not be undone.', 'check your profile');
  };
  const changeIds = (result: unknown): string[] => {
    const ids = (result as Rec | null | undefined)?.changeLogIds;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  };

  /** The thread: persisted rows the live session does not hold, then the live ones. */
  function thread(): Message[] {
    const live = stores().cloud.getState().messages;
    const liveIds = new Set(live.map((m) => m.id));
    return [...resume.filter((m) => !liveIds.has(m.id)), ...live].filter((m) => !m.hidden);
  }

  function find(card: string): Found {
    const [messageId, rawIndex] = card.split('#')[0].split('::');
    const msgs = thread();
    const at = msgs.findIndex((m) => m.id === messageId);
    const call = msgs[at]?.toolCalls?.[Number(rawIndex)];
    if (!call || !/^\d+$/.test(rawIndex ?? '')) throw new PodError('unknown_card', 'There is no such card in this conversation.', 'take the card id from chat.view');
    const base = call.result ?? {};
    const result = stores().floating.getState().toolCallResults[keyOf(messageId, Number(rawIndex))] ?? base;
    const superseded = call.name === 'proposeTrack' && msgs.slice(at).some((m, i) => m.toolCalls?.some((c, j) => c.name === 'proposeTrack' && (i > 0 || j > Number(rawIndex))));
    return { message: msgs[at], index: Number(rawIndex), call: { ...call, result, status: call.result || result !== base ? 'done' : call.status }, base, result, superseded };
  }

  async function cardsOf(message: Message, answered: boolean, earlier: boolean, laterTrack: boolean): Promise<ChatCardView[]> {
    const out: ChatCardView[] = [];
    const { floating } = stores();
    const state = floating.getState();
    for (const [index, call0] of (message.toolCalls ?? []).entries()) {
      const id = keyOf(message.id, index);
      const override = earlier ? undefined : state.toolCallResults[id];
      const call = override ? { ...call0, result: override, status: 'done' } : call0;
      const result = call.result ?? {};
      if (call.name === 'proposeTrack') {
        const proposal = proposals().deriveTrackProposal(call);
        if (!proposal) continue;
        const { readTrackOutcomes, normaliseTrackText, trackCardStatus } = trackOptions();
        const outcomes = readTrackOutcomes(result.followed);
        const status = trackCardStatus({ outcomes, dismissed: result.dismissed === true, superseded: earlier || laterTrack, added: result.profileStep === 'added' });
        out.push({
          kind: 'follow',
          id,
          options: proposal.actions.map((a) => {
            const outcome = outcomes[normaliseTrackText(a.label ?? '')];
            return { label: a.label ?? '', ...(outcome ? { outcome } : {}) };
          }),
          status,
        });
        // "Add as a fact instead" saved one: it shows as any saved fact does, with its topics.
        const added = factCards().readSavedFacts(result.profileSaved);
        if (added) out.push(savedCard(`${id}#added`, added, earlier));
        continue;
      }
      // A change the person agreed to in words: it can be taken back until their next message.
      if (call.name === 'applyProposal') {
        const ids = changeIds(result);
        if (!earlier && !answered && Number(result.applied) > 0 && ids.length) {
          if (!undos.has(id)) offerUndo(id, () => revertAll(ids));
          out.push({ kind: 'proposal', id, explanation: '', expectedEffects: '', actions: [], chooseOne: false, status: 'applied', ...undoOf(id) });
        }
        continue;
      }
      const proposal = proposals().deriveProposal(call);
      if (proposal) {
        const done = state.resolvedProposals[proposal.id];
        out.push({
          kind: 'proposal',
          id,
          explanation: proposal.explanation,
          expectedEffects: proposal.expectedEffects,
          actions: proposal.actions,
          chooseOne: proposal.chooseOne === true,
          status: done ?? (!earlier && state.proposal?.id === proposal.id ? 'pending' : 'expired'),
          ...(done === 'applied' && !earlier ? undoOf(id) : {}),
        });
        continue;
      }
      if (call.name === 'ask_choice' || call.name === 'saveAsWritten') {
        // Chips only for a question the loop accepted, as the app draws them.
        if (call.name === 'ask_choice' && call.result && call.result.awaiting !== 'user') continue;
        const own = factCards().saveAsWrittenOf(call, id);
        const asWritten = own && !own.saved ? { asWritten: true as const } : {};
        if (call.name === 'saveAsWritten') {
          // Written by the loop when a lookup placed nothing: the one chip that keeps the person's words.
          if (own && !own.saved) out.push({ kind: 'choice', id, question: null, options: [], answered: answered || earlier, ...asWritten });
        } else {
          const facts = allFacts(call);
          const options = optionsOf(call).slice(0, facts ? 4 : 3);
          if (options.length < 2) continue;
          const input = (call.input ?? {}) as Rec;
          const question = typeof input.question === 'string' && !bubbleCarries(message.content, input.question) ? input.question : null;
          out.push({ kind: 'choice', id, question, options, answered: answered || earlier, ...(facts ? { facts: true as const } : {}), ...asWritten });
        }
        if (own?.saved) out.push(savedCard(`${id}#written`, own.saved, earlier));
        continue;
      }
      if (call.name === 'saveExtractedFacts' && call.status === 'done') {
        const { readGroupResolutions, readPendingGroups, groupIdOf } = resolution();
        const resolutions = readGroupResolutions(result);
        const groups = readPendingGroups(result);
        if (resolutions !== null || groups.length > 0) {
          for (const group of groups) {
            const groupId = groupIdOf(group);
            const done = resolutions?.[groupId];
            const card = `${id}#${groupId}`;
            if (done?.status === 'followed') {
              out.push({ kind: 'follow', id: card, options: [{ label: done.label ?? '', outcome: 'following' }], status: 'followed' });
              continue;
            }
            // A skipped card leaves once the person has moved on, as in the app.
            if (done?.status === 'dismissed' && answered) continue;
            const replaces = group.replaces ? await replaceTarget(group.replaces) : null;
            const days = cardDays(group);
            // Replace and Keep both show only where the client's own plan offers them, as the tap decides.
            const p = plan().factCardPlan({ role: undefined, hostAttribute: group.questionnaireAttribute, topicSkillId: group.topicSkillId ?? null, replacesFactId: group.replaces ?? null, replaces });
            out.push({
              kind: 'facts',
              id: card,
              options: group.options,
              replaces: group.replaces && replaces && p.isReplace && p.keepBothOffered ? { id: group.replaces, statement: replaces.statement, topicCount: replaces.topicCount, ...(p.canKeepBoth && { canKeepBoth: true as const }) } : null,
              status: done === undefined ? 'pending' : done.status === 'dismissed' ? 'skipped' : 'saved',
              saved: done?.status === 'saved' ? (done.statements ?? []) : [],
              stale: earlier,
              ...(days ? { days } : {}),
              ...(done?.status === 'saved' && done.savedFacts?.[0] ? { factId: done.savedFacts[0].id } : {}),
              ...(done?.status === 'dismissed' && !earlier ? undoOf(card) : {}),
            });
          }
          continue;
        }
      }
      const card = factCards().deriveCard(call);
      if (!card) continue;
      if (card.action === 'deletePending' || call.name === 'deleteUserFacts') {
        const outcome = result.deleteOutcome;
        if (card.action === 'deletePending') {
          out.push({ kind: 'delete', id, statements: card.statements, status: 'pending', stale: earlier });
          continue;
        }
        if (outcome === 'removed' || outcome === 'kept') {
          out.push({ kind: 'delete', id, statements: card.statements, status: outcome, stale: earlier });
          continue;
        }
      }
      out.push({ kind: 'factChange', id, action: card.action as 'saved' | 'deleted' | 'deleteKept' | 'updated', statements: card.statements });
    }
    return out;
  }

  function cardDays({ firstDay, endsAt }: { firstDay?: string | null; endsAt?: string | null }): FactReading['days'] | null {
    if (!firstDay && !endsAt) return null;
    const { weekBefore } = client<{ weekBefore(firstDay: string, now: number): string | null }>('news-harness/persona-management/fact-rules');
    return { startsAt: firstDay ?? null, weekBefore: firstDay ? weekBefore(firstDay, Date.now()) : null, endsAt: endsAt ?? null };
  }

  function replaceTarget(factId: string) {
    if (!replaceTargets.has(factId)) {
      const { readReplaceTarget } = client<{ readReplaceTarget(id: string): Promise<{ statement: string; topicCount: number } | null> }>('chat-session/cards/fact-card-plan');
      replaceTargets.set(factId, readReplaceTarget(factId).catch(() => null));
    }
    return replaceTargets.get(factId)!;
  }

  async function messagesView(msgs: Message[], earlier: boolean): Promise<ChatMessageView[]> {
    const lastUser = msgs.map((m) => m.role).lastIndexOf('user');
    const lastTrack = msgs.findLastIndex((m) => m.toolCalls?.some((c) => c.name === 'proposeTrack'));
    const { floating, phase } = stores();
    const steps = turnSteps(msgs, { busy: floating.getState().isGenerating, liveTool: phase.getState().liveTool, stale: earlier });
    const views = await Promise.all(
      msgs.map(async (m, i) => {
        // A proposeTrack card is superseded by a newer one; within one message only the last counts.
        const cards = await cardsOf(m, i < lastUser, earlier, i < lastTrack);
        // Only Mera's own follow cards supersede each other, not a fact card followed instead.
        const lastFollow = cards.map((c) => c.kind === 'follow' && !c.id.includes('#')).lastIndexOf(true);
        const fixed = cards.map((c, j) => (c.kind === 'follow' && j < lastFollow && c.status === 'pending' ? { ...c, status: 'expired' as const } : c));
        return {
          id: m.id,
          role: m.role,
          text: m.content,
          ...(m.failed ? { failed: true as const } : {}),
          ...(m.stopped ? { stopped: true as const } : {}),
          ...(earlier ? { earlier: true as const } : {}),
          ...(steps.has(m.id) ? { steps: steps.get(m.id) } : {}),
          cards: fixed,
        };
      }),
    );
    // An empty reply bubble (the acknowledgement slot before any text) is drawn by no one, as in the app.
    return views.filter((v) => v.role === 'user' || v.text || v.cards.length || v.steps || v.failed || v.stopped);
  }

  /** The person's last message, when the turn it started changed nothing: only then may it be sent again. */
  function unchangedTurn(): Message | null {
    const { MUTATING_CHAT_TOOLS } = client<{ MUTATING_CHAT_TOOLS: Set<string> }>('chat-session/engine');
    const msgs = thread();
    const at = msgs.map((m) => m.role).lastIndexOf('user');
    return at < 0 || msgs.slice(at).some((m) => m.toolCalls?.some((c) => MUTATING_CHAT_TOOLS.has(c.name))) ? null : msgs[at];
  }
  /** The engine calls a turn settled when the model said nothing, so its own Retry is not on offer. */
  let silent = false;

  async function build(): Promise<ChatView> {
    const { floating, cloud, phase } = stores();
    const f = floating.getState();
    const c = cloud.getState();
    const view = phase.getState().view;
    const busy = f.isGenerating;
    const { renderableTerminal } = client<{ renderableTerminal(r: string | null): string | null }>('chat-session/cards/types');
    const conversationId = f.conversationId ?? (started ? null : await settings().getSetting(CONVERSATION_KEY));
    if (conversationId && resumedFor !== conversationId && !f.conversationId) {
      resume = await conversations().fetchMessagesForConversation(conversationId);
      resumedFor = conversationId;
    }
    const messages = conversationId ? await messagesView(thread(), false) : [];
    const terminal = renderableTerminal(c.agentTerminal === 'no-proposal' && lastTurnOffered(thread()) ? null : c.agentTerminal) ?? (c.error ? 'turn-failed' : null);
    const last = messages.map((m) => m.role).lastIndexOf('user');
    silent = !busy && !c.isBlocked && !terminal && last >= 0 && messages.slice(last + 1).every((m) => !m.text && !m.cards.length && !m.stopped);
    return {
      conversationId,
      openedOn,
      busy,
      phase: view.kind === 'phase' ? (view.id ?? null) : null,
      // "Nothing to add" is not said beside a card the same turn offered.
      terminal: busy ? null : silent ? 'no-answer' : terminal,
      canRetry: session().canRetryChatTurn() || (silent && !!attached && !!unchangedTurn()),
      blocked: c.isBlocked,
      messages,
    };
  }

  /** The article as the news server has it, the device's own row first. */
  async function resolveArticle(id: string) {
    const { findSuggestionByServerId } = client<{ findSuggestionByServerId(id: string): Promise<Rec | null> }>('database/services/article-suggestion-reads');
    const row = await findSuggestionByServerId(id).catch(() => null);
    if (row) {
      const clusters = (row.clusters as { stableClusterId?: string | null; confidence?: number }[] | undefined) ?? [];
      return {
        storyKey: typeof row.storyKey === 'string' ? row.storyKey : null,
        title: String(row.title_en ?? row.title_original ?? ''),
        suggestionId: String(row._id),
        snapshot: null,
        pubDate: typeof row.firstPubDate === 'string' ? row.firstPubDate : null,
        stableClusterId: best(clusters),
        publicationName: typeof row.publication_name === 'string' ? row.publication_name : null,
      };
    }
    const reply = (await deps.news.graphql({ operationName: 'GetArticlesForTopicsByIds', query: ARTICLE, variables: { articleIds: [id] } })) as {
      data?: { articlesForTopicsByIds?: { articles?: { _id: string; title?: string | null; title_en?: string | null; description_en?: string | null; pubDate?: string; publication_name?: string | null; clusters?: { stableClusterId?: string | null; confidence?: number }[] }[] } };
      errors?: unknown[];
    };
    if (reply.errors?.length || !reply.data) throw new PodError('news_unavailable', 'The news server could not answer.', 'try again in a minute');
    const a = reply.data.articlesForTopicsByIds?.articles?.find((x) => x._id === id);
    if (!a) throw new PodError('not_found', 'The news server does not know that article.', 'open the chat on an article the pod listed');
    const title = a.title_en || a.title || '';
    return {
      storyKey: null,
      title,
      suggestionId: undefined,
      snapshot: {
        title: a.title || title,
        titleEn: a.title_en ?? null,
        description: a.description_en ?? null,
        publicationName: a.publication_name ?? null,
        pubDate: a.pubDate ?? null,
        stableClusterId: best(a.clusters ?? []),
      },
      pubDate: a.pubDate ?? null,
      stableClusterId: best(a.clusters ?? []),
      publicationName: a.publication_name ?? null,
    };
  }

  const views = async () => {
    const v = await build();
    for (const w of watchers) w();
    return v;
  };

  /** The cards being answered now. */
  const acting = new Set<string>();
  async function actOnce(action: ChatAction): Promise<ChatView> {
    const found = find(action.card);
    const source = { resultKey: keyOf(found.message.id, found.index), baseResult: found.base };
    const { floating } = stores();
    switch (action.type) {
      case 'choice': {
        if (found.call.name !== 'ask_choice') throw bad('That card takes no choice.');
        const options = ((found.call.input ?? {}) as Rec).options;
        if (!Array.isArray(options) || !options.includes(action.option)) throw bad('option must be one of the card\'s options.');
        await chat.send(action.option);
        break;
      }
      case 'follow':
      case 'dismissFollow':
      case 'followToFact':
      case 'moreStories': {
        const proposal = found.call.name === 'proposeTrack' ? proposals().deriveTrackProposal(found.call) : null;
        if (!proposal) throw bad('That card is not a follow card.');
        const actions = trackActions();
        const { readTrackOutcomes, trackCardStatus } = trackOptions();
        const status = trackCardStatus({ outcomes: readTrackOutcomes(found.result.followed), dismissed: found.result.dismissed === true, superseded: found.superseded, added: found.result.profileStep === 'added' });
        if (status !== 'pending') throw new PodError('card_expired', 'That card was already answered.', 'look at chat.view for the card as it is now');
        if (action.type === 'dismissFollow') {
          actions.dismissTrackCard(source, proposal.id);
          break;
        }
        if (action.type === 'followToFact') {
          if (!(await actions.addTrackAsFact(source, proposal))) throw new PodError('card_blocked', 'The fact could not be saved.', 'try again');
          break;
        }
        if (action.type === 'moreStories') {
          await engine();
          const more = await actions.loadMoreTrackOptions(source, proposal);
          if (more.state === 'failed') throw new PodError('more_failed', 'No more options could be loaded.', 'try again');
          break;
        }
        const labels = proposal.actions.map((a) => a.label);
        if (!Array.isArray(action.labels) || action.labels.length === 0 || action.labels.some((l) => !labels.includes(l))) throw bad('labels must name options of the card.');
        await actions.followTickedOptions({ ...source, dismissed: false, superseded: false }, proposal, action.labels);
        break;
      }
      case 'saveFacts':
      case 'skipFacts':
      case 'factsToStory': {
        const groupId = action.card.split('#')[1];
        const { readGroupResolutions, readPendingGroups, groupIdOf } = resolution();
        const group = found.call.name === 'saveExtractedFacts' ? readPendingGroups(found.result).find((g) => groupIdOf(g) === groupId) : undefined;
        if (!group) throw bad('That card is not a fact card.');
        if (readGroupResolutions(found.result)?.[groupId] !== undefined) throw new PodError('card_expired', 'That card was already answered.', 'look at chat.view for the card as it is now');
        const { resolveGroup, followFactInstead } = factActions();
        if (action.type === 'skipFacts') {
          resolveGroup(source.resultKey, groupId, { status: 'dismissed', options: group.options, questionnaireAttribute: group.questionnaireAttribute }, found.base);
          offerUndo(action.card, () => resolveGroup(source.resultKey, groupId, undefined, found.base));
          break;
        }
        // The reading picked on the card; the first one when none is named.
        const picked = action.option ?? (action.type === 'factsToStory' ? 0 : -1);
        if (!Number.isInteger(picked) || picked < 0 || picked >= group.options.length) throw bad('option must be the index of one of the card\'s readings.');
        const replaces = group.replaces ? await replaceTarget(group.replaces) : null;
        const p = plan().factCardPlan({ role: undefined, hostAttribute: group.questionnaireAttribute, topicSkillId: group.topicSkillId ?? null, replacesFactId: group.replaces ?? null, replaces });
        if (action.type === 'factsToStory') {
          if (p.isReplace) throw bad('A card that replaces a fact is not followed as a story.');
          if (!(await followFactInstead({ ...source, groupId, options: group.options, statement: group.options[picked] }))) throw new PodError('card_blocked', 'The story could not be followed.', 'try again');
          break;
        }
        if (p.acceptBlocked) throw new PodError('card_blocked', 'The fact this card would replace is gone or could not be read, so the card cannot save.', 'ask Mera again');
        if (action.keepBoth && !p.keepBothOffered) throw bad('Keep both is offered only on a card that replaces a fact.');
        const statement = group.options[picked];
        // Committed as the app's card does it: a fact about something with a day keeps its days, and
        // its stories start a week before an event still ahead.
        checkDays(action);
        const days = cardDays(group);
        const endsAt = action.endsAt === undefined ? days?.endsAt : action.endsAt;
        const startsAt = action.startsAt === undefined ? days?.weekBefore : action.startsAt;
        const { commitFactChoices } = client<{ commitFactChoices(c: object[]): Promise<{ savedFacts: unknown[]; conflicts: { existingFactId?: string }[] }> }>('chat-tools/fact-commit');
        const { savedFacts, conflicts } = await commitFactChoices([{
          statement,
          ...(p.questionnaireAttribute ? { questionnaire: { attribute: p.questionnaireAttribute } } : {}),
          ...(group.replaces && p.isReplace && !action.keepBoth ? { replaces: group.replaces } : {}),
          ...(p.skillId ? { skillId: p.skillId } : {}),
          ...(endsAt ? { endsAt } : {}),
          ...(startsAt ? { startsAt } : {}),
        }]);
        // Both facts were kept on purpose, so their clash is not asked about.
        const shown = action.keepBoth ? conflicts.filter((c) => c.existingFactId !== group.replaces) : conflicts;
        resolveGroup(source.resultKey, groupId, { status: 'saved', statements: [statement], savedFacts, conflicts: shown }, found.base);
        break;
      }
      case 'delete': {
        const card = found.call.name === 'deleteUserFacts' ? factCards().deriveCard(found.call) : null;
        if (!card || card.action !== 'deletePending') throw new PodError('card_expired', 'That card is not waiting for an answer.', 'look at chat.view for the card as it is now');
        if (action.choice !== 'remove' && action.choice !== 'keep') throw bad('choice must be remove or keep.');
        await factActions().confirmPendingDelete({ ...source, factIds: card.factIds }, action.choice);
        break;
      }
      case 'proposal': {
        const proposal = proposals().deriveProposal(found.call);
        if (!proposal) throw bad('That card is not a proposal.');
        if (floating.getState().proposal?.id !== proposal.id) throw new PodError('card_expired', 'That proposal is no longer waiting.', 'ask Mera again');
        if (action.choice === 'cancel') {
          floating.getState().resolveProposal('cancelled');
          break;
        }
        if (action.choice !== 'apply') throw bad('choice must be apply or cancel.');
        const option = action.option ?? 0;
        if (proposal.chooseOne && (!Number.isInteger(option) || option < 0 || option >= proposal.actions.length)) throw bad('option must be the index of one of the actions.');
        const { executeProposalActions } = client<{ executeProposalActions(a: unknown[], o: object): Promise<unknown> }>('chat-tools/proposal-handlers');
        const ids = changeIds(await executeProposalActions(proposal.chooseOne ? [proposal.actions[option]] : proposal.actions, { confirmedByUser: true }));
        if (ids.length) offerUndo(keyOf(found.message.id, found.index), () => revertAll(ids));
        floating.getState().resolveProposal('applied');
        break;
      }
      case 'allChoices':
      case 'asWritten': {
        const { name } = found.call;
        if (name !== 'ask_choice' && !(name === 'saveAsWritten' && action.type === 'asWritten')) throw bad('That card takes no choice.');
        const msgs = thread();
        if (msgs.slice(msgs.indexOf(found.message) + 1).some((m) => m.role === 'user')) throw new PodError('card_expired', 'That question was already answered.', 'look at chat.view for the card as it is now');
        if (action.type === 'allChoices') {
          if (!allFacts(found.call)) throw bad('Save all is offered only when each answer is a fact.');
          await chat.send(factPick().joinFactPick(optionsOf(found.call)));
          break;
        }
        const own = factCards().saveAsWrittenOf(found.call, source.resultKey);
        if (!own) throw bad('That card does not keep your words as written.');
        if (own.saved) throw new PodError('card_expired', 'That card was already answered.', 'look at chat.view for the card as it is now');
        await factActions().commitSaveAsWritten(own.offer);
        if (!floating.getState().toolCallResults[source.resultKey]?.saveAsWrittenSaved) throw new PodError('card_blocked', 'The fact could not be saved.', 'try again');
        break;
      }
      default:
        throw bad('type is not an action chat.act knows.');
    }
    return views();
  }

  const chat: PodServices['chat'] = {
    async open(on) {
      needAi();
      const { floating } = stores();
      // The saved conversation goes back in the store first, so the switch below starts a new one when the context differs.
      await resumeSaved();
      if (on && 'article' in on) {
        if (typeof on.article !== 'string' || !/^[\w.:-]{1,100}$/.test(on.article)) throw bad('article must be an article id.');
        const a = await resolveArticle(on.article);
        asked = { id: on.article, keys: [a.stableClusterId, a.storyKey && `sk:${a.storyKey}`].filter((k): k is string => !!k) };
        const context: Rec = {
          kind: 'article-suggestion',
          articleId: on.article,
          ...(a.suggestionId ? { suggestionId: a.suggestionId } : {}),
          articleTitle: a.title,
          ...(a.snapshot ? { article: a.snapshot } : {}),
        };
        if (on.follow === true) {
          context.trackSubject = { origin: 'article', surface: 'web-detail', articleId: on.article, title: a.title, pubDate: a.pubDate, stableClusterId: a.stableClusterId, publicationName: a.publicationName };
          floating.getState().openArticleFeedback(context, FOLLOW_SEED);
        } else if (on.feedback) {
          context.verdict = 'dislike';
          context.feedbackAnswers = on.feedback;
          floating.getState().openArticleFeedback(context, dislikeSeed(a.title));
        } else {
          floating.getState().expand(context);
        }
        if (floating.getState().context === context) openedOn = { kind: 'article', article: on.article, title: a.title, ...(a.suggestionId ? { pick: true as const } : {}) };
      } else if (on && 'followStory' in on && on.followStory === true) {
        if (on.draft !== undefined && (typeof on.draft !== 'string' || on.draft.length > MAX_TEXT)) throw bad(`draft must be at most ${MAX_TEXT} characters.`);
        floating.getState().expand({ kind: 'follow-story', page: 'stories' });
        if (floating.getState().context.kind === 'follow-story') openedOn = { kind: 'followStory', ...(on.draft ? { draft: on.draft } : {}) };
      } else if (on && 'page' in on && PAGES.includes(on.page)) {
        if (on.subject !== undefined && (typeof on.subject !== 'string' || on.subject.length > 300)) throw bad('subject must be at most 300 characters.');
        const context = on.page === 'stories'
          ? { kind: 'follow-story', page: 'stories' }
          : { kind: 'persona', page: on.page, ...(FACT_PAGES.has(on.page) ? { origin: 'profile' } : {}), ...(on.page === 'interest' && on.subject ? { subject: on.subject } : {}) };
        if (on.note !== undefined && (typeof on.note !== 'string' || !on.note || on.note.length > MAX_TEXT)) throw bad(`note must be 1 to ${MAX_TEXT} characters.`);
        if (on.note) floating.getState().openArticleFeedback(context, on.note);
        else floating.getState().expand(context);
        if (floating.getState().context === context) openedOn = on.page === 'stories' ? { kind: 'followStory' } : { kind: 'page', page: on.page, ...(context.kind === 'persona' && on.subject ? { subject: on.subject } : {}) };
      } else {
        throw bad('open takes { page }, { article } or { followStory: true }.');
      }
      const live = await engine();
      // A seed ("Follow this story", a note, feedback) is sent once, as the app's chat view sends it.
      const seed = floating.getState().isGenerating ? null : floating.getState().consumePendingInitialMessage();
      if (seed) await ask(live, seed);
      return views();
    },

    async send(text) {
      needAi();
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw bad(`text must be 1 to ${MAX_TEXT} characters.`);
      const { floating, cloud } = stores();
      if (floating.getState().isGenerating || cloud.getState().isBlocked) return { accepted: false };
      await ask(await engine(), text.trim());
      return { accepted: true };
    },

    stop: () => session().stopChatTurn(),
    retry() {
      if (session().retryChatTurn()) return true;
      const turn = silent ? unchangedTurn() : null;
      return !!turn && attached?.retry?.({ text: turn.content, heldMessageId: turn.id }) === true;
    },

    async newChat() {
      needAi();
      await resumeSaved();
      stores().floating.getState().requestNewChat();
      await engine();
      return views();
    },

    async older(before) {
      const m = before === undefined ? null : /^(\d{1,16}):([\w.:-]{1,100})$/.exec(String(before));
      if (before !== undefined && !m) throw bad('before must be a cursor chat.older gave.');
      const current = stores().floating.getState().conversationId ?? undefined;
      const page = await conversations().fetchMessagesBefore(m ? { createdAt: Number(m[1]), id: m[2] } : null, OLDER_PAGE, current);
      const items = [...page.items].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)).filter((x) => !x.hidden);
      return {
        messages: await messagesView(items, true),
        more: page.hasMore,
        cursor: page.nextCursor ? `${page.nextCursor.createdAt}:${page.nextCursor.id}` : null,
      };
    },

    async act(action) {
      if (!action || typeof action.card !== 'string' || action.card.length > 300) throw bad('card must be a card id from chat.view.');
      // A second press, here or in another tab, while the first still runs would make the change twice.
      if (acting.has(action.card)) throw new PodError('card_expired', 'That card is being answered now.', 'look at chat.view for the card as it is now');
      acting.add(action.card);
      try {
        return await actOnce(action);
      } finally {
        acting.delete(action.card);
      }
    },

    view: () => build(),

    watch(listener) {
      const { floating, cloud, phase } = stores();
      let timer: ReturnType<typeof setTimeout> | null = null;
      let stopped = false;
      const fire = () => {
        timer = null;
        build().then((v) => !stopped && listener(v), () => {});
      };
      const poke = () => {
        if (!stopped && !timer) timer = setTimeout(fire, WATCH_MS);
      };
      const unsubs = [floating.subscribe(poke), cloud.subscribe(poke), phase.subscribe(poke)];
      watchers.add(poke);
      const off = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        timer = null;
        for (const u of unsubs) u();
        watchers.delete(poke);
        offs.delete(off);
      };
      offs.add(off);
      return off;
    },
  };
  const offs = new Set<() => void>();

  return {
    chat,
    stop() {
      for (const off of [...offs]) off();
      if (started) session().stopChatTurn();
    },
  };
}

/** The story group an article belongs to most surely, as the app keys a follow on it. */
function best(clusters: { stableClusterId?: string | null; confidence?: number }[]): string | null {
  const sorted = clusters.filter((c) => c.stableClusterId).sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  return sorted[0]?.stableClusterId ?? null;
}
