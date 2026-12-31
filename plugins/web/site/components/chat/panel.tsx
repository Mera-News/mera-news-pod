'use client';

// The chat with Mera: docked beside the page from 768 px, the whole window under it. With no AI service
// it says what a connected AI app can do, or how to add one.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { StickToBottom, type StickToBottomContext } from 'use-stick-to-bottom';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { ChatSteps } from '@/components/motion/chat-steps';
import { HexRing } from '@/components/motion/hex-ring';
import { Land } from '@/components/motion/pane-in';
import { useCalm } from '@/components/motion/use-runs';
import { useConnection, type Status } from '@/components/session';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Row, RowGroup } from '@/components/ui/row-group';
import { Sheet } from '@/components/ui/sheet';
import { LineSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { welcomeKey } from '@/lib/ai-words';
import { useRead, type ChatMessageView, type ChatView, type Reads } from '@/lib/api';
import { closeChat, draftOf, keepDraft, setDraft, useChat, useChatRequest, useDraft, type Chat, type ChatRequest } from '@/lib/chat';
import { chatFor, chatPage, type PageChat, type Starter } from '@/lib/chat-pages';
import { say, t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Cards, type CardTools } from './cards';

const POLICY_URL = 'https://mera.news/content-policy';
/** After this long a turn is said to be slow. */
const SLOW_MS = 20_000;
const TERMINAL: Record<string, string> = {
  'leg-cap': 'agentSteps.legCapSentence',
  'no-route': 'agentSteps.noRouteSentence',
  'no-proposal': 'agentSteps.noProposalSentence',
  'unknown-tool': 'agentSteps.unknownToolSentence',
  'malformed-choice': 'agentSteps.malformedChoiceSentence',
};
/** Send becomes Stop in the same place: a double click must not end the answer it asked for. */
const STOP_AFTER_MS = 400;

export function ChatPanel(): ReactNode {
  const request = useChatRequest();
  const connection = useConnection();
  if (!request || connection.kind !== 'ready') return null;
  return <Panel request={request} status={connection.status} />;
}

function Panel({ request, status }: { request: ChatRequest; status: Status }) {
  const talk = !!status.ai;
  const own = useOwnSources();
  const chat = useChat(request, talk);
  const root = useRef<HTMLElement>(null);
  const calm = useCalm();
  const [about, setAbout] = useState(false);

  // It grows out of the button's corner.
  useEffect(() => {
    if (calm) return;
    let corner = 'br';
    try {
      corner = localStorage.getItem('mera-button-corner') ?? 'br';
    } catch {
      // Storage can be blocked: the usual corner.
    }
    const el = root.current;
    if (!el) return;
    el.style.transformOrigin = `${corner.endsWith('l') ? 'left' : 'right'} ${corner.startsWith('t') ? 'top' : 'bottom'}`;
    el.animate?.([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, [calm]);
  // Focus comes in with the panel; the box, when there is one, has already taken it.
  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.querySelector('[data-overlay]')) return;
      e.preventDefault();
      closeChat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside ref={root} tabIndex={-1} aria-label={t('floatingChat.title')} className="flex h-full min-h-0 flex-col bg-base outline-none">
      <header className="flex shrink-0 items-center gap-1 px-3 py-2">
        <button type="button" onClick={() => setAbout(true)} title={t('floatingChat.aboutTitle')} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-chip py-1 text-start hover:bg-surface">
          <MeraMark size={24} state={chat.view?.busy ? 'work' : 'still'} />
          <span className="min-w-0">
            <span className="block text-title">{t('floatingChat.title')}</span>
            <span className="block text-caption text-ink-2">{t('floatingChat.aiSubtitle')}</span>
          </span>
        </button>
        {talk && <IconButton icon="add-comment" label={t('floatingChat.newChat')} onClick={chat.newChat} />}
        <IconButton icon="close" label={t('floatingChat.close')} onClick={closeChat} />
      </header>
      {talk ? <Talk request={request} chat={chat} share={welcomeKey(status.ai!, own)} /> : <NoAi request={request} chat={chat} agent={status.agent} />}
      <Sheet open={about} onClose={() => setAbout(false)} size="small" title={t('floatingChat.aboutTitle')}>
        <div className="flex flex-col gap-3 text-body text-ink-2">
          <p>
            {t('floatingChat.guidelinesBefore')}
            <a href={POLICY_URL} target="_blank" rel="noopener noreferrer" className="underline">
              {t('floatingChat.guidelinesLink')}
            </a>
            .
          </p>
          <p>{t('floatingChat.mayMistakes')}</p>
        </div>
      </Sheet>
    </aside>
  );
}

/** The fact a fact page's chat is about, for its starters and copied sentence. */
function useStatement(request: ChatRequest) {
  const id = 'page' in request && request.page === 'interest' ? request.subject : undefined;
  const read = useRead<Reads['/api/facts/']>(id ? '/api/facts/' : null);
  return read.data?.facts.find((f) => f.id === id)?.statement;
}

/** Messages that were not there when the conversation was first drawn. */
function useFresh(view: ChatView | null) {
  const known = useRef<{ id: string | null; messages: Set<string> } | null>(null);
  if (view && known.current?.id !== view.conversationId) known.current = { id: view.conversationId, messages: new Set(view.messages.map((m) => m.id)) };
  return (id: string) => !!known.current && !known.current.messages.has(id);
}

function Talk({ request, chat, share }: { request: ChatRequest; chat: Chat; share: string }) {
  const { view, older } = chat;
  const draft = useDraft();
  const sentAt = useRef(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const fresh = useFresh(view);
  const statement = useStatement(request);
  const about = view?.openedOn?.kind === 'article' ? view.openedOn : null;
  const page = chatFor(request, { statement, pick: about?.pick });
  const messages = view?.messages ?? [];
  const busy = !!view?.busy;
  // Before the pod opened this conversation a text would land in the one before.
  const shut = !view || busy || view.blocked;

  const type = () => box.current?.focus();
  const fill = (text: string) => {
    setDraft(text);
    // After the value lands, or the cursor stays where the old text ended.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(text.length, text.length);
    });
  };
  // A text a page handed over is only put in the box.
  const handed = draftOf(request);
  useEffect(() => {
    if (handed) fill(handed);
    else type();
  }, [handed, request]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    const text = draft.trim();
    if (!text || shut) return;
    setDraft('');
    sentAt.current = Date.now();
    // A refused text goes back in the box, also when the panel closed since.
    if (!(await chat.send(text))) keepDraft(text);
  };
  const tools: CardTools = { act: chat.act, busy, type };

  // Nothing is offered before the pod said what there is, so the welcome never swaps under the reader.
  const empty = !!view && older !== null && messages.length === 0;
  const welcome = empty && page.welcome && older.length === 0;
  const starters: Starter[] = !empty
    ? []
    : welcome
      ? (['AddLocation', 'ShowFacts', 'HelpSetup', 'DataHandling'] as const).map((c) => ({ label: t(`floatingChat.chip${c}`), send: t(`floatingChat.chip${c}Message`) }))
      : page.starters;

  const lastUser = messages.map((m) => m.role).lastIndexOf('user');
  const last = messages.at(-1);
  const waiting = messages.flatMap((m) => m.cards);
  const proposal = waiting.find((c) => c.kind === 'proposal' && c.status === 'pending');
  const hint = waiting.some((c) => c.kind === 'facts' && c.status === 'pending' && !c.stale)
    ? t('factChoice.pendingHint')
    : proposal?.kind === 'proposal'
      ? t(proposal.chooseOne ? 'floatingChat.cardTapHint' : 'floatingChat.cardWaitingHint')
      : null;

  // What the reader sends is always in view, also when they had scrolled up.
  const scroll = useRef<StickToBottomContext>(null);
  const sentId = messages[lastUser]?.id;
  // A conversation that has just arrived stands at its end at once: scrolling through all of it takes half a
  // second. Before the paint, so the list's own smooth follow finds nothing left to do.
  const arrived = !!view;
  useLayoutEffect(() => void (arrived && scroll.current?.scrollToBottom('instant')), [arrived]);
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current && sentId) void scroll.current?.scrollToBottom();
    landed.current = arrived;
  }, [sentId, arrived]);

  return (
    <>
      {/* The page comes back without this panel after a load: an update waits until the conversation is closed. */}
      {messages.length > 0 && <span hidden data-hold-reload />}
      <StickToBottom contextRef={scroll} className="relative min-h-0 flex-1 overflow-hidden" initial="instant" resize="smooth">
        <StickToBottom.Content role="log" aria-label={t('floatingChat.title')} className="flex flex-col gap-4 px-4 py-3">
          <History chat={chat} tools={tools} />
          {about && <ArticleCard title={about.title} />}
          {empty && page.notice && (
            <p className="flex items-start gap-2 text-caption text-ink-3">
              <Icon name="info-outline" size={16} className="shrink-0" />
              {t('floatingChat.aiUsageNoticeGeneral')}
            </p>
          )}
          {!view && !chat.problem && <LineSkeleton />}
          {empty && <Intro page={page} welcome={welcome} share={share} />}
          {messages.map((m, i) => {
            const running = busy && i > lastUser;
            // One line for the running turn, on its newest message.
            if (running && i !== messages.length - 1) return null;
            const node = <Message key={m.id} message={m} running={running} phase={view!.phase} tools={tools} />;
            return fresh(m.id) ? <Land key={m.id} className="flex flex-col">{node}</Land> : node;
          })}
          {busy && last?.role === 'user' && <Wait phase={view!.phase} />}
          {view && !busy && (view.terminal || view.canRetry) && <Ending view={view} retry={chat.retry} />}
          {view?.blocked && (
            <p role="alert" className="text-body text-ink-2">
              {t('web.chat.blocked')}
            </p>
          )}
        </StickToBottom.Content>
      </StickToBottom>
      <div className="flex shrink-0 flex-col gap-2 px-3 pb-3">
        {chat.offline && <Offline retry={chat.reopen} />}
        {chat.problem && (
          <div role="alert" className="flex items-center gap-2 text-small text-negative">
            <p className="min-w-0 flex-1">
              {chat.problem.message} {chat.problem.next}
            </p>
            {!view && (
              <Button size="sm" variant="text" onClick={chat.reopen}>
                {t('common.retry')}
              </Button>
            )}
          </div>
        )}
        {starters.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {starters.map((s) => (
              <Button key={s.label} variant="outline" size="sm" disabled={shut} onClick={() => (s.send ? void chat.send(s.send) : fill(s.fill!))}>
                {s.label}
              </Button>
            ))}
          </div>
        )}
        {hint && <p className="text-caption text-ink-3">{hint}</p>}
        <div className="flex items-end gap-2 rounded-card border border-line bg-surface p-1.5 focus-within:border-ink-3">
          <textarea
            ref={box}
            rows={1}
            maxLength={2000}
            dir="auto"
            value={draft}
            disabled={view?.blocked}
            aria-label={t('floatingChat.inputPlaceholder')}
            placeholder={t('page' in request && request.page === 'stories' ? 'trackedStories.composerPlaceholder' : 'floatingChat.inputPlaceholder')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
              // Not while an input method is composing a word.
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void submit();
            }}
            className="max-h-40 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-body outline-none [field-sizing:content] placeholder:text-ink-3"
          />
          {busy ? (
            <IconButton key="stop" icon="stop" label={t('chat.stop')} filled onClick={() => Date.now() - sentAt.current > STOP_AFTER_MS && chat.stop()} />
          ) : (
            <IconButton key="send" icon="send" label={t('chat.send')} filled disabled={!draft.trim() || shut} onClick={() => void submit()} />
          )}
        </div>
      </div>
    </>
  );
}

