'use client';

import { useEffect, useRef, useState } from 'react';
import { useArticleActions } from '@/components/article/actions';
import { ActionButtons, Shot } from '@/components/article/card';
import { MetaRow } from '@/components/article/meta';
import { Reason } from '@/components/article/reason';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { Spinner } from '@/components/motion/hex-ring';
import { PaneHeader, usePane } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type ApiError, type ArticleReply, type ArticleSurface, type ArticleView, type Reads } from '@/lib/api';
import { appendReferrer, headline, isPick, secureUrl } from '@/lib/article';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { Related } from './related';

/** The tab's own surface, as the marks record it. */
function useSurface(): ArticleSurface {
  const { path, get } = useAddress();
  if (path === '/explore/') return 'explore';
  if (path === '/search/') return 'search';
  if (path === '/library/') return 'saved';
  if (path === '/stories/') return 'story';
  return get('page') === 'profile' ? 'fact' : 'feed';
}

/** `picked`: the address names it. A preview shows unasked and marks nothing. */
export function ReaderArticle({ id, picked, from, onBack }: { id: string; picked: boolean; from: string | null; onBack?: () => void }) {
  const post = useWrite();
  const surface = useSurface();
  const { scroller } = usePane();
  // The one place a story is marked opened, however it was picked: a card, a related row, a link.
  useEffect(() => {
    // The mark is lost when this fails; the article still shows.
    if (picked) void post('/api/article/opened/', { id, surface }).catch(() => {});
  }, [id, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another article in the same pane starts at its top.
  useEffect(() => void scroller.current?.scrollTo(0, 0), [scroller]);
  // Only a picked story is read again on changes, for its reason: a plain one asks the news server each time.
  const [live, setLive] = useState(false);
  const { data, error, reload } = useRead<ArticleReply>(`/api/article/?id=${encodeURIComponent(id)}`, { live });
  useEffect(() => setLive(data?.kind === 'pick'), [data?.kind]);
  // Inside the reader, Back returns to the article this one was opened from.
  const { go } = useAddress();
  const back = from ? () => go({ article: from, from: null }, { replace: true }) : onBack;
  if (data) return <Article data={data} from={from} onBack={back} />;
  return (
    <>
      <PaneHeader onBack={back} />
      {error ? <Failed error={error} onRetry={() => void reload()} /> : <div className="grid place-items-center p-12"><Spinner label={t('web.article.pane')} /></div>}
    </>
  );
}

function Failed({ error, onRetry }: { error: ApiError; onRetry(): void }) {
  const { go } = useAddress();
  const gone = error.code === 'unknown_article';
  // No code: no answer came, and the error says what to do about that.
  const title = gone ? t('articleDetail.articleNotFound') : t('articleDetail.failedToLoad');
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
      <EmptyScene kind={gone ? 'gone' : 'failed'} />
      <p className="text-title text-ink">{title}</p>
      {!gone && (
        <p className="text-body text-ink-2">
          {error.message} {error.next}
        </p>
      )}
      <div className="flex gap-2">
        {!gone && <Button onClick={onRetry}>{t('common.retry')}</Button>}
        <Button variant="outline" onClick={() => go({ article: null, from: null, publication: null, name: null, country: null })}>
          {t('common.goBack')}
        </Button>
      </div>
    </div>
  );
}

function Article({ data, from, onBack }: { data: ArticleReply; from: string | null; onBack?: () => void }) {
  const actions = useArticleActions(data.article, useSurface(), { page: true });
  const a = actions.article;
  const pick = data.kind === 'pick' && isPick(data.article) ? data.article : null;
  const [original, setOriginal] = useState(false);
  const translated = !!a.titleEn && a.titleEn !== a.title;
  // With one pane the list is gone, so focus goes to the new title.
  const title = useRef<HTMLHeadingElement>(null);
  const onePane = useLayout().panes === 1;
  useEffect(() => {
    if (onePane) title.current?.focus({ preventScroll: true });
  }, [onePane]);
  return (
    <>
      <PaneHeader
        onBack={onBack}
        end={
          <div className="flex items-center gap-1">
            <ActionButtons actions={actions} />
          </div>
        }
      />
      <div className="px-4 md:px-5">
        <div className="@container">
          {/* Related coverage stands beside the article from 860 px of pane, else under it. */}
          <div className="mx-auto grid max-w-[720px] items-start gap-8 @min-[860px]:max-w-[1112px] @min-[860px]:grid-cols-[minmax(528px,1fr)_300px]">
            <article className="flex min-w-0 flex-col gap-4">
              {/* The picture's room is kept while it loads, so the title under it never jumps; a picture that fails takes none. */}
              {a.image && (
                <div className="aspect-video max-h-[400px] w-full shrink-0 overflow-hidden rounded-card bg-surface empty:hidden">
                  <Shot src={a.image} className="size-full object-cover" />
                </div>
              )}
              <MetaRow a={a} info />
              <div className="flex flex-col items-start gap-2">
                <h1 ref={title} data-pane-title tabIndex={-1} dir="auto" lang={original ? a.lang : undefined} className="text-article text-pretty text-ink outline-none">
                  {original ? a.title : headline(a)}
                </h1>
                {translated && (
                  <Button variant="outline" size="sm" onClick={() => setOriginal((o) => !o)}>
                    {t(original ? 'clusterDetail.showTranslation' : 'clusterDetail.showOriginal')}
                  </Button>
                )}
              </div>
              <VisitBadge a={a} />
              {pick?.filtered && <p className="text-small text-warning">{t('notInterested.cardExemptLabel', { filter: pick.filtered })}</p>}
              {pick && <Reason note={pick.note} level={pick.level} />}
              <ReadOn a={a} />
            </article>
            <Related id={a.id} moreReports={data.kind === 'pick' ? data.moreReports : NONE} from={from} />
          </div>
        </div>
      </div>
      {actions.element}
    </>
  );
}

const NONE: ArticleView[] = [];

/** "You've visited X N times in the last 30 days", with what that record is. */
function VisitBadge({ a }: { a: ArticleView }) {
  const { go } = useAddress();
  const [told, setTold] = useState(false);
  const { data } = useRead<Reads['/api/article/visits/']>(`/api/article/visits/?id=${encodeURIComponent(a.id)}`);
  if (!data?.count) return null;
  return (
    <div className="text-small text-ink-2">
      <p className="flex items-center gap-2">
        <Icon name="visibility" size={16} className="shrink-0" />
        <span>{t('publicationVisits.badge', { publication: data.publication, count: data.count })}</span>
        <button type="button" aria-expanded={told} aria-label={t('publicationVisits.tooltipA11y')} title={t('publicationVisits.tooltipA11y')} onClick={() => setTold((v) => !v)} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface">
          <Icon name="info-outline" size={16} />
        </button>
      </p>
      {told && (
        <p className="rounded-chip bg-surface p-3">
          {t('web.article.readingHistory')}{' '}
          <button type="button" onClick={() => go({ page: 'activity', view: 'history' }, { path: '/library/' })} className="text-info underline">
            {t('publicationVisits.tooltipLink')}
          </button>
        </p>
      )}
    </div>
  );
}

/** The one way out to the publisher. */
function ReadOn({ a }: { a: ArticleView }) {
  const post = useWrite();
  if (!a.url) return null;
  const url = secureUrl(a.url);
  if (!url) return <p className="text-small text-ink-2">{t('articleDetail.linkUnavailable')}</p>;
  // The mark is lost when this fails; the publisher still opens.
  const visited = () => void post('/api/article/visited/', { id: a.id }).catch(() => {});
  return (
    <a
      href={appendReferrer(url)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={visited}
      onAuxClick={(e) => e.button === 1 && visited()}
      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-positive px-4 py-2 md:w-fit md:self-start md:px-6 text-center text-body font-semibold text-positive hover:bg-surface"
    >
      <Icon name="open-in-new" size={18} className="shrink-0" />
      {a.publisher ? t('articleDetail.readOn', { publication: a.publisher }) : t('articleDetail.readArticle')}
    </a>
  );
}
