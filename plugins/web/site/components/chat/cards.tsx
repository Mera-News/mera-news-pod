'use client';

import { Check, CircleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { CardView, ChatAct } from '@/lib/chat-types';
import { cn } from '@/lib/utils';

// Strings are mera-app's en.json, by key: askChoice.answeredA11y; trackedStories.{cardTitle,follow,followTicked_*,rowFollowing,rowAlready,rowFailed};
// articleFeedback.{proposalTitle,proposalConfirm,proposalCancel,proposalApplied,proposalCancelled}; factChoice.{titleSingle,add,dismiss,dismissedTitle,dismissedSummary};
// floatingChat.{factSavedTitle,factDeletePendingTitle,factDeleteRemove,factDeleteKeep,factDeletedTitle,factDeleteKept}; topicPlan.{title,save,discard,settled*,discarded*}.
const T = {
  answered: 'already answered',
  followTitle: 'Choose stories to follow',
  follow: 'Follow',
  followN: (n: number) => (n === 1 ? 'Follow 1 story' : `Follow ${n} stories`),
  rowFollowing: 'Following',
  rowAlready: 'Already following',
  rowFailed: "Couldn't follow",
  notNow: 'Not now',
  factsTitle: 'Add this to your persona?',
  factsAdd: 'Add',
  factsSaved: 'Saved to your persona',
  factsDismissed: 'Not added',
  factsDismissedBody: 'Nothing was saved. Tell Mera what you meant and it will try again.',
  deleteTitle: 'Will be removed from your persona',
  remove: 'Remove',
  keep: 'Keep',
  removed: 'Removed from your persona',
  kept: 'Nothing was removed.',
  topicsTitle: "Topics I'll track",
  save: 'Save',
  discard: 'Discard',
  topicsSaved: 'Topics saved',
  topicsSavedBody: (n: number) => `${n} topics active for this fact.`,
  discarded: 'Discarded',
  discardedBody: 'This fact and its topics were removed.',
  proposalTitle: 'Proposed changes',
  apply: 'Yes, do it',
  cancel: 'Not now',
  applied: 'Changes applied',
  cancelled: 'Cancelled',
  expired: 'This proposal is no longer active',
  expiredFacts: 'This is from an earlier chat, so it can no longer be added.',
  updated: 'Preferences updated',
};

type Act = ChatAct extends infer A ? (A extends unknown ? Omit<A, 'card'> : never) : never;

const BTN = 'max-md:h-11';

function Shell({ title, children, label }: { title: string; children?: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="flex flex-col gap-3 rounded-[16px] border bg-card p-4">
      <h3 className="text-[15px] font-semibold text-accent-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Outcome({ title, body }: { title: string; body?: string }) {
  return (
    <section className="flex flex-col gap-1 rounded-[16px] border bg-card p-4 text-muted-foreground">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <Check aria-hidden className="size-4" />
        {title}
      </p>
      {body && <p className="text-[13px] leading-snug">{body}</p>}
    </section>
  );
}

function Lines({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-1 text-[15px] leading-snug">
      {items.map((s, i) => (
        <li key={i} className="rounded-[8px] bg-note px-2.5 py-1.5">
          {s}
        </li>
      ))}
    </ul>
  );
}

function Pair({ a, b, busy }: { a: { label: string; act: () => void }; b: { label: string; act: () => void }; busy: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button className={BTN} disabled={busy} onClick={a.act}>
        {a.label}
      </Button>
      <Button variant="outline" className={BTN} disabled={busy} onClick={b.act}>
        {b.label}
      </Button>
    </div>
  );
}

function FollowCard({ card, busy, act }: { card: Extract<CardView, { kind: 'follow' }>; busy: boolean; act: (a: Act) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const open = card.status === 'pending';
  if (card.status === 'dismissed') return <Outcome title={T.followTitle} body={T.notNow} />;
  if (card.status === 'addedToProfile') return <Outcome title="Added to your profile" />;
  if (card.status === 'expired') return <Outcome title={T.followTitle} body="Options expired" />;
  return (
    <Shell title={T.followTitle}>
      <ul className="flex flex-col gap-1.5">
        {card.options.map((o) => {
          const on = ticked.includes(o.label);
          return (
            <li key={o.label} className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={open ? on : undefined}
                disabled={!open || busy}
                onClick={() => setTicked(on ? ticked.filter((l) => l !== o.label) : [...ticked, o.label])}
                className={cn(
                  'flex min-h-11 flex-1 items-center gap-2.5 rounded-[10px] border px-2.5 py-1.5 text-left text-[15px] leading-snug transition-colors disabled:cursor-default',
                  on ? 'border-foreground bg-muted' : 'border-transparent enabled:hover:bg-muted/60',
                )}
              >
                <span aria-hidden className={cn('flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-2', on ? 'border-foreground bg-foreground text-background' : 'border-muted-foreground/60')}>
                  {on && <Check className="size-3" />}
                </span>
                {o.label}
              </button>
              {o.outcome && (
                <span className={cn('flex shrink-0 items-center gap-1 text-[12px]', o.outcome === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground')}>
                  {o.outcome === 'failed' && <CircleAlert aria-hidden className="size-3.5" />}
                  {o.outcome === 'following' ? T.rowFollowing : o.outcome === 'already' ? T.rowAlready : T.rowFailed}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {open && (
        <Pair
          busy={busy}
          a={{ label: ticked.length ? T.followN(ticked.length) : T.follow, act: () => ticked.length && act({ type: 'follow', labels: ticked }) }}
          b={{ label: T.notNow, act: () => act({ type: 'dismissFollow' }) }}
        />
      )}
    </Shell>
  );
}

function actionLabel(a: unknown, i: number) {
  const o = a as Record<string, unknown> | null;
  for (const k of ['label', 'summary', 'title', 'statement']) if (o && typeof o[k] === 'string') return o[k] as string;
  return typeof a === 'string' ? a : `Option ${i + 1}`;
}

function FactsCard({ card, busy, act }: { card: Extract<CardView, { kind: 'facts' }>; busy: boolean; act: (a: Act) => void }) {
  const [sel, setSel] = useState(0);
  const title = card.replaces ? 'Update this fact?' : card.options.length > 1 ? 'Which one did you mean?' : T.factsTitle;
  return (
    <Shell title={title}>
      {card.replaces && <p className="text-[13px] text-muted-foreground">Updates: {card.replaces.statement}</p>}
      <div role="radiogroup" aria-label={title} className="flex flex-col gap-1.5">
        {card.options.map((o, i) => (
          <button key={i} type="button" role="radio" aria-checked={i === sel} disabled={busy || card.options.length === 1} onClick={() => setSel(i)} className={cn('min-h-11 rounded-[10px] border px-2.5 py-1.5 text-left text-[15px] leading-snug disabled:cursor-default', i === sel ? 'border-foreground bg-muted' : 'border-transparent hover:bg-muted/60')}>
            {o}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className={BTN} disabled={busy} onClick={() => act({ type: 'saveFacts', option: sel })}>
          {card.replaces ? 'Replace' : T.factsAdd}
        </Button>
        {card.replaces && (
          <Button variant="outline" className={BTN} disabled={busy} onClick={() => act({ type: 'saveFacts', option: sel, keepBoth: true })}>
            Keep both
          </Button>
        )}
        <Button variant="outline" className={BTN} disabled={busy} onClick={() => act({ type: 'skipFacts' })}>
          Skip
        </Button>
      </div>
    </Shell>
  );
}

function ProposalCard({ card, busy, act }: { card: Extract<CardView, { kind: 'proposal' }>; busy: boolean; act: (a: Act) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  if (card.status === 'applied') return <Outcome title={T.applied} body={card.explanation} />;
  if (card.status === 'cancelled') return <Outcome title={T.cancelled} body={card.explanation} />;
  if (card.status === 'expired') return <Outcome title={T.expired} />;
  return (
    <Shell title={T.proposalTitle}>
      <p className="text-[15px] leading-snug">{card.explanation}</p>
      {card.chooseOne ? (
        <div role="radiogroup" aria-label="Pick one option" className="flex flex-col gap-1.5">
          {card.actions.map((a, i) => (
            <button key={i} type="button" role="radio" aria-checked={sel === i} disabled={busy} onClick={() => setSel(i)} className={cn('min-h-11 rounded-[10px] border px-2.5 py-1.5 text-left text-[15px]', sel === i ? 'border-foreground bg-muted' : 'border-transparent hover:bg-muted/60')}>
              {actionLabel(a, i)}
            </button>
          ))}
        </div>
      ) : null}
      {card.expectedEffects && (
        <p className="text-[13px] leading-snug text-muted-foreground">
          <span className="font-medium">Expected effect: </span>
          {card.expectedEffects}
        </p>
      )}
      <Pair
        busy={busy}
        a={{ label: T.apply, act: () => (card.chooseOne ? sel !== null && act({ type: 'proposal', choice: 'apply', option: sel }) : act({ type: 'proposal', choice: 'apply' })) }}
        b={{ label: T.cancel, act: () => act({ type: 'proposal', choice: 'cancel' }) }}
      />
    </Shell>
  );
}

function CardItem({ card, busy, act }: { card: CardView; busy: boolean; act: (a: Act) => void }) {
  switch (card.kind) {
    case 'choice':
      return (
        <Shell title={card.question ?? ''} label={card.question || 'Choices'}>
          <div role="group" aria-label={card.answered ? `${card.question ?? ''} ${T.answered}` : (card.question ?? 'Choices')} className="flex flex-wrap gap-2">
            {card.options.map((o) => (
              <Button key={o} variant="outline" disabled={card.answered || busy} onClick={() => act({ type: 'choice', option: o })} className={BTN}>
                {o}
              </Button>
            ))}
          </div>
        </Shell>
      );
    case 'follow':
      return <FollowCard card={card} busy={busy} act={act} />;
    case 'facts':
      if (card.status === 'saved') return <Outcome title={T.factsSaved} body={card.saved.join(', ')} />;
      if (card.status === 'skipped') return <Outcome title={T.factsDismissed} body={T.factsDismissedBody} />;
      if (card.stale) return <Outcome title={T.expiredFacts} />;
      return <FactsCard card={card} busy={busy} act={act} />;
    case 'factChange':
      return <Outcome title={card.action === 'saved' ? T.factsSaved : card.action === 'updated' ? T.updated : card.action === 'deleted' ? T.removed : T.kept} body={card.statements.join(', ')} />;
    case 'delete':
      if (card.status === 'removed') return <Outcome title={T.removed} body={card.statements.join(', ')} />;
      if (card.status === 'kept') return <Outcome title={T.kept} body={card.statements.join(', ')} />;
      if (card.stale) return <Outcome title={T.expiredFacts} />;
      return (
        <Shell title={T.deleteTitle}>
          <Lines items={card.statements} />
          <Pair busy={busy} a={{ label: T.remove, act: () => act({ type: 'delete', choice: 'remove' }) }} b={{ label: T.keep, act: () => act({ type: 'delete', choice: 'keep' }) }} />
        </Shell>
      );
    case 'proposal':
      return <ProposalCard card={card} busy={busy} act={act} />;
  }
}

export function ChatCards({ cards, onAct, busy = false }: { cards: CardView[]; onAct: (a: ChatAct) => Promise<boolean> | void; busy?: boolean }) {
  // A press marks that card object pending; a new view carries a new object, which clears it.
  const [pressed, setPressed] = useState<Record<string, CardView>>({});
  if (!cards.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {cards.map((card) => (
        <CardItem
          key={card.id}
          card={card}
          busy={busy || pressed[card.id] === card}
          act={(a) => {
            setPressed((p) => ({ ...p, [card.id]: card }));
            void Promise.resolve(onAct({ ...a, card: card.id } as ChatAct)).then((ok) => {
              // Refused: the same card object stays, so let it be pressed again.
              if (ok === false) setPressed(({ [card.id]: _gone, ...rest }) => rest);
            });
          }}
        />
      ))}
    </div>
  );
}