function ArticleCard({ title }: { title: string }) {
  return (
    <div className="rounded-card border border-line bg-surface px-3.5 py-2.5">
      <p className="text-caption text-ink-3">{t('floatingChat.aboutThisStory')}</p>
      <p dir="auto" className="line-clamp-3 text-body font-semibold break-words">
        {title}
      </p>
    </div>
  );
}

/** The line the page opens with. It is drawn here and costs no model call. */
function Intro({ page, welcome, share }: { page: PageChat; welcome: boolean; share: string }) {
  const text = welcome
    ? // The app's last paragraph speaks of the phone, so the site has its own.
      [...t('personaChat.introMessage').split('\n\n').slice(0, 2), t(share)].join('\n\n')
    : page.intro;
  return <p className="text-body whitespace-pre-line">{text}</p>;
}

function History({ chat, tools }: { chat: Chat; tools: CardTools }) {
  const { older, olderShown, moreOlder } = chat;
  if (!older?.length) return null;
  return (
    <>
      {(!olderShown || moreOlder) && (
        <Button variant="text" size="sm" icon="history" className="self-center" onClick={chat.showOlder}>
          {t('floatingChat.viewPreviousMessages')}
        </Button>
      )}
      {olderShown && (
        <>
          {older.map((m) => (
            <Message key={m.id} message={m} running={false} phase={null} tools={tools} />
          ))}
          <p role="separator" className="text-center text-caption text-ink-3">
            {t('floatingChat.earlierConversation')}
          </p>
        </>
      )}
    </>
  );
}

