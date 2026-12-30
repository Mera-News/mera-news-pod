'use client';

// The cards under Mera's messages, in the Mera News app's words. Every tap is one pod action; the stream
// then brings the card as it is now.
import { useRef, useState, type ReactNode } from 'react';
import { FactChoice, type FactDays } from '@/components/facts/choice';
import { FollowMark } from '@/components/glyphs/action-marks';
import { FactSaved } from '@/components/motion/fact-saved';
import { KeepChoice } from '@/components/stories/keep-choice';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { ApiError, useRead, useWrite, type ChatAction, type ChatCardView, type FactReading, type Reads, type Writes } from '@/lib/api';
import { useAddress } from '@/lib/address';
import { closeChat } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Card<K extends ChatCardView['kind']> = Extract<ChatCardView, { kind: K }>;
export interface CardTools {
  act: (a: ChatAction) => Promise<ApiError | null>;
  /** A turn is running: nothing can be sent. */
  busy: boolean;
  /** Focus goes to the box. */
  type: () => void;
}

const REPORT_URL = 'https://github.com/Mera-News/mera-news-pod/issues/new';

/** One card at work: its buttons take no second press until the pod has answered. */
function useWorking() {
  const [working, setWorking] = useState<string | null>(null);
  const run = async <T,>(what: string, fn: () => Promise<T>) => {
    setWorking(what);
    try {
      return await fn();
    } finally {
      setWorking(null);
    }
  };
  return { working, run };
}

function Box({ icon, title, label, working, children }: { icon: IconName; title: string; label?: ReactNode; working?: boolean; children?: ReactNode }) {
  return (
    <fieldset disabled={working} aria-busy={working || undefined} aria-label={title} className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4">
      <p className="flex items-center gap-2 text-body font-semibold">
        {label ?? <Icon name={icon} size={18} className="shrink-0" />}
        {title}
      </p>
      {children}
    </fieldset>
  );
}

/** A card that was answered: one line, and what can still be done. */
function Settled({ line, detail, children }: { line: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line px-4 py-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-body text-ink-2">{line}</p>
        {children}
      </div>
      {detail && <p className="text-small text-ink-3">{detail}</p>}
    </div>
  );
}

const Lines = ({ items }: { items: string[] }) => (
  <ul className="flex flex-col gap-1">
    {items.map((s, i) => (
      <li key={i} className="text-body break-words" dir="auto">
        {s}
      </li>
    ))}
  </ul>
);

/** Takes a card's change back through the pod's undo, once. */
function useUndo(token: string | undefined) {
  const write = useWrite();
  const { working, run } = useWorking();
  const [undone, setUndone] = useState(false);
  /** The pod's own words, such as "Some changes could not be undone." */
  const [failed, setFailed] = useState<string>();
  const undo = () =>
    void run('undo', () =>
      write('/api/undo/', { undo: token }).then(
        () => setUndone(true),
        (e: unknown) => setFailed(e instanceof ApiError ? e.message : t('errors.somethingWentWrong')),
      ),
    );
  return { undo, undone, failed, working: !!working };
}

