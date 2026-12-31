'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { FeedbackMark, SaveMark } from '@/components/glyphs/action-marks';
import { Icon } from '@/components/ui/icon';
import type { ArticleSurface, ArticleView, PickArticle } from '@/lib/api';
import { headline, isPick, secureUrl, spokenLabel } from '@/lib/article';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useArticleActions, type ArticleActions } from './actions';
import type { ExtraRow } from './menu';
import { MetaRow, PublicationName } from './meta';
import { LevelChip, Reason } from './reason';

export interface ArticleCardProps {
  a: PickArticle | ArticleView;
  size: 'large' | 'compact';
  onOpen: () => void;
  /** `preview`: the pane beside shows it, unasked. */
  selected?: boolean | 'preview';
  dimmed?: boolean;
  badge?: 'new';
  reserveNote?: boolean;
  moreReports?: number | null;
  showPublication?: boolean;
  /** "N sources". */
  sources?: number;
  surface: ArticleSurface;
  extraMenu?: ExtraRow[];
}

/** A 20 px mark in a 36 px button. */
export function ActionButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick(anchor: HTMLElement): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={(e) => onClick(e.currentTarget)}
      className="pointer-events-auto relative grid size-9 place-items-center rounded-full text-ink-3 after:absolute after:-inset-1 hover:bg-raised hover:text-ink-2 active:opacity-85"
    >
      {children}
    </button>
  );
}

/** Feedback, bookmark, share, •••: on a large card and on the article page. */
export function ActionButtons({ actions }: { actions: ArticleActions }) {
  const a = actions.article;
  return (
    <>
      <ActionButton label={t(a.feedback ? 'feedbackTree.menu.iconGiven' : 'feedbackTree.menu.iconLabel')} onClick={(el) => actions.openFeedback(el)}>
        <FeedbackMark taken={a.feedback} play={actions.played.feedback} className={a.feedback ? 'text-mark' : ''} />
      </ActionButton>
      <ActionButton label={t(a.saved ? 'notifications.savedInline' : 'savedSuggestions.saveAction')} pressed={!!a.saved} onClick={(el) => actions.bookmark(el)}>
        <SaveMark saved={!!a.saved} play={actions.played.saved} className={a.saved ? 'text-ink' : ''} />
      </ActionButton>
      {secureUrl(a.url) && (
        <ActionButton label={t('articleDetail.share')} onClick={actions.share}>
          <Icon name="ios-share" size={20} />
        </ActionButton>
      )}
      <ActionButton label={t('articleMenu.openA11y')} onClick={(el) => actions.openMenu(el)}>
        <Icon name="more-horiz" size={20} />
      </ActionButton>
    </>
  );
}

/** The publisher's picture: no space until it has decoded, none at all when it fails. */
export function Shot({ src, className }: { src: string | null; className: string }) {
  const [shown, setShown] = useState<{ src: string; ok: boolean } | null>(null);
  const mine = shown?.src === src ? shown : null;
  if (!src || (mine && !mine.ok)) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      // Out of the flow until then, but laid out, so a lazy picture is still fetched.
      className={mine ? cn('article-image', className) : 'absolute size-px opacity-0'}
      onLoad={(e) => {
        const done = () => setShown({ src, ok: true });
        void e.currentTarget.decode().then(done, done);
      }}
      onError={() => setShown({ src, ok: false })}
    />
  );
}

/** The 2 px rule of the row whose article is open, or shown unasked, in the pane beside. */
function Rule({ selected }: { selected?: boolean | 'preview' }) {
  if (!selected) return null;
  return <span aria-hidden className={cn('pointer-events-none absolute inset-y-3 start-0 z-10 w-0.5', selected === 'preview' ? 'bg-ink-3' : 'bg-ink')} />;
}

function MoreReports({ count, className }: { count: number | null | undefined; className?: string }) {
  if (count === null || count === undefined) return null;
  return (
    // Its room stays at 0, so a report that arrives moves nothing.
    <span className={cn('flex items-center gap-1 text-caption text-ink-3', !count && 'invisible', className)}>
      <Icon name="layers" size={16} className="shrink-0" />
      {t('feed.moreReports', { count })}
    </span>
  );
}

const Sources = ({ count }: { count: number | undefined }) => (count ? <span className="text-caption text-ink-3">{t('factCheck.sourcesCount', { count })}</span> : null);

