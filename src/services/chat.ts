// Chat with Mera, run by the client's own chat session as the Mera News app runs it: its stores, its
// engine and its cards. This file only does what the app's chat view does around them: keep the one
// conversation, open it on a context, turn a tap into the client's card action, and draw a plain view.
// Message text is never logged.
import type { ChatAction, ChatCardView, ChatMessageView, ChatOpenedOn, ChatPage, ChatView, PodServices } from '../plugin-api';
import { notReady } from './area';
import { client } from './client';
import { PodError } from './ledger';

/** The setting holding the current conversation, so a restart resumes it. */
const CONVERSATION_KEY = 'pod_chat_conversation_id';
/** What "Follow this story" sends, as the app's English seed does. */
const FOLLOW_SEED = 'I want to follow this story.';
/** What the feedback sheet's "Tell Mera" sends (the app's `articleFeedback.thumbsDownMessage`). */
const dislikeSeed = (title: string) => `I don't want articles like this: "${title}". Help me adjust my suggestions.`;
const MAX_TEXT = 2000;
const OLDER_PAGE = 20;
const WATCH_MS = 50;
const PAGES: readonly ChatPage[] = ['feed', 'interest', 'stories', 'world', 'checks', 'library', 'profile', 'facts', 'sources', 'settings'];
/** The pages whose chat edits facts, as the app marks them. */
const FACT_PAGES: ReadonlySet<ChatPage> = new Set(['profile', 'facts', 'sources', 'interest']);
const ARTICLE = 'query GetArticlesForTopicsByIds($articleIds: [ID!]!) { articlesForTopicsByIds(articleIds: $articleIds) { articles { _id title title_en description_en pubDate publication_name clusters { stableClusterId confidence } } } }';

type Rec = Record<string, unknown>;
interface ToolCall { id: string; name: string; input?: unknown; result?: Rec; status?: string }
interface Message { id: string; role: 'user' | 'assistant'; content: string; toolCalls?: ToolCall[] | null; failed?: boolean; stopped?: boolean; hidden?: boolean; createdAt?: number }
interface Proposal { id: string; explanation: string; expectedEffects: string; actions: { type: string; label?: string }[]; chooseOne?: boolean }
interface Engine { send(text: string): void }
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
  phase: client<{ useChatPhaseStore: Store<{ view: { kind: string; id?: string } }> }>('llm/chat-phase-store').useChatPhaseStore,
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
const factCards = () => client<{ deriveCard(tc: ToolCall): { action: string; statements: string[]; factIds: string[] } | null }>('chat-session/cards/derive-fact-cards');
const resolution = () =>
  client<{
    readGroupResolutions(r: Rec): Record<string, { status: string; statements?: string[] }> | null;
    readPendingGroups(r: Rec): { index: number; options: string[]; questionnaireAttribute: string | null; replaces?: string | null; topicSkillId?: string | null }[];
    groupIdOf(g: unknown): string;
  }>('chat-tools/fact-choice-resolution');