function Choice({ card, tools }: { card: Card<'choice'>; tools: CardTools }) {
  const { working, run } = useWorking();
  const off = card.answered || tools.busy || !!working;
  const press = (a: ChatAction) => void run(a.type, () => tools.act(a));
  return (
    <div role="group" aria-label={card.question ?? undefined} className="flex flex-col items-start gap-2">
      {card.question && <p className="text-body break-words">{card.question}</p>}
      {card.options.map((option) => (
        <Button key={option} variant="outline" size="sm" className="text-start" disabled={off} onClick={() => press({ card: card.id, type: 'choice', option })}>
          {option}
        </Button>
      ))}
      <div className="flex flex-wrap gap-2">
        {card.facts && card.options.length > 0 && (
          <Button size="sm" disabled={off} onClick={() => press({ card: card.id, type: 'allChoices' })}>
            {t('askChoice.saveAll')}
          </Button>
        )}
        {card.asWritten && (
          <Button size="sm" variant="outline" disabled={off} onClick={() => press({ card: card.id, type: 'asWritten' })}>
            {t('floatingChat.saveAsWritten')}
          </Button>
        )}
        {card.options.length > 0 && (
          <Button size="sm" variant="text" disabled={card.answered} onClick={tools.type}>
            {t('askChoice.somethingElse')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The chat's card in the shape the Add a fact step draws. */
const reading = (c: Card<'facts'>): FactReading => ({
  cardId: c.id,
  options: c.options,
  roles: [],
  topSkillId: null,
  ask: null,
  days: c.days ?? { startsAt: null, weekBefore: null, endsAt: null },
  replaces: c.replaces && { statement: c.replaces.statement, topicCount: c.replaces.topicCount ?? 0, attribute: null },
  plans: c.options.map(() => ({ questionnaireAttribute: null, skillId: null, isReplace: !!c.replaces, acceptBlocked: false, canKeepBoth: !!c.replaces?.canKeepBoth, keepBothOffered: !!c.replaces })),
});

/** The reading chosen on a fact card: its radios are the only place it is kept. */
const pickedIn = (el: Element | null) => Math.max(0, [...(el?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? [])].findIndex((r) => r.checked));

function Facts({ card, tools, onDays }: { card: Card<'facts'>; tools: CardTools; onDays: (days: FactDays) => void }) {
  const root = useRef<HTMLFieldSetElement>(null);
  const { working, run } = useWorking();
  const [play] = useState(card.status !== 'saved');
  const undo = useUndo(card.undo);
  if (card.status === 'saved')
    return (
      <SavedFact statements={card.saved} factId={card.stale ? undefined : card.factId} play={play} />
    );
  if (card.status === 'skipped')
    return (
      <Settled line={t('factChoice.dismissedTitle')} detail={undo.failed ?? t('factChoice.dismissedSummary')}>
        {card.undo && (
          <Button variant="text" size="sm" busy={undo.working} onClick={undo.undo}>
            {t('topicPlan.undo')}
          </Button>
        )}
      </Settled>
    );
  if (card.stale) return <Settled line={t('factChoice.expired')} detail={card.options.join(', ')} />;
  return (
    <fieldset ref={root} data-fact-card={card.id} disabled={!!working} aria-busy={!!working || undefined} className="flex min-w-0 flex-col items-start gap-1 [&>[role=group]]:self-stretch">
      <FactChoice
        card={reading(card)}
        onDays={onDays}
        onAdd={(option, mode, days) => void run('save', () => tools.act({ card: card.id, type: 'saveFacts', option, ...(mode === 'keep-both' && { keepBoth: true }), ...days }))}
        onSkip={() => void run('skip', () => tools.act({ card: card.id, type: 'skipFacts' }))}
      />
      {!card.replaces && (
        <Button variant="text" size="sm" onClick={() => void run('story', () => tools.act({ card: card.id, type: 'factsToStory', option: pickedIn(root.current) }))}>
          {t('factChoice.followInstead')}
        </Button>
      )}
    </fieldset>
  );
}

function SavedFact({ statements, factId, play }: { statements: string[]; factId?: string; play: boolean }) {
  return factId ? (
    <Topics factId={factId} statements={statements} play={play} />
  ) : (
    <FactSaved state="saved" topics={[]} play={play}>
      {t('floatingChat.factSavedTitle')}
      <Lines items={statements} />
    </FactSaved>
  );
}

/** A saved fact with what Mera looks for because of it. */
function Topics({ factId, statements, play }: { factId: string; statements: string[]; play: boolean }) {
  const read = useRead<Reads['/api/onboarding/topics/']>(`/api/onboarding/topics/?fact=${encodeURIComponent(factId)}`, { live: true });
  const write = useWrite();
  const { working, run } = useWorking();
  const [removed, setRemoved] = useState<{ id: string; text: string }[]>([]);
  const [said, setSaid] = useState('');
  const data = read.data;
  const gone = read.error?.code === 'unknown_fact';
  const failed = !gone && (data?.status === 'error' || (!data && !!read.error));
  const finding = !gone && data?.status === 'pending';
  const topics = gone ? [] : (data?.topics ?? []).filter((x) => !removed.some((r) => r.id === x.id));

  const post = async <T,>(path: string, body: object, failure = 'chatTopics.moreFailed') => {
    try {
      const reply = await write<T>(path, body);
      await read.reload();
      return reply;
    } catch {
      setSaid(t(failure));
      return null;
    }
  };
  const remove = (topic: { id: string; text: string }) =>
    void run(topic.id, async () => {
      if (await post('/api/onboarding/topics/remove/', { topicId: topic.id }, 'errors.somethingWentWrong')) setRemoved((r) => [...r, topic]);
    });
  const undo = (id: string) =>
    void run(id, async () => {
      if (await post('/api/onboarding/topics/undo/', { topicId: id }, 'errors.somethingWentWrong')) setRemoved((r) => r.filter((x) => x.id !== id));
    });
  const more = () =>
    void run('more', async () => {
      setSaid('');
      const reply = await post<Writes['/api/onboarding/topics/more/'][1]>('/api/onboarding/topics/more/', { factId });
      if (reply) setSaid(reply.added ? t('chatTopics.added', { count: reply.added }) : t('chatTopics.nothingNew'));
    });

  return (
    <div>
      <FactSaved state={finding ? 'finding' : 'saved'} topics={[]} play={play}>
        {t('floatingChat.factSavedTitle')}
        <Lines items={statements} />
      </FactSaved>
      {gone && <p className="mt-2 text-small text-ink-2">{t('chatTopics.goneTombstone')}</p>}
      {failed && (
        <p className="mt-2 flex items-center gap-2 text-small text-ink-2">
          {t('chatTopics.failed')}
          <Button variant="text" size="sm" busy={working === 'retry'} onClick={() => void run('retry', () => post('/api/onboarding/topics/retry/', { factId }))}>
            {t('common.retry')}
          </Button>
        </p>
      )}
      {data?.status === 'done' && !gone && (
        <div className="mt-2 flex flex-col items-start gap-2">
          {topics.length || removed.length ? (
            <>
              <p className="text-small text-ink-2">{t('chatTopics.accordionTitle')}</p>
              <ul className="flex flex-wrap gap-1.5">
                {topics.map((topic) => (
                  <li key={topic.id} className="flex items-center gap-1 rounded-full border border-line py-0.5 ps-3 pe-0.5 text-small">
                    <span className="min-w-0 break-words">{topic.text}</span>
                    <IconButton icon="close" size={16} label={`${t('topicPlan.delete')}, ${topic.text}`} disabled={!!working} onClick={() => remove(topic)} />
                  </li>
                ))}
              </ul>
              {removed.map((topic) => (
                <p key={topic.id} className="flex items-center gap-2 text-small text-ink-3">
                  <span className="line-through">{topic.text}</span>
                  {t('chatTopics.removed')}
                  <Button variant="text" size="sm" busy={working === topic.id} onClick={() => undo(topic.id)}>
                    {t('topicPlan.undo')}
                  </Button>
                </p>
              ))}
              <Button variant="outline" size="sm" busy={working === 'more'} onClick={more}>
                {t('chatTopics.findMore')}
              </Button>
            </>
          ) : (
            <p className="text-small text-ink-2">{t('chatTopics.emptyDeletable')}</p>
          )}
        </div>
      )}
      {said && (
        <p role="status" className="mt-2 text-small text-ink-2">
          {said}
        </p>
      )}
    </div>
  );
}

const CHANGED = { saved: 'floatingChat.factSavedTitle', deleted: 'floatingChat.factDeletedTitle', deleteKept: 'floatingChat.factDeleteKept', updated: 'floatingChat.factUpdatedTitle' } as const;

function Delete({ card, tools }: { card: Card<'delete'>; tools: CardTools }) {
  const { working, run } = useWorking();
  if (card.status !== 'pending') return <Settled line={t(card.status === 'removed' ? 'floatingChat.factDeletedTitle' : 'floatingChat.factDeleteKept')} detail={card.statements.join(', ')} />;
  if (card.stale) return <Settled line={t('web.chat.deleteExpired')} detail={card.statements.join(', ')} />;
  const answer = (choice: 'remove' | 'keep') => void run(choice, () => tools.act({ card: card.id, type: 'delete', choice }));
  return (
    <Box icon="delete-outline" title={t('floatingChat.factDeletePendingTitle')} working={!!working}>
      <Lines items={card.statements} />
      <div className="flex justify-end gap-2">
        <Button variant="text" busy={working === 'keep'} onClick={() => answer('keep')}>
          {t('floatingChat.factDeleteKeep')}
        </Button>
        <Button variant="danger" busy={working === 'remove'} onClick={() => answer('remove')}>
          {t('floatingChat.factDeleteRemove')}
        </Button>
      </div>
    </Box>
  );
}

const OUTCOME = { following: 'trackedStories.rowFollowing', already: 'trackedStories.rowAlready', failed: 'trackedStories.rowFailed' } as const;

function Follow({ card, tools }: { card: Card<'follow'>; tools: CardTools }) {
  const { working, run } = useWorking();
  const [play] = useState(card.status === 'pending');
  // The first is the story itself; the reader's own ticks win from then on.
  const [ticked, setTicked] = useState(() => new Set(card.options.slice(0, 1).map((o) => o.label)));
  const [more, setMore] = useState('');
  const { go } = useAddress();
  const followed = card.status === 'followed';
  const list = useRead<Reads['/api/followed/']>(followed ? '/api/followed/' : null, { live: true });
  const see = (story: string | null) => {
    closeChat();
    go({ story, article: null }, { path: '/stories/' });
  };
  const press = (type: 'dismissFollow' | 'followToFact') => void run(type, () => tools.act({ card: card.id, type }));

  if (card.status === 'addedToProfile') return <Settled line={t('trackedStories.addedToProfile')} />;
  if (card.status === 'dismissed') return <Settled line={t('floatingChat.cardCancelled')} />;
  if (card.status === 'expired') return <Settled line={t('trackedStories.optionsExpired')} />;
  if (followed) {
    const done = card.options.filter((o) => o.outcome === 'following' || o.outcome === 'already').length;
    const tried = card.options.filter((o) => o.outcome).length;
    return (
      <Box icon="track-changes" label={<FollowMark following play={play} />} title={done === tried ? t('trackedStories.followingAll', { count: done }) : t('trackedStories.followingSome', { count: tried, done })}>
        <ul className="flex flex-col gap-2">
          {card.options
            .filter((o) => o.outcome)
            .map((o) => {
              const story = list.data?.stories.find((s) => s.title === o.label);
              return (
                <li key={o.label} className="flex flex-col gap-1">
                  <button type="button" disabled={o.outcome === 'failed'} onClick={() => see(story?.id ?? null)} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-chip text-start text-body hover:bg-raised disabled:cursor-default">
                    <span className="min-w-0 flex-1 break-words">{o.label}</span>
                    <span className="shrink-0 text-small text-ink-3">{t(OUTCOME[o.outcome!])}</span>
                  </button>
                  {o.outcome === 'following' && story && <KeepChoice storyId={story.id} />}
                </li>
              );
            })}
        </ul>
        <Button variant="outline" onClick={() => see(null)}>
          {t('trackedStories.seeFollowedStories')}
        </Button>
      </Box>
    );
  }
  const allFailed = card.options.length > 0 && card.options.every((o) => o.outcome === 'failed');
  const labels = card.options.map((o) => o.label).filter((l) => ticked.has(l));
  const loadMore = () =>
    void run('more', async () => {
      setMore('');
      const before = card.options.length;
      const view = await tools.act({ card: card.id, type: 'moreStories' });
      if (view) return setMore(t('trackedStories.moreOptionsFailed'));
      setMore(`more:${before}`);
    });
  const added = more.startsWith('more:') ? card.options.length - Number(more.slice(5)) : null;
  return (
    <Box icon="track-changes" title={t('trackedStories.cardTitle')} working={!!working}>
      <p className="text-small text-ink-2">{t('trackedStories.followCardLine')}</p>
      <div className="flex flex-col gap-1">
        {card.options.map((o) => (
          <label key={o.label} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-chip border border-line px-3 py-2 text-body hover:border-ink-3">
            <input
              type="checkbox"
              checked={ticked.has(o.label)}
              onChange={(e) =>
                setTicked((was) => {
                  const next = new Set(was);
                  if (e.target.checked) next.add(o.label);
                  else next.delete(o.label);
                  return next;
                })
              }
              className="size-4 shrink-0 accent-ink"
            />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
        ))}
      </div>
      <p role="status" className="text-small text-ink-2 empty:hidden">
        {added === null ? more : added > 0 ? t('trackedStories.moreOptionsAdded', { count: added }) : t('trackedStories.moreOptionsNone')}
      </p>
      {allFailed && (
        <p role="alert" className="text-small text-negative">
          {t('trackedStories.followFailedAll')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="text" size="sm" busy={working === 'more'} onClick={loadMore}>
          {t(working === 'more' ? 'trackedStories.moreOptionsLoading' : 'trackedStories.moreOptions')}
        </Button>
        <Button variant="text" size="sm" busy={working === 'followToFact'} onClick={() => press('followToFact')}>
          {t('trackedStories.addAsFactInstead')}
        </Button>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="text" busy={working === 'dismissFollow'} onClick={() => press('dismissFollow')}>
          {t('articleFeedback.proposalCancel')}
        </Button>
        <Button busy={working === 'follow'} disabled={!labels.length} onClick={() => void run('follow', () => tools.act({ card: card.id, type: 'follow', labels }))}>
          {working === 'follow'
            ? t('trackedStories.followingBusy')
            : allFailed
              ? t('trackedStories.tryAgain')
              : labels.length > 1
                ? t('trackedStories.followTicked', { count: labels.length })
                : t('trackedStories.follow')}
        </Button>
      </div>
    </Box>
  );
}

interface Action {
  type?: string;
  [key: string]: unknown;
}
const text = (v: unknown) => (typeof v === 'string' ? v : Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : '');

/** One proposed change as a row: its name and what it is about. The app's actionToRow, minus what a pod cannot do. */
export function actionRow(a: Action): { icon: IconName; key: string; detail: string } {
  const row = (icon: IconName, key: string, detail?: unknown) => ({ icon, key, detail: text(detail) });
  const A = 'articleFeedback.action';
  switch (a.type) {
    case 'add_fact':
      return row('add', `${A}AddFact`, a.statement);
    case 'update_fact':
      return row('edit', `${A}UpdateFact`, a.new_statement);
    case 'delete_fact':
      return row('remove-circle-outline', `${A}DeleteFact`);
    case 'add_topics':
      return row('pricetag-outline', `${A}AddTopics`, a.topics);
    case 'remove_topics':
      return row('pricetag-outline', `${A}RemoveTopics`, a.topics);
    case 'submit_feature_request':
      return row('bug-report', 'web.chat.reportBug');
    case 'track_story':
      return row('track-changes', 'trackedStories.trackAction', a.label);
    case 'set_topic_weight':
      return row('sort', `${A}${Number(a.delta) < 0 ? 'ShowLessTopic' : 'ShowMoreTopic'}`, a.topicText);
    case 'add_negative_topic':
      return row('do-not-disturb-on', `${A}DownRank`, a.topicText);
    case 'set_publication_pref':
      return row('newspaper', `${A}Publication${a.publicationPref === 'mute' ? 'Mute' : a.publicationPref === 'boost' ? 'Boost' : 'Deprioritize'}`, a.publicationId);
    case 'set_source_scope_pref':
      return row('public', `${A}SourceScope${a.publicationPref === 'boost' ? 'Boost' : 'Deprioritize'}`, a.label);
    case 'add_suppression':
      return row('block', `${A}Suppress`, a.suppressionPattern);
    case 'retire_suppression':
      return row('close', `${A}RetireSuppression`, a.pattern);
    case 'set_high_priority':
      return row('star', `${A}${a.highPriority ? 'PinTopic' : 'UnpinTopic'}`, a.topicText);
    case 'set_fact_places':
      return row('place', `${A}SetFactPlaces`, a.label);
    case 'retire_topic':
      return row('do-not-disturb-on', `${A}RetireTopic`, a.topicText);
    case 'run_calibration':
      return row('refresh', 'calibration.actionRecalibrate');
    default:
      return row('edit', 'articleFeedback.proposalTitle');
  }
}

function Proposal({ card, tools }: { card: Card<'proposal'>; tools: CardTools }) {
  const { working, run } = useWorking();
  const [option, setOption] = useState(0);
  const undo = useUndo(card.undo);
  const undoButton = card.undo && !undo.undone && (
    <Button variant="text" size="sm" busy={undo.working} onClick={undo.undo}>
      {t('topicPlan.undo')}
    </Button>
  );
  if (card.status === 'cancelled') return <Settled line={t('articleFeedback.proposalCancelled')} />;
  if (card.status === 'expired') return <Settled line={t('articleFeedback.proposalExpired')} />;
  if (card.status === 'applied')
    return (
      <Settled line={t(undo.undone ? 'floatingChat.changeUndone' : 'articleFeedback.proposalApplied')} detail={undo.failed}>
        {undoButton}
      </Settled>
    );
  const actions = card.actions as Action[];
  // A report alone has nothing a pod can apply; beside other changes, those are applied.
  const report = actions.every((a) => a.type === 'submit_feature_request');
  const answer = (choice: 'apply' | 'cancel') => void run(choice, () => tools.act({ card: card.id, type: 'proposal', choice, ...(choice === 'apply' && card.chooseOne && { option }) }));
  return (
    <Box icon="auto-awesome" title={t('articleFeedback.proposalTitle')} working={!!working}>
      <p className="text-body break-words">{card.explanation}</p>
      {card.chooseOne && <p className="text-small text-ink-2">{t('articleFeedback.chooseOneHint')}</p>}
      <ul className="flex flex-col gap-2">
        {actions.map((a, i) => {
          const r = actionRow(a);
          const Row = card.chooseOne ? 'label' : 'div';
          return (
            <li key={i}>
              <Row className={cn('flex items-start gap-3 rounded-chip border border-line px-3 py-2', card.chooseOne && 'cursor-pointer hover:border-ink-3')}>
                {card.chooseOne && <input type="radio" name={card.id} checked={option === i} onChange={() => setOption(i)} className="mt-1 size-4 shrink-0 accent-ink" />}
                <Icon name={r.icon} size={18} className="mt-0.5 shrink-0 text-ink-2" />
                <span className="min-w-0 flex-1 break-words">
                  {r.key === 'web.chat.reportBug' ? (
                    <a href={REPORT_URL} target="_blank" rel="noopener noreferrer" className="block text-small font-semibold underline">
                      {t(r.key)}
                    </a>
                  ) : (
                    <span className="block text-small font-semibold">{t(r.key)}</span>
                  )}
                  {r.detail && <span className="block text-body">{r.detail}</span>}
                </span>
              </Row>
            </li>
          );
        })}
      </ul>
      {card.expectedEffects && (
        <p className="text-small text-ink-2">
          {t('articleFeedback.expectedEffects')}: {card.expectedEffects}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="text" busy={working === 'cancel'} onClick={() => answer('cancel')}>
          {t('articleFeedback.proposalCancel')}
        </Button>
        {!report && (
          <Button busy={working === 'apply'} onClick={() => answer('apply')}>
            {t('articleFeedback.proposalConfirm')}
          </Button>
        )}
      </div>
    </Box>
  );
}

/** An applied change that was agreed in words has nothing to say but Undo. */
function UndoOnly({ card }: { card: Card<'proposal'> }) {
  const undo = useUndo(card.undo);
  if (undo.undone) return <Settled line={t('floatingChat.changeUndone')} />;
  if (undo.failed) return <Settled line={undo.failed} />;
  return card.undo ? (
    <Button variant="outline" size="sm" className="self-start" busy={undo.working} onClick={undo.undo}>
      {t('topicPlan.undo')}
    </Button>
  ) : null;
}

/** What one tap on a bulk button does to one card: the reading and the days picked on it. */
export const bulkAction = (what: 'save' | 'keep' | 'skip', c: Pick<Card<'facts'>, 'id' | 'replaces'>, option: number, days: FactDays): ChatAction =>
  what === 'skip' ? { card: c.id, type: 'skipFacts' } : { card: c.id, type: 'saveFacts', option, ...(what === 'keep' && c.replaces && { keepBoth: true }), ...days };

/** With two or more readings waiting under one message, one tap answers them all. */
function Bulk({ cards, tools, root, days }: { cards: Card<'facts'>[]; tools: CardTools; root: () => HTMLElement | null; days: (id: string) => FactDays }) {
  const { working, run } = useWorking();
  const replaces = cards.some((c) => c.replaces);
  const all = (what: 'save' | 'keep' | 'skip') =>
    void run(what, async () => {
      // The picks are read before the first answer redraws the cards.
      const picks = cards.map((c) => pickedIn(root()?.querySelector(`[data-fact-card="${CSS.escape(c.id)}"]`) ?? null));
      for (const [i, c] of cards.entries()) {
        const refused = await tools.act(bulkAction(what, c, picks[i]!, days(c.id)));
        if (refused) return;
      }
    });
  return (
    <fieldset disabled={!!working} aria-busy={!!working || undefined} className="flex flex-wrap gap-2">
      <Button size="sm" busy={working === 'save'} onClick={() => all('save')}>
        {t(replaces ? 'factChoice.replaceAll' : 'factChoice.addAll', { count: cards.length })}
      </Button>
      {replaces && (
        <Button size="sm" variant="outline" busy={working === 'keep'} onClick={() => all('keep')}>
          {t('factChoice.keepAll')}
        </Button>
      )}
      <Button size="sm" variant="text" busy={working === 'skip'} onClick={() => all('skip')}>
        {t('factChoice.skipAll')}
      </Button>
    </fieldset>
  );
}

/** The cards of one message, in order. */
export function Cards({ cards, tools }: { cards: ChatCardView[]; tools: CardTools }): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  const days = useRef(new Map<string, FactDays>());
  if (!cards.length) return null;
  const waiting = cards.filter((c): c is Card<'facts'> => c.kind === 'facts' && c.status === 'pending' && !c.stale);
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-2">
      {cards.map((card) => {
        switch (card.kind) {
          case 'choice':
            return <Choice key={card.id} card={card} tools={tools} />;
          case 'facts':
            return <Facts key={card.id} card={card} tools={tools} onDays={(d) => void days.current.set(card.id, d)} />;
          case 'factChange':
            return <Settled key={card.id} line={t(CHANGED[card.action])} detail={card.statements.join(', ')} />;
          case 'delete':
            return <Delete key={card.id} card={card} tools={tools} />;
          case 'follow':
            return <Follow key={card.id} card={card} tools={tools} />;
          case 'proposal':
            return !card.explanation && !card.actions.length ? <UndoOnly key={card.id} card={card} /> : <Proposal key={card.id} card={card} tools={tools} />;
        }
      })}
      {waiting.length > 1 && <Bulk cards={waiting} tools={tools} root={() => root.current} days={(id) => days.current.get(id)} />}
    </div>
  );
}
