'use client';

// "I want to follow ___": the app's Follow a story sheet, its article sheet (`article`) and its trending
// sheet (`preset`). Only Done keeps a story this step followed: any other way out unfollows it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAiCase } from '@/components/feed/ai-case';
import { FollowMark } from '@/components/glyphs/action-marks';
import { StateGlyph } from '@/components/glyphs/state-glyph';
import { KeepChoice } from '@/components/stories/keep-choice';
import { asksFor, followable, followRows, isShort, MAX_FOLLOW, type FollowRow } from '@/components/stories/logic';
import { BlankSentence } from '@/components/ui/blank-field';
import { Button } from '@/components/ui/button';
import { useRead, useWrite, type ArticleView, type OnboardingGroup, type Reads, type StoryIdea, type Writes } from '@/lib/api';
import { headline, secureUrl } from '@/lib/article';
import { age } from '@/lib/format';
import { t, tx } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { toast } from '@/lib/toast';

export interface FollowStepProps {
  host: 'pane' | 'dialog';
  article?: ArticleView;
  /** A story picked outside the step (a Trending now row): followed as it opens. */
  preset?: StoryIdea;
  onClose: () => void;
  onFollowed: (id: string) => void;
}

// Stories the reader went to from the step itself: leaving for one keeps it.
const kept = new Set<string>();
export const keepFollow = (id: string) => void kept.add(id);

/** The pod's limits: typed words, and the headline of an article. */
const cut = (s: string, from?: string) => s.slice(0, from ? 500 : MAX_FOLLOW).trim();

