'use client';

import { ArrowLeft, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Conversation, ConversationContent, ConversationScrollButton } from '@/components/ai-elements/conversation';
import { Loader } from '@/components/ai-elements/loader';
import { Message, MessageContent } from '@/components/ai-elements/message';
import { PromptInput, PromptInputFooter, PromptInputSubmit, PromptInputTextarea } from '@/components/ai-elements/prompt-input';
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion';
import { ChatCards } from '@/components/chat/cards';
import { useConnection } from '@/components/session';
import { Button } from '@/components/ui/button';
import { closeChat, useChat, useChatRequest } from '@/lib/chat';
import type { ChatMessageView } from '@/lib/chat-types';
import { draftFor, introFor, phaseLine, startersFor, terminalLine } from '@/lib/mera-pages';
import { usePhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';

/** The chat with Mera: a dialog on a computer, a full-height sheet on a phone. Mounted once; empty while closed. */
export function ChatPanel() {
  const open = useChatRequest();
  return open ? <Panel key={JSON.stringify(open)} /> : null;
}

function Panel() {
  const open = useChatRequest();
  const c = useConnection();
  const phone = usePhone();
  const host = c.kind === 'ready' ? c.status.ai?.host : undefined;
  const chat = useChat(open);
  const { view } = chat;
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      d.showModal();
      d.focus();
    }
    const before = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = before;
    };
  }, []);

  // No AI service any more: nothing to talk to.
  useEffect(() => {
    if (c.kind === 'ready' && !c.status.ai) closeChat();
  }, [c]);

  // The composer starts with a draft (Following's box); a chip fills it; neither sends.
  // Once per open request, and never over what the person already typed.
  const draft = draftFor(view?.openedOn ?? null);
  const drafted = useRef(false);
  useEffect(() => {
    if (!draft || drafted.current) return;
    drafted.current = true;
    setText((t) => t || draft);
  }, [draft]);

  const own = new Set((view?.messages ?? []).map((m) => m.id));
  const messages: ChatMessageView[] = [...chat.earlier.filter((m) => !own.has(m.id)), ...(view?.messages ?? [])];
  const intro = introFor(view?.openedOn ?? null);
  const starters = startersFor(view?.openedOn ?? null);
  const about = view?.openedOn?.kind === 'article' ? view.openedOn.title : null;
  const busy = !!view?.busy;
  const blocked = !!view?.blocked;

  const submit = () => {
    const t = text.trim();
    if (!t || busy || blocked) return;
    setText('');
    // Not taken (a turn was running, or the pod refused): the text comes back unless something new was typed.
    void chat.send(t).then((ok) => !ok && setText((now) => now || t));
  };

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label="Chat with Mera"
      onClose={closeChat}
      onCancel={(e) => {
        e.preventDefault();
        closeChat();
      }}
      className={cn(
        'm-auto max-h-none max-w-none flex-col overflow-hidden bg-card p-0 text-foreground outline-none open:flex backdrop:bg-black/55',
        'transition-[opacity,translate] duration-200 starting:open:opacity-0 motion-reduce:transition-none',
        'md:h-[min(720px,calc(100dvh-64px))] md:w-[min(560px,calc(100vw-64px))] md:rounded-[12px] md:border',
        'max-md:m-0 max-md:h-dvh max-md:w-full max-md:bg-background max-md:starting:open:translate-y-6',
      )}
    >
      <header className="flex items-center gap-2 border-b px-4 py-3 max-md:pt-[calc(env(safe-area-inset-top)+12px)]">
        <button type="button" aria-label="Close" onClick={closeChat} className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground max-md:size-11">
          {phone ? <ArrowLeft aria-hidden className="size-[22px]" /> : <X aria-hidden className="size-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Mera</h2>
          <p className="truncate text-[12px] text-muted-foreground">
            An AI, not a person{host ? `. Chat goes to ${host}` : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={chat.newChat} disabled={busy || !messages.length}>
          <Plus aria-hidden /> New chat
        </Button>
      </header>

      {about && <p className="truncate border-b px-4 py-2 text-[13px] text-muted-foreground">About: {about}</p>}
      {chat.offline && (
        <p role="alert" className="border-b bg-muted px-4 py-2 text-[13px]">
          Mera News is not answering. Trying again.
        </p>
      )}

      {!view ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
          {chat.problem ? (
            <>
              <p role="alert" className="text-foreground">{chat.problem.message}</p>
              <p>{chat.problem.next}</p>
              <Button variant="outline" size="sm" onClick={chat.reopen}>Try again</Button>
            </>
          ) : (
            <p role="status" className="inline-flex items-center gap-2"><Loader /> Opening chat</p>
          )}
        </div>
      ) : (
        <Conversation className="min-h-0 flex-1">
          <ConversationContent className="gap-5">
            {messages.length > 0 && chat.more && (
              <Button variant="ghost" size="sm" className="self-center" onClick={chat.older}>
                View previous messages
              </Button>
            )}
            {intro && (messages.length === 0 || !chat.more) && (
              <Message from="assistant">
                <MessageContent className="whitespace-pre-wrap">{intro}</MessageContent>
              </Message>
            )}
            {messages.map((m) => (
              <Message key={m.id} from={m.role}>
                {m.text && <MessageContent className="whitespace-pre-wrap">{m.text}</MessageContent>}
                {m.failed && <p className="text-[12px] text-muted-foreground">Not sent</p>}
                {m.stopped && <p className="text-[12px] text-muted-foreground">Stopped</p>}
                {m.cards.length > 0 && <ChatCards cards={m.cards} onAct={chat.act} busy={busy} />}
              </Message>
            ))}
            {messages.length === 0 && starters.length > 0 && (
              <Suggestions>
                {starters.map((s) => (
                  <Suggestion key={s.label} suggestion={s.draft} onClick={setText} disabled={busy}>
                    {s.label}
                  </Suggestion>
                ))}
              </Suggestions>
            )}
            {busy && (
              <p role="status" className="inline-flex items-center gap-2 text-[13px] text-muted-foreground">
                <Loader size={14} /> {phaseLine(view.phase)}
              </p>
            )}
            {!busy && view.terminal && (
              <p role="status" className="text-[13px] text-muted-foreground">{terminalLine(view.terminal)}</p>
            )}
            {!busy && view.canRetry && (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border bg-muted px-3 py-2 text-[13px]">
                <span>Mera did not finish this reply.</span>
                <Button variant="outline" size="sm" onClick={chat.retry}>Retry</Button>
              </div>
            )}
          </ConversationContent>
          <ConversationScrollButton aria-label="Latest message" />
        </Conversation>
      )}

      <div className="px-3 pt-2 pb-3 max-md:pb-[calc(env(safe-area-inset-bottom)+12px)]">
        {chat.problem && view && <p role="alert" className="mb-2 text-[13px] text-muted-foreground">{chat.problem.message} {chat.problem.next}</p>}
        {blocked && <p className="mb-2 text-[13px] text-muted-foreground">Mera can't continue this chat. Start a new chat.</p>}
        <PromptInput onSubmit={submit}>
          <PromptInputTextarea aria-label="Message Mera" placeholder="Message Mera" value={text} onChange={(e) => setText(e.target.value)} />
          <PromptInputFooter>
            <span />
            <PromptInputSubmit busy={busy} onStop={chat.stop} disabled={!view || blocked || !text.trim()} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </dialog>
  );
}