const plan = () =>
  client<{
    factCardPlan(i: object): { questionnaireAttribute: string | null; skillId: string | null; isReplace: boolean; acceptBlocked: boolean; keepBothOffered: boolean };
    commitFactCard(i: object): Promise<{ savedFacts: unknown[]; conflicts: unknown[] }>;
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
  let openedOn: ChatOpenedOn | null = null;
  const replaceTargets = new Map<string, Promise<{ statement: string } | null>>();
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
    return session().attachChatSession({ conversationId, kind: 'cloud', agent, persistedIds: resume.map((m) => m.id) });
  }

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
        const status = trackCardStatus({ outcomes, dismissed: result.dismissed === true, superseded: earlier || laterTrack });
        out.push({
          kind: 'follow',
          id,
          options: proposal.actions.map((a) => {
            const outcome = outcomes[normaliseTrackText(a.label ?? '')];
            return { label: a.label ?? '', ...(outcome ? { outcome } : {}) };
          }),
          status,
        });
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
        });
        continue;
      }
      if (call.name === 'ask_choice') {
        // Chips only for a question the loop accepted, as the app draws them.
        if (call.result && call.result.awaiting !== 'user') continue;
        const input = (call.input ?? {}) as Rec;
        const options = Array.isArray(input.options) ? input.options.filter((o): o is string => typeof o === 'string').slice(0, 4) : [];
        if (options.length < 2) continue;
        out.push({ kind: 'choice', id, question: typeof input.question === 'string' ? input.question : null, options, answered: answered || earlier });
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
            const replaces = group.replaces ? await replaceTarget(group.replaces) : null;
            // Replace and Keep both show only where the client's own plan offers them, as the tap decides.
            const p = plan().factCardPlan({ role: undefined, hostAttribute: group.questionnaireAttribute, topicSkillId: group.topicSkillId ?? null, replacesFactId: group.replaces ?? null, replaces });
            out.push({
              kind: 'facts',
              id: `${id}#${groupId}`,
              options: group.options,
              replaces: group.replaces && replaces && p.isReplace && p.keepBothOffered ? { id: group.replaces, statement: replaces.statement } : null,
              status: done === undefined ? 'pending' : done.status === 'dismissed' ? 'skipped' : 'saved',
              saved: done?.status === 'saved' ? (done.statements ?? []) : [],
              stale: earlier,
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

  function replaceTarget(factId: string) {
    if (!replaceTargets.has(factId)) {
      const { readReplaceTarget } = client<{ readReplaceTarget(id: string): Promise<{ statement: string } | null> }>('chat-session/cards/fact-card-plan');
      replaceTargets.set(factId, readReplaceTarget(factId).catch(() => null));
    }
    return replaceTargets.get(factId)!;
  }

  async function messagesView(msgs: Message[], earlier: boolean): Promise<ChatMessageView[]> {
    const lastUser = msgs.map((m) => m.role).lastIndexOf('user');
    const lastTrack = msgs.findLastIndex((m) => m.toolCalls?.some((c) => c.name === 'proposeTrack'));
    const views = await Promise.all(
      msgs.map(async (m, i) => {
        // A proposeTrack card is superseded by a newer one; within one message only the last counts.
        const cards = await cardsOf(m, i < lastUser, earlier, i < lastTrack);
        const lastFollow = cards.map((c) => c.kind).lastIndexOf('follow');
        const fixed = cards.map((c, j) => (c.kind === 'follow' && j < lastFollow && c.status === 'pending' ? { ...c, status: 'expired' as const } : c));
        return {
          id: m.id,
          role: m.role,
          text: m.content,
          ...(m.failed ? { failed: true as const } : {}),
          ...(m.stopped ? { stopped: true as const } : {}),
          ...(earlier ? { earlier: true as const } : {}),
          cards: fixed,
        };
      }),
    );
    // An empty reply bubble (the acknowledgement slot before any text) is drawn by no one, as in the app.
    return views.filter((v) => v.role === 'user' || v.text || v.cards.length || v.failed || v.stopped);
  }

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
    return {
      conversationId,
      openedOn,
      busy,
      phase: view.kind === 'phase' ? (view.id ?? null) : null,
      terminal: busy ? null : (renderableTerminal(c.agentTerminal) ?? (c.error ? 'turn-failed' : null)),
      canRetry: session().canRetryChatTurn(),
      blocked: c.isBlocked,
      messages: conversationId ? await messagesView(thread(), false) : [],
    };
  }

  /** The article as the news server has it, the device's own row first. */
  async function resolveArticle(id: string) {
    const { findSuggestionByServerId } = client<{ findSuggestionByServerId(id: string): Promise<Rec | null> }>('database/services/article-suggestion-reads');
    const row = await findSuggestionByServerId(id).catch(() => null);
    if (row) {
      const clusters = (row.clusters as { stableClusterId?: string | null; confidence?: number }[] | undefined) ?? [];
      return {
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

  const chat: PodServices['chat'] = {
    async open(on) {
      needAi();
      const { floating } = stores();
      // The saved conversation goes back in the store first, so the switch below starts a new one when the context differs.
      await resumeSaved();
      if (on && 'article' in on) {
        if (typeof on.article !== 'string' || !/^[\w.:-]{1,100}$/.test(on.article)) throw bad('article must be an article id.');
        const a = await resolveArticle(on.article);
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
        if (floating.getState().context === context) openedOn = { kind: 'article', article: on.article, title: a.title };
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
      if (seed) live.send(seed);
      return views();
    },

    async send(text) {
      needAi();
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw bad(`text must be 1 to ${MAX_TEXT} characters.`);
      const { floating, cloud } = stores();
      if (floating.getState().isGenerating || cloud.getState().isBlocked) return { accepted: false };
      (await engine()).send(text.trim());
      return { accepted: true };
    },

    stop: () => session().stopChatTurn(),
    retry: () => session().retryChatTurn(),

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
        case 'dismissFollow': {
          const proposal = found.call.name === 'proposeTrack' ? proposals().deriveTrackProposal(found.call) : null;
          if (!proposal) throw bad('That card is not a follow card.');
          const actions = client<{
            followTickedOptions(s: object, p: Proposal, labels: string[]): Promise<unknown>;
            dismissTrackCard(s: object, id: string): void;
          }>('chat-session/cards/track-card-actions');
          const { readTrackOutcomes, trackCardStatus } = trackOptions();
          const status = trackCardStatus({ outcomes: readTrackOutcomes(found.result.followed), dismissed: found.result.dismissed === true, superseded: found.superseded });
          if (status !== 'pending') throw new PodError('card_expired', 'That card was already answered.', 'look at chat.view for the card as it is now');
          if (action.type === 'dismissFollow') {
            actions.dismissTrackCard(source, proposal.id);
            break;
          }
          const labels = proposal.actions.map((a) => a.label);
          if (!Array.isArray(action.labels) || action.labels.length === 0 || action.labels.some((l) => !labels.includes(l))) throw bad('labels must name options of the card.');
          await actions.followTickedOptions({ ...source, dismissed: false, superseded: false }, proposal, action.labels);
          break;
        }
        case 'saveFacts':
        case 'skipFacts': {
          const groupId = action.card.split('#')[1];
          const { readGroupResolutions, readPendingGroups, groupIdOf } = resolution();
          const group = found.call.name === 'saveExtractedFacts' ? readPendingGroups(found.result).find((g) => groupIdOf(g) === groupId) : undefined;
          if (!group) throw bad('That card is not a fact card.');
          if (readGroupResolutions(found.result)?.[groupId] !== undefined) throw new PodError('card_expired', 'That card was already answered.', 'look at chat.view for the card as it is now');
          const { resolveGroup } = client<{ resolveGroup(key: string, group: string, r: object | undefined, base: Rec): void }>('chat-session/cards/fact-choice-actions');
          if (action.type === 'skipFacts') {
            resolveGroup(source.resultKey, groupId, { status: 'dismissed', options: group.options, questionnaireAttribute: group.questionnaireAttribute }, found.base);
            break;
          }
          if (!Number.isInteger(action.option) || action.option < 0 || action.option >= group.options.length) throw bad('option must be the index of one of the card\'s readings.');
          const replaces = group.replaces ? await replaceTarget(group.replaces) : null;
          const p = plan().factCardPlan({ role: undefined, hostAttribute: group.questionnaireAttribute, topicSkillId: group.topicSkillId ?? null, replacesFactId: group.replaces ?? null, replaces });
          if (p.acceptBlocked) throw new PodError('card_blocked', 'The fact this card would replace is gone or could not be read, so the card cannot save.', 'ask Mera again');
          if (action.keepBoth && !p.keepBothOffered) throw bad('Keep both is offered only on a card that replaces a fact.');
          const statement = group.options[action.option];
          const { savedFacts, conflicts } = await plan().commitFactCard({
            statement,
            questionnaireAttribute: p.questionnaireAttribute,
            replacesFactId: group.replaces ?? null,
            isReplace: p.isReplace,
            skillId: p.skillId,
            mode: action.keepBoth ? 'keep-both' : 'replace-or-add',
            replaces,
          });
          resolveGroup(source.resultKey, groupId, { status: 'saved', statements: [statement], savedFacts, conflicts }, found.base);
          break;
        }
        case 'delete': {
          const card = found.call.name === 'deleteUserFacts' ? factCards().deriveCard(found.call) : null;
          if (!card || card.action !== 'deletePending') throw new PodError('card_expired', 'That card is not waiting for an answer.', 'look at chat.view for the card as it is now');
          if (action.choice !== 'remove' && action.choice !== 'keep') throw bad('choice must be remove or keep.');
          const { confirmPendingDelete } = client<{ confirmPendingDelete(p: object, c: string): Promise<void> }>('chat-session/cards/fact-choice-actions');
          await confirmPendingDelete({ ...source, factIds: card.factIds }, action.choice);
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
          await executeProposalActions(proposal.chooseOne ? [proposal.actions[option]] : proposal.actions, { confirmedByUser: true });
          floating.getState().resolveProposal('applied');
          break;
        }
        case 'factsToStory':
        case 'followToFact':
        case 'moreStories':
        case 'allChoices':
        case 'asWritten':
          await notReady();
          break;
        default:
          throw bad('type is not an action chat.act knows.');
      }
      return views();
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
