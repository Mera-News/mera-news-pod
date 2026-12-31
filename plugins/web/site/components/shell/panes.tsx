'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { PaneIn } from '@/components/motion/pane-in';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { closeChat, useChatRequest } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { cn } from '@/lib/utils';

export interface Level {
  id: string;
  /** The pane's name for a screen reader. */
  label: string;
  node: ReactNode;
  /** Nothing can stand here: it is not drawn, and the level before takes its room. */
  empty?: boolean;
  /** Goes to the parent's address: the back arrow of the first visible pane. */
  parent?: () => void;
}

export interface PanesProps {
  levels: Level[];
  /** The deepest level the address names, from 0. */
  depth: number;
  template?: 'default' | 'explore' | 'feed' | 'menu' | 'settings';
}

/** Which levels stand in `n` panes: the last n that have content, ending at max(depth, n - 1). */
export function visibleLevels(empty: boolean[], depth: number, n: number): number[] {
  const end = Math.max(depth, n - 1);
  return empty.flatMap((e, i) => (e || i > end ? [] : [i])).slice(-n);
}

const TWO = 'clamp(320px,38%,440px) minmax(0,1fr)';
const THREE = 'clamp(320px,24%,340px) clamp(340px,31%,460px) minmax(0,1fr)';
const COLUMNS: Record<NonNullable<PanesProps['template']>, [two: string, three: string]> = {
  default: [TWO, THREE],
  // Explore's list keeps its width when there is nothing for the third pane.
  explore: ['clamp(320px,24%,340px) minmax(0,1fr)', THREE],
  feed: ['clamp(360px,36%,440px) minmax(0,1fr)', 'clamp(360px,36%,440px) minmax(0,1fr)'],
  // Library with its menu beside it: the menu's width stays when there is no third pane.
  menu: ['200px minmax(0,1fr)', '200px clamp(340px,34%,520px) minmax(0,1fr)'],
  settings: ['280px minmax(0,1fr)', '280px clamp(360px,38%,520px) minmax(0,1fr)'],
};

/** `shown`: the levels on screen. `panes`: how many there is room for. */
export function columnsFor(template: NonNullable<PanesProps['template']>, shown: number[], panes: number): string {
  if (shown.length < 2) return 'minmax(0,1fr)';
  if (shown.length === 3) return COLUMNS[template][1];
  // With room for two, Explore is like any page; and Settings' second and third level are a list and its page.
  if ((template === 'explore' && panes < 3) || (template === 'settings' && shown[0] === 1)) return TWO;
  return COLUMNS[template][0];
}

interface Pane {
  index: number;
  last: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  /** The only pane on screen. */
  alone: boolean;
  back?: () => void;
}
const OUTSIDE: Pane = { index: 0, last: true, scroller: { current: null }, alone: false };
const Context = createContext<Pane>(OUTSIDE);

/** Where the caller stands: its level, whether it is the last pane drawn, and the pane's scroller. */
export const usePane = (): { index: number; last: boolean; scroller: RefObject<HTMLElement | null> } => useContext(Context);

function Column({ level, hidden, divided, ...pane }: { level: Level; hidden: boolean; divided: boolean } & Omit<Pane, 'scroller'>) {
  const scroller = useRef<HTMLDivElement>(null);
  const [far, setFar] = useState(false);
  return (
    <section
      aria-label={level.label}
      tabIndex={-1}
      data-shown={!hidden || undefined}
      // A hidden pane stays mounted, off the screen, so its scroll and state live on.
      className={cn('min-h-0 min-w-0 outline-none', hidden ? 'invisible absolute inset-y-0 start-0 w-full -translate-x-[200vw] rtl:translate-x-[200vw]' : 'relative h-full', divided && 'border-s border-line')}
    >
      <PaneIn open={!hidden} className="h-full">
        <div
          ref={scroller}
          data-pane-scroller
          onScroll={(e) => setFar(e.currentTarget.scrollTop > e.currentTarget.clientHeight * 1.5)}
          // Room under the last line: the Mera button and the bottom bar cover nothing, a screen's own bar at the lower
          // edge too. With no Mera button on the page such a bar goes to the edge, over the phone's tab bar only.
          className="flex h-full flex-col overflow-y-auto overscroll-contain pb-24 max-md:pb-34 [main:not(:has([data-mera]))_&]:has-data-bar:pb-0 [main:not(:has([data-mera]))_&]:max-md:has-data-bar:pb-[calc(3.5rem+env(safe-area-inset-bottom))]"
        >
          <Context value={{ ...pane, scroller }}>{level.node}</Context>
        </div>
      </PaneIn>
      {far && (
        <button
          type="button"
          aria-label={t('web.shell.top')}
          onClick={() => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })}
          className="absolute end-7 bottom-25 z-20 max-md:bottom-[calc(9rem+env(safe-area-inset-bottom))] flex size-[50px] cursor-pointer items-center justify-center rounded-full border border-line bg-surface shadow-[0_4px_4px_rgb(0_0_0/0.3)]"
        >
          <Icon name="keyboard-arrow-up" size={24} />
        </button>
      )}
    </section>
  );
}