/** The whole thing is one button to the article; what else can be pressed is laid over it, never inside it. */
function Frame({
  className,
  label,
  selected,
  dimmed,
  onOpen,
  onMenu,
  children,
}: {
  className: string;
  label: string;
  selected?: boolean | 'preview';
  dimmed?: boolean;
  onOpen(): void;
  onMenu?: (e: MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <article
      onContextMenu={onMenu}
      className={cn('@container relative isolate has-[>.open:focus-visible]:outline-2 has-[>.open:focus-visible]:outline-solid has-[>.open:focus-visible]:outline-info', className, dimmed && 'opacity-55')}
    >
      <button type="button" className="open absolute inset-0 rounded-[inherit] outline-none" aria-label={label} aria-current={selected === true || undefined} onClick={onOpen} />
      <Rule selected={selected} />
      <div className="pointer-events-none relative">{children}</div>
    </article>
  );
}

const atPointer = (open: ArticleActions['openMenu']) => (e: MouseEvent) => {
  e.preventDefault();
  open({ x: e.clientX, y: e.clientY });
};

const CARD = 'overflow-hidden rounded-card border border-line bg-surface hover:border-ink-3';

function Large(props: ArticleCardProps) {
  const { surface, selected, badge, reserveNote, moreReports, showPublication = true, sources } = props;
  const actions = useArticleActions(props.a, surface, { extra: props.extraMenu });
  const a = { ...props.a, ...actions.article };
  const pick = isPick(a) ? a : null;
  return (
    <>
      <Frame
        className={cn(CARD, selected === true && 'border-ink hover:border-ink')}
        label={spokenLabel(a, { note: true, moreReports, badge })}
        selected={selected}
        dimmed={props.dimmed ?? (surface === 'feed' && a.feedback)}
        onOpen={props.onOpen}
        onMenu={atPointer(actions.openMenu)}
      >
        <Shot src={a.image} className="h-48 w-full object-cover" />
        <div className="flex flex-col gap-2 p-4">
          <MetaRow a={a} badge={badge} chip={showPublication ? undefined : false} />
          <h3 dir="auto" className="text-headline text-pretty text-ink">
            {headline(a)}
          </h3>
          {pick?.filtered && <p className="text-small text-warning">{t('notInterested.cardExemptLabel', { filter: pick.filtered })}</p>}
          {pick && <Reason note={pick.note} level={pick.level} lines={reserveNote ? 2 : undefined} />}
          <div className="flex items-center justify-evenly">
            <ActionButtons actions={actions} />
          </div>
          <Sources count={sources} />
          <MoreReports count={moreReports} className="justify-end" />
        </div>
      </Frame>
      {actions.element}
    </>
  );
}

function Small(props: ArticleCardProps & { framed: boolean; publicationOpens?: boolean; label?: string }) {
  const { surface, selected, badge, moreReports, showPublication = true, publicationOpens = true, sources, label, framed } = props;
  const actions = useArticleActions(props.a, surface, { compact: true, extra: props.extraMenu });
  const a = { ...props.a, ...actions.article };
  const level = isPick(a) ? a.level : null;
  const filtered = isPick(a) ? a.filtered : null;
  const says = (level && showPublication) || !!label || !!sources || typeof moreReports === 'number';
  // As in the app, a search result has no menu.
  const more = surface !== 'search' && (
    <ActionButton label={t('articleMenu.openA11y')} onClick={(el) => actions.openMenu(el)}>
      <Icon name="more-horiz" size={16} />
    </ActionButton>
  );
  // The headline's own line takes the menu when no picture stands there and the foot would say nothing.
  const foot = says || (!!a.image && !!more);
  return (
    <>
      <Frame
        // The third ink turns second on a raised row: it is too faint there.
        className={framed ? cn(CARD, selected === true && 'border-ink hover:border-ink') : cn('border-b border-line last-of-type:border-b-0 hover:bg-raised', selected === true && 'bg-raised [&_.text-ink-3]:text-ink-2')}
        label={spokenLabel(a, { moreReports, badge, label })}
        selected={selected}
        dimmed={props.dimmed ?? (surface === 'feed' && a.feedback)}
        onOpen={props.onOpen}
        onMenu={surface === 'search' ? undefined : atPointer(actions.openMenu)}
      >
        <div className="flex flex-col gap-2 p-3">
          <MetaRow a={a} badge={badge} plain={!publicationOpens} chip={level ? <LevelChip level={level} /> : showPublication ? undefined : false} />
          <div className="flex gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-start gap-2">
                <h3 dir="auto" className="line-clamp-4 min-w-0 flex-1 text-body font-semibold text-pretty text-ink @min-[408px]:line-clamp-3 @min-[408px]:text-title">
                  {headline(a)}
                </h3>
                {!foot && more && <span className="-my-1.5 -me-1.5">{more}</span>}
              </div>
              {filtered && <p className="text-small text-warning">{t('notInterested.cardExemptLabel', { filter: filtered })}</p>}
              {foot && (
                <div className="mt-auto flex min-h-6 items-center justify-between gap-2 text-caption text-ink-3">
                  {/* The publication stands here when the chip took its place above. */}
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                    {level && showPublication && <PublicationName a={a} plain={!publicationOpens} />}
                    {label && <span>{label}</span>}
                    <Sources count={sources} />
                    <MoreReports count={moreReports} />
                  </span>
                  {more && <span className="-my-1.5">{more}</span>}
                </div>
              )}
            </div>
            <Shot src={a.image} className="size-20 shrink-0 rounded-group object-cover @min-[408px]:size-[105px]" />
          </div>
        </div>
      </Frame>
      {actions.element}
    </>
  );
}

export function ArticleCard(props: ArticleCardProps) {
  return props.size === 'large' ? <Large {...props} /> : <Small {...props} framed />;
}

/** The compact card without a frame, a hairline under it: Explore, Search, related, What you opened. */
export function ArticleRow(props: Omit<ArticleCardProps, 'size'> & { publicationOpens?: boolean; /** "Opened", "You came from here". */ label?: string }) {
  return <Small {...props} size="compact" framed={false} />;
}