function Message({ message: m, running, phase, tools }: { message: ChatMessageView; running: boolean; phase: string | null; tools: CardTools }) {
  if (m.role === 'user')
    return (
      <p dir="auto" className="max-w-[85%] self-end rounded-card bg-ink px-3.5 py-2 text-body break-words whitespace-pre-wrap text-on-accent">
        {m.text}
      </p>
    );
  const steps = m.steps ?? [];
  // While the turn runs only what Mera is doing shows: the sentence and its card land together.
  if (running)
    return steps.length ? (
      <ChatSteps steps={steps.slice(-1).map((s) => ({ id: s.id, kind: s.kind, label: say(s.label), done: s.state !== 'now' }))} answered={false} className="text-body" />
    ) : (
      <Wait phase={phase} />
    );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {(steps.length > 1 || steps.some((s) => s.state === 'failed')) && <Done steps={steps} />}
      {m.text && (
        <p dir="auto" className="text-body break-words whitespace-pre-wrap">
          {m.text}
        </p>
      )}
      <Cards cards={m.cards} tools={tools} />
      {(m.stopped || m.failed) && <p className="text-caption text-ink-3">{t(m.stopped ? 'chat.stopped' : 'chat.replyUnfinished')}</p>}
    </div>
  );
}

function Done({ steps }: { steps: NonNullable<ChatMessageView['steps']> }) {
  const [open, setOpen] = useState(false);
  const failed = steps.some((s) => s.state === 'failed');
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 cursor-pointer items-center gap-1 text-small text-ink-3 hover:text-ink">
        {failed ? t('agentSteps.summaryFailed') : t('agentSteps.doneInSteps', { count: steps.length })}
        <Icon name={open ? 'keyboard-arrow-up' : 'expand-more'} size={16} />
      </button>
      {open && (
        <ul className="flex flex-col gap-1.5">
          {steps.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-small text-ink-2">
              <Icon name={s.state === 'failed' ? 'warning-amber' : 'check'} size={16} className={cn('mt-0.5 shrink-0', s.state === 'failed' && 'text-warning')} />
              <span className="min-w-0 break-words">{say(s.label)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The one wait line, before the first step. */
function Wait({ phase }: { phase: string | null }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  // The pod's model is the reader's own service, so the app's lines about encryption and queues do not hold.
  const key = slow || phase === 'retrying' ? 'chatPhases.retrying.1' : !phase || phase === 'preparing' ? 'chatPhases.preparing.0' : 'chatPhases.thinking.0';
  return (
    <div role="status" className="flex items-center gap-2.5 text-body text-ink-2">
      <HexRing size={16} label={t('common.loading')} />
      {t(key)}
    </div>
  );
}

/** Why the last turn ended without an answer, and the way on. */
function Ending({ view, retry }: { view: ChatView; retry: () => void }) {
  const { go } = useAddress();
  const down = view.terminal === 'turn-failed';
  const line = down ? 'web.chat.unreachable' : (TERMINAL[view.terminal ?? ''] ?? 'chat.turnFailed');
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-body text-ink-2">{t(line)}</p>
      <div className="flex flex-wrap gap-2">
        {view.canRetry && (
          <Button size="sm" variant="outline" icon="refresh" onClick={retry}>
            {t('common.retry')}
          </Button>
        )}
        {down && (
          <Button size="sm" variant="text" onClick={() => toSettings(go, 'ai')}>
            {t('web.chat.aiSettings')}
          </Button>
        )}
      </div>
    </div>
  );
}

function toSettings(go: ReturnType<typeof useAddress>['go'], page: 'ai' | 'apps') {
  closeChat();
  go({ page, view: null, show: null, add: null, guide: null, table: null, article: null }, { path: '/settings/' });
}

function Offline({ retry }: { retry: () => void }) {
  return (
    <p role="status" className="flex items-center gap-2 text-small text-ink-2">
      <span className="min-w-0 flex-1">{t('web.shell.gate.offline')}</span>
      <Button size="sm" variant="text" onClick={retry}>
        {t('common.retry')}
      </Button>
    </p>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
      <p className="min-w-0 flex-1 text-body break-words">{text}</p>
      <Button size="sm" variant="outline" icon="content-copy" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
        <span role="status">{t(copied ? 'web.chat.copied' : 'common.copy')}</span>
      </Button>
    </div>
  );
}

/** No AI service: the chat can only be read. */
function NoAi({ request, chat, agent }: { request: ChatRequest; chat: Chat; agent: boolean }) {
  const { go, path, get } = useAddress();
  const statement = useStatement(request);
  const [shown, setShown] = useState(false);
  // The sentence follows the request's own page, else the one on screen.
  const page = 'page' in request || 'article' in request ? chatFor(request, { statement }) : chatPage(path, get);
  const now = chat.view?.messages ?? [];
  // With no turn ever resumed, the older pages hold the current conversation too.
  const past = [...(chat.older ?? []).filter((m) => !now.some((n) => n.id === m.id)), ...now];
  const tools: CardTools = { act: chat.act, busy: true, type: () => undefined };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
      {past.length > 0 &&
        (shown ? (
          // Read only: nothing here can be answered without an AI service.
          <fieldset disabled className="flex min-w-0 flex-col gap-4">
            {past.map((m) => (
              <Message key={m.id} message={m} running={false} phase={null} tools={tools} />
            ))}
          </fieldset>
        ) : (
          <Button variant="text" size="sm" icon="history" className="self-center" onClick={() => setShown(true)}>
            {t('floatingChat.viewPreviousMessages')}
          </Button>
        ))}
      {chat.offline && <Offline retry={chat.reopen} />}
      {agent ? (
        <>
          <p className="text-body">{t('web.chat.agentLine')}</p>
          <CopyLine key={page.copy} text={page.copy} />
          <RowGroup>
            <Row title={t('web.chat.chatHere')} onClick={() => toSettings(go, 'ai')} end={<Icon name="chevron-right" className="shrink-0 text-ink-3 rtl:-scale-x-100" />} />
          </RowGroup>
        </>
      ) : (
        <>
          <p className="text-body">{t('web.chat.noneLine')}</p>
          <Button onClick={() => toSettings(go, 'ai')}>{t('web.chat.addAi')}</Button>
          <Button variant="outline" onClick={() => toSettings(go, 'apps')}>
            {t('web.chat.connectApp')}
          </Button>
        </>
      )}
    </div>
  );
}