export function Panes({ levels, depth, template = 'default' }: PanesProps): ReactNode {
  const { panes } = useLayout();
  const shown = visibleLevels(
    levels.map((l) => !!l.empty),
    depth,
    panes,
  );
  const root = useRef<HTMLDivElement>(null);
  const chat = useChatRequest();

  // With one pane the choice takes the whole screen, so focus follows it to the new title.
  const showing = shown.map((i) => levels[i]!.id).join();
  const before = useRef(showing);
  useEffect(() => {
    if (before.current === showing) return;
    before.current = showing;
    if (panes !== 1) return;
    const pane = root.current?.querySelector<HTMLElement>(':scope > [data-shown]');
    (pane?.querySelector<HTMLElement>('[data-pane-title]') ?? pane)?.focus({ preventScroll: true });
  }, [showing, panes]);

  // Escape: a menu and a dialog close themselves first, then the chat, then the deepest open level.
  const up = depth > 0 ? levels[Math.min(depth, levels.length - 1)]?.parent : undefined;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-overlay]')) return;
      if (chat) closeChat();
      else up?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chat, up]);

  return (
    <div ref={root} className="relative grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)] overflow-hidden" style={{ gridTemplateColumns: columnsFor(template, shown, panes) }}>
      {levels.map((level, i) =>
        level.empty ? null : (
          <Column
            key={level.id}
            level={level}
            index={i}
            hidden={!shown.includes(i)}
            divided={shown.indexOf(i) > 0}
            last={shown.at(-1) === i}
            alone={shown.length === 1}
            back={shown[0] === i && i > 0 ? level.parent : undefined}
          />
        ),
      )}
    </div>
  );
}

export interface PaneHeaderProps {
  title?: string;
  /** The full text first, then one line once it has scrolled away. */
  long?: boolean;
  start?: ReactNode;
  end?: ReactNode;
  onBack?: () => void;
}
export function PaneHeader({ title, long, start, end, onBack }: PaneHeaderProps): ReactNode {
  const { back, scroller, alone } = useContext(Context);
  const goBack = onBack ?? back;
  const full = useRef<HTMLHeadingElement>(null);
  const [past, setPast] = useState(false);
  // With no arrow a long title starts beside the buttons, not a line under them.
  const beside = !!(long && end && !goBack && !start);
  const buttons = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    if (!beside || !buttons.current) return;
    const el = buttons.current;
    const seen = new ResizeObserver(() => setRoom(el.offsetWidth));
    setRoom(el.offsetWidth);
    seen.observe(el);
    return () => seen.disconnect();
  }, [beside]);
  useEffect(() => {
    if (!long || !full.current) return;
    const seen = new IntersectionObserver(([e]) => setPast(!e!.isIntersecting), { root: scroller.current, rootMargin: beside ? '-44px 0px 0px 0px' : '-56px 0px 0px 0px' });
    seen.observe(full.current);
    return () => seen.disconnect();
  }, [long, title, scroller, beside]);
  const side = 'px-4 md:px-5';
  const size = alone ? 'text-[1.75rem] leading-[2.375rem] font-bold' : 'text-page';
  return (
    <>
      <header className={cn('sticky top-0 z-10 flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 py-1.5', side, beside && !past ? 'pointer-events-none [&_button]:pointer-events-auto' : 'bg-base')}>
        {goBack && <IconButton icon="arrow-back" label={t('common.back')} onClick={goBack} size={24} className="-ms-1.5 rtl:-scale-x-100" />}
        {start}
        {/* Beside another pane a long name takes more lines next to the buttons. Alone, with buttons at both ends, it takes a line of its own under them. */}
        {title && !long && (
          <h2 data-pane-title tabIndex={-1} className={cn('min-w-0 break-words outline-none', !alone ? 'flex-1 basis-20' : goBack && end && 'order-last basis-full', size)}>
            {title}
          </h2>
        )}
        {long && past && (
          <p aria-hidden className="min-w-0 flex-1 truncate text-body font-semibold">
            {title}
          </p>
        )}
        {end && <div ref={buttons} className="ms-auto flex items-center gap-2">{end}</div>}
      </header>
      {title && long && (
        <h2 ref={full} data-pane-title tabIndex={-1} className={cn('shrink-0 pb-3 text-pretty outline-none', side, size, beside && '-mt-11')}>
          {/* A float, so the lines under the buttons take the whole width. */}
          {beside && <span aria-hidden className="float-end h-9" style={{ width: room + 8 }} />}
          {title}
        </h2>
      )}
    </>
  );
}