export function FollowStep({ host, article, preset, onClose, onFollowed }: FollowStepProps): ReactNode {
  const post = useWrite();
  const setup = useSetup().on;
  // Only an AI service makes a followed story grow.
  const grows = useAiCase() === 'ai';
  const [free, setFree] = useState(!article);
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<StoryIdea | null>(preset ?? null);
  const [result, setResult] = useState<{ id: string; state: 'followed' | 'already' } | null>(null);
  const [fetched, setFetched] = useState(false);
  const made = useRef<string | null>(null);
  const alive = useRef(true);
  const root = useRef<HTMLDivElement>(null);
  const field = () => root.current?.querySelector('textarea')?.focus();

  // Beside the list nothing else takes the focus; a dialog gives it to the field itself.
  useEffect(() => void (host === 'pane' && requestAnimationFrame(field)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const unfollow = (id: string) => void post('/api/followed/unfollow/', { id }).catch(() => toast({ tone: 'error', title: t('errors.somethingWentWrong'), body: t('trackedStories.deleteFailed') }));
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (made.current && !kept.has(made.current)) unfollow(made.current);
      made.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // `own`: the reader's words or the publisher's headline, so no title of Mera's is sent.
  const follow = async (idea: StoryIdea & { fromMera?: boolean }, from?: string) => {
    const own = idea.fromMera === false;
    setChosen(idea);
    setResult(null);
    setFetched(false);
    try {
      const r = await post<Writes['/api/followed/follow/'][1]>('/api/followed/follow/', { text: cut(idea.search, from), ...(!own && { label: cut(idea.label, from) }), ...(from && { fromArticleId: from }) });
      // Closed while it saved: the late follow is undone.
      if (!alive.current) return void (r.state === 'followed' && unfollow(r.id));
      // Setup has no following page: a saved pick closes the step.
      if (setup) return onFollowed(r.id);
      if (r.state === 'followed') made.current = r.id;
      setResult(r);
    } catch {
      toast({ tone: 'error', title: t('onboarding.v2.follow.saveFailed') });
      if (!alive.current) return;
      if (preset) onClose();
      else setChosen(null);
    }
  };
  const started = useRef(false);
  useEffect(() => {
    if (!preset || started.current) return;
    started.current = true;
    void follow(preset);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = () => {
    if (made.current) unfollow(made.current);
    made.current = null;
    if (preset) return onClose();
    setChosen(null);
    setResult(null);
  };
  const done = () => {
    if (result?.state !== 'followed') return onClose();
    made.current = null;
    onFollowed(result.id);
  };

  let body: ReactNode;
  if (chosen && !result) body = <Fetching />;
  else if (chosen && result) {
    const ready = result.state === 'already' || fetched;
    body = (
      <>
        {result.state === 'already' ? (
          <Already id={result.id} fallback={chosen.label} grows={grows} onOpen={onFollowed} />
        ) : (
          <>
            <div className="flex items-start gap-2">
              <FollowMark following play className="mt-2.5 size-[24px] shrink-0 text-ink-2" />
              <h3 ref={focusOnce} tabIndex={-1} className="min-w-0 flex-1 text-sentence text-pretty outline-none">
                {t('sheets.following', { story: chosen.label })}
              </h3>
            </div>
            <News storyId={result.id} grows={grows} onSettled={() => setFetched(true)} />
          </>
        )}
        {ready && (
          <div className="sticky bottom-0 flex flex-col gap-3 bg-base py-3">
            {result.state === 'followed' && <KeepChoice storyId={result.id} />}
            <div className="flex flex-wrap justify-end gap-2">
              {result.state === 'followed' && (
                <Button variant="text" onClick={cancel}>
                  {t('trackedStories.stopFollowing')}
                </Button>
              )}
              <Button onClick={done}>{t('common.done')}</Button>
            </div>
          </div>
        )}
      </>
    );
  } else if (article && !free)
    body = (
      <ArticleChoice
        article={article}
        onPick={(idea) => void follow(idea, article.id)}
        onElse={() => {
          setFree(true);
          requestAnimationFrame(field);
        }}
      />
    );
  else body = <Typed typed={typed} lit={setup} grows={grows} onType={setTyped} onPick={(idea) => void follow(idea)} />;

  return (
    <div ref={root} className="flex w-full max-w-[720px] flex-col gap-4.5">
      {body}
      {!grows && <p className="text-body text-ink-2">{t('web.stories.needsAi')}</p>}
    </div>
  );
}

const focusOnce = (el: HTMLHeadingElement | null) => el?.focus({ preventScroll: true });

function Fetching() {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-12 text-body font-semibold text-ink-2">
      <StateGlyph kind="tray" size={56} moving />
      {t('onboarding.v2.news.fetching')}
    </div>
  );
}

/** A story already followed: its name opens it. */
function Already({ id, fallback, grows, onOpen }: { id: string; fallback: string; grows: boolean; onOpen(id: string): void }) {
  const list = useRead<Reads['/api/followed/']>('/api/followed/');
  const name = list.data?.stories.find((s) => s.id === id)?.title ?? fallback;
  return (
    <div className="flex flex-col gap-3">
      <h3 ref={focusOnce} tabIndex={-1} className="text-sentence text-pretty outline-none">
        {tx('sheets.alreadyFollowingIn', { name }, {
          story: (text) => (
            <button type="button" onClick={() => onOpen(id)} className="cursor-pointer text-start underline">
              {text}
            </button>
          ),
        })}
      </h3>
      {grows && <p className="text-title font-normal text-ink-2">{t('sheets.alreadyFollowingLine')}</p>}
    </div>
  );
}

/** A story's card that does nothing: a headline, who and when. */
function Still({ title, publisher, at, image }: { title: string; publisher: string; at: string | null; image?: string | null }) {
  return (
    <div className="flex items-start gap-3 rounded-card border border-line bg-surface p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-caption text-ink-3">{[publisher, age(at)].filter(Boolean).join(' · ')}</p>
        <p dir="auto" className="line-clamp-3 text-body font-semibold">
          {title}
        </p>
      </div>
      {secureUrl(image ?? null) && <img src={image!} alt="" referrerPolicy="no-referrer" className="article-image size-20 shrink-0 rounded-group object-cover" />}
    </div>
  );
}

/** The new story's first headlines. */
function News({ storyId, grows, onSettled }: { storyId: string; grows: boolean; onSettled(): void }) {
  // Asked once: it searches the news server.
  const { data, error } = useRead<{ groups: OnboardingGroup[] }>('/api/onboarding/news/');
  const settled = !!(data || error);
  useEffect(() => {
    if (settled) onSettled();
  }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!settled) return <Fetching />;
  const cards = data?.groups.find((g) => g.kind === 'follow' && g.storyId === storyId)?.cards ?? [];
  if (!cards.length) return grows ? <p className="py-6 text-body text-ink-2">{t('onboarding.v2.news.watchingStory')}</p> : null;
  return (
    <div className="flex flex-col gap-2">
      {cards.map((c) => (
        <Still key={c.key} title={c.titleEn || c.title} publisher={c.publisher} at={c.publishedAt} image={c.image} />
      ))}
      {grows && <p className="pt-1 text-body text-ink-3">{t('onboarding.v2.news.moreInFeed')}</p>}
    </div>
  );
}

function PickList({ line, lineHidden, rows, loading, onPick }: { line?: string; lineHidden?: boolean; rows: FollowRow[]; loading: boolean; onPick(row: FollowRow): void }) {
  return (
    <div>
      {line && (
        <p aria-hidden={lineHidden || undefined} className={lineHidden ? 'invisible text-small text-ink-3' : 'text-small text-ink-3'}>
          {line}
        </p>
      )}
      {rows.map((r) => (
        <button
          key={`${r.label}\n${r.search}`}
          type="button"
          aria-label={r.fromMera ? `${r.label}, ${t('onboarding.v2.facts.suggestedByMera')}` : r.label}
          onClick={() => onPick(r)}
          className="flex min-h-13 w-full cursor-pointer items-center border-b border-line py-3 text-start text-title font-normal last:border-b-0 hover:bg-surface"
        >
          <span dir="auto">{r.label}</span>
        </button>
      ))}
      {loading && (
        <div role="progressbar" aria-label={t('common.loading')}>
          {['w-11/12', 'w-3/4', 'w-3/5'].map((w) => (
            <div key={w} className="flex min-h-13 items-center border-b border-line">
              <div className={`h-3.5 rounded-full bg-line ${w}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The free blank: suggestions while it is empty, matches once there are words. */
function Typed({ typed, lit, grows, onType, onPick }: { typed: string; lit: boolean; grows: boolean; onType(v: string): void; onPick(row: FollowRow): void }) {
  const text = typed.trim();
  // Return: a short text asks only then; a longer one stops waiting, and a single match follows.
  const [handed, setHanded] = useState<string | null>(null);
  const [asked, setAsked] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(text), 500);
    return () => clearTimeout(timer);
  }, [text]);
  const matching = asksFor(text, handed);
  // POST: the typed words are private.
  const found = useRead<Writes['/api/followed/options/'][1]>(matching && asked === text ? '/api/followed/options/' : null, { body: { text } });
  const answered = !!(found.data || found.error);
  const rows = matching ? followRows(text, found.data?.options ?? []) : [];
  const ideas = useRead<Reads['/api/followed/ideas/']>(text ? null : '/api/followed/ideas/');
  useEffect(() => {
    if (handed !== text || isShort(text) || !answered || rows.length !== 1) return;
    setHanded(null);
    onPick(rows[0]!);
  });
  return (
    <>
      <BlankSentence
        lit={lit && !text}
        sentence={t('onboarding.v2.follow.sentence')}
        name={t('onboarding.v2.follow.field')}
        value={typed}
        max={MAX_FOLLOW}
        canDone={followable(text)}
        onChange={(v) => {
          onType(v);
          setHanded(null);
        }}
        onDone={() => {
          setAsked(text);
          setHanded(text);
        }}
      />
      {!text && (
        <>
          {grows && <p className="text-body text-ink-2">{t('onboarding.v2.follow.hint')}</p>}
          <PickList rows={(ideas.data?.rows ?? []).map((r) => ({ ...r, fromMera: true }))} loading={!ideas.data && !ideas.error} onPick={onPick} />
        </>
      )}
      {matching && <PickList line={t('onboarding.v2.follow.pickOne')} lineHidden={rows.length < 2 && answered} rows={rows} loading={!answered} onPick={onPick} />}
    </>
  );
}

/** An article in the blank, and Mera's versions of its story under it; with none, its headline. */
function ArticleChoice({ article, onPick, onElse }: { article: ArticleView; onPick(row: FollowRow): void; onElse(): void }) {
  const title = headline(article);
  const found = useRead<Writes['/api/followed/options/'][1]>('/api/followed/options/', { body: { text: cut(title, article.id), headline: true } });
  const answered = !!(found.data || found.error);
  const mera = (found.data?.options ?? []).filter((o) => !o.own).map((o) => ({ label: o.label, search: o.search, fromMera: true }));
  return (
    <>
      <p className="text-sentence">{t('onboarding.v2.follow.sentence')}</p>
      <Still title={title} publisher={article.publisher} at={article.publishedAt} image={article.image} />
      <button type="button" onClick={onElse} className="w-full cursor-pointer border-b-2 border-ink-3 py-0.5 text-start text-sentence text-ink-3 hover:border-ink">
        {t('sheets.somethingElse')}
      </button>
      <PickList
        line={t('onboarding.v2.follow.pickOne')}
        rows={!answered ? [] : mera.length ? mera : [{ label: title, search: title, fromMera: false }]}
        loading={!answered}
        onPick={onPick}
      />
    </>
  );
}
