'use client';

// Stories: the followed stories, the picked story's timeline (or the Follow step), and the article.
import { Dialog } from '@base-ui/react/dialog';
import { useEffect, useRef, useState } from 'react';
import { FollowStep, keepFollow } from '@/components/follow/step';
import { ReaderPane } from '@/components/reader/pane';
import { SetupArea } from '@/components/setup/area';
import { PaneHeader, Panes } from '@/components/shell/panes';
import { StoryList, Trending } from '@/components/stories/list';
import { Timeline } from '@/components/stories/timeline';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { IconButton } from '@/components/ui/icon-button';
import { Sheet, theField } from '@/components/ui/sheet';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type Reads, type StoryIdea, type StoryPage } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';

const READER = { article: null, from: null, publication: null, name: null, country: null, pub: null };

/** The item a pane shows unasked: the first, and the same one until it goes away. `null` when none may be shown. */
function usePreview(ids: string[] | null): string | null {
  const [kept, setKept] = useState<string | null>(null);
  if (!ids) return null;
  const next = kept && ids.includes(kept) ? kept : (ids[0] ?? null);
  if (next !== kept) setKept(next);
  return next;
}

export default function StoriesPage() {
  const { get, go } = useAddress();
  const layout = useLayout();
  const setup = useSetup();
  const post = useWrite();
  const list = useRead<Reads['/api/followed/']>('/api/followed/', { live: true });
  const stories = list.data?.stories;
  // In setup the rows do not open, and nothing is shown unasked.
  const story = setup.on ? null : get('story');
  const article = setup.on ? null : get('article');
  const add = get('add') === '1';
  const none = stories?.length === 0;

  // Opening the page puts out the tab's dot.
  useEffect(() => void post('/api/followed/seen/', {}).catch(() => {}), [post]);

  // With nothing followed the Follow step takes the room beside the list, and stays once a follow fills the list.
  const [latched, setLatched] = useState(false);
  const wants = !!none && layout.panes > 1 && !setup.on && !story && !add;
  if (wants && !latched) setLatched(true);
  if (latched && (story || add || setup.on)) setLatched(false);
  const stepOpen = add || latched;
  // Where the step opened; a chat that docks must not move it, or the follow just made would be undone.
  const host = useRef<'pane' | 'dialog' | null>(null);
  if (!stepOpen) host.current = null;
  else host.current ??= add && layout.panes === 1 ? 'dialog' : 'pane';
  const [preset, setPreset] = useState<StoryIdea | null>(null);

  // Setup's follow question opens the step once when nothing is followed.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || setup.step !== 'follow' || !none) return;
    asked.current = true;
    go({ add: '1' }, { replace: true });
  }, [setup.step, none, go]);

  const previewStory = usePreview(stories && layout.panes > 1 && !setup.on && !story && !add && !latched ? stories.map((s) => s.id) : null);
  const shown = story ?? previewStory;
  const page = useRead<StoryPage>(shown ? `/api/followed/story/?id=${encodeURIComponent(shown)}` : null, { live: true });
  const previewArticle = usePreview(page.data && layout.panes === 3 && !article ? page.data.entries.map((e) => e.article.id) : null);

  // Trending is not live: asked when the page opens, and again when what is followed changes.
  const trending = useRead<Reads['/api/followed/trending/']>(stories && !setup.on ? '/api/followed/trending/' : null);
  const followed = stories?.map((s) => s.id).sort().join();
  const before = useRef(followed);
  const again = trending.reload;
  useEffect(() => {
    if (before.current !== undefined && before.current !== followed) void again();
    before.current = followed;
  }, [followed, again]);
  useEffect(() => {
    if (!trending.data || trending.data.settled) return;
    const timer = setTimeout(() => void again(), 5000);
    return () => clearTimeout(timer);
  }, [trending.data, again]);

  const reload = list.reload;
  useEffect(() => {
    const refresh = (e: Event) => {
      if ((e as CustomEvent).detail !== 'stories') return;
      void reload();
      void again();
    };
    window.addEventListener('mera:refresh', refresh);
    return () => window.removeEventListener('mera:refresh', refresh);
  }, [reload, again]);

  const openStep = (idea: StoryIdea | null) => {
    setPreset(idea);
    go({ add: '1', story: null, ...READER });
  };
  const closeStep = () => {
    setPreset(null);
    setLatched(false);
    go({ add: null }, { replace: true });
  };
  const followedStory = (id: string) => {
    setPreset(null);
    setLatched(false);
    go(setup.on ? { add: null } : { add: null, story: id, ...READER }, { replace: true });
  };
  const open = (id: string) => {
    if (setup.blocked('story')) return;
    keepFollow(id);
    go({ story: id, add: null, ...READER });
  };
  const stopped = (id: string) => {
    if (get('story') === id) go({ story: null, ...READER }, { replace: true });
  };

  const step = stepOpen && (
    <SetupArea name="dialog">
      <FollowStep key={preset?.search ?? ''} host={host.current!} preset={preset ?? undefined} onClose={closeStep} onFollowed={followedStory} />
    </SetupArea>
  );
  const inPane = stepOpen && host.current === 'pane';

  const first = (
    <>
      <PaneHeader
        title={t('nav.page.stories')}
        end={
          <SetupArea name="stories.follow">
            <Button variant="outline" size="sm" icon="add" onClick={() => openStep(null)}>
              {t('meraHints.stories.follow')}
            </Button>
          </SetupArea>
        }
      />
      <div className="flex w-full max-w-[720px] flex-1 flex-col px-4 md:px-5">
        <SetupArea name="stories.list">
          {!stories ? (
            list.error ? (
              <Empty scene="failed" title={t('errors.somethingWentWrong')} body={`${list.error.message} ${list.error.next}`} action={<Button onClick={() => void reload()}>{t('common.retry')}</Button>} />
            ) : (
              <RowSkeleton count={4} />
            )
          ) : none ? (
            <Empty
              scene="stories"
              title={t('trackedStories.emptyTitle')}
              className="flex-none"
              action={
                !setup.on && !inPane && (
                  <Button variant="outline" onClick={() => go({ page: 'guides', guide: 'following' }, { path: '/settings/' })}>
                    {t('trackedStories.learnAbout')}
                  </Button>
                )
              }
            />
          ) : (
            <StoryList stories={stories} selected={story} preview={previewStory} onOpen={open} onStopped={stopped} />
          )}
          {stories && !setup.on && <Trending rows={trending.data?.rows ?? []} onFollow={openStep} />}
        </SetupArea>
      </div>
    </>
  );

  const second = inPane ? (
    <>
      <PaneHeader end={add && <IconButton icon="close" label={t('floatingChat.close')} onClick={closeStep} />} />
      <div className="mx-auto w-full max-w-[720px] px-4 md:px-5">{step}</div>
    </>
  ) : shown ? (
    <Timeline
      key={shown}
      id={shown}
      read={page}
      picked={shown === story}
      open={article}
      preview={previewArticle}
      onOpen={(id) => {
        if (setup.blocked('article')) return;
        go({ ...READER, story: shown, article: id, add: null });
      }}
      onArticleGone={() => go(READER, { replace: true })}
      onStopped={() => stopped(shown)}
    />
  ) : null;

  const publication = !setup.on && (get('publication') || get('name'));
  const reading = !!(article || publication);

  return (
    <>
      <Panes
        // The step beside an empty list is not a place one went to: with one pane the list shows.
        depth={reading ? 2 : story || (add && inPane) ? 1 : 0}
        levels={[
          { id: 'stories', label: t('nav.page.stories'), node: first },
          { id: 'story', label: inPane ? t('meraHints.stories.follow') : t('web.stories.storyPane'), node: second, empty: !second, parent: () => go({ story: null, add: null, ...READER }) },
          { id: 'reader', label: t('web.article.pane'), node: <ReaderPane preview={previewArticle ? { id: previewArticle } : null} />, empty: !reading && !previewArticle, parent: () => go(READER) },
        ]}
      />
      {stepOpen && host.current === 'dialog' && (
        <Sheet open onClose={closeStep} initialFocus={theField}>
          <Dialog.Title className="sr-only">{t('meraHints.stories.follow')}</Dialog.Title>
          {step}
        </Sheet>
      )}
    </>
  );
}
