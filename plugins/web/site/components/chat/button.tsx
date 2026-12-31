'use client';

// The floating Mera button: on every page, in the corner the reader dragged it to. It is still at rest
// (one sweep on arriving at a tab), grows while Mera works, and says when an answer waits.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { useCalm } from '@/components/motion/use-runs';
import { useApi, useConnection } from '@/components/session';
import { Menu, MenuItem } from '@/components/ui/menu';
import { PAGE_AREA } from '@/components/ui/sheet';
import { tabOf, useAddress } from '@/lib/address';
import { useRead, type Reads } from '@/lib/api';
import { lastRequest, openChat, takeRefocus, takeView, useAnswerReady, useChatStream, useChatView } from '@/lib/chat';
import { chatAt } from '@/lib/chat-pages';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { cn } from '@/lib/utils';

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const CORNER_KEY = 'mera-button-corner';
const LOOK_KEY = 'mera-button-look';
const SIZE = 62;
/** The logo at work; at rest it is drawn at this size and scaled to 38. */
const LOGO = 52;
const DRAG_PX = 8;
const SWEEP_MS = 4000;

const MOVES: [Corner, string][] = [
  ['tl', 'meraButton.moveTopLeft'],
  ['tr', 'meraButton.moveTopRight'],
  ['bl', 'meraButton.moveBottomLeft'],
  ['br', 'meraButton.moveBottomRight'],
];
// The top ones stand under the pane's header, so they cover none of its buttons.
const PLACE: Record<Corner, string> = {
  tl: 'top-18 left-6 max-md:left-4',
  tr: 'top-18 right-6 max-md:right-4',
  bl: 'bottom-6 left-6 max-md:left-4 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]',
  br: 'right-6 bottom-6 max-md:right-4 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]',
};

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const storedCorner = (): Corner => {
  const c = read(CORNER_KEY);
  return c === 'tl' || c === 'tr' || c === 'bl' ? c : 'br';
};

/** Settings > Display writes the look and sends a `storage` event; with none the disc follows the theme. */
const onStorage = (fn: () => void) => {
  window.addEventListener('storage', fn);
  return () => window.removeEventListener('storage', fn);
};
const useLook = () =>
  useSyncExternalStore(
    onStorage,
    () => read(LOOK_KEY),
    () => null,
  );
const LOOKS: Record<string, { style: CSSProperties; edge: string }> = {
  light: { style: { background: '#cccccc', color: '#1f1f1f' }, edge: '[[data-theme=light]_&]:shadow-[0_3px_6px_rgb(0_0_0/0.18)]' },
  dark: { style: { background: '#1e1e1e', color: '#eeeef2' }, edge: 'dark:border dark:border-line' },
};
const THEMED = { style: { background: 'var(--ink)', color: 'var(--base)' }, edge: '' };

/** Under 768 px: out of the way while the reader scrolls down a pane. */
function useScrolledAway(on: boolean, path: string) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    const area = document.getElementById(PAGE_AREA);
    if (!on || !area) return;
    const tops = new WeakMap<Element, number>();
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      const was = tops.get(el);
      tops.set(el, el.scrollTop);
      if (was === undefined) return;
      const moved = el.scrollTop - was;
      if (moved > 4 && el.scrollTop > 56) setAway(true);
      else if (moved < -4) setAway(false);
    };
    area.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => area.removeEventListener('scroll', onScroll, { capture: true });
  }, [on, path]);
  return away;
}

/** True while the shown pane goes on below the screen, so a row may stand under the button. */
function useMoreBelow(on: boolean) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const area = document.getElementById(PAGE_AREA);
    if (!on || !area) return setMore(false);
    const look = () => {
      const pane = area.querySelector('[data-shown] [data-pane-scroller]');
      setMore(!!pane && pane.scrollHeight - pane.clientHeight - pane.scrollTop > 8);
    };
    look();
    // Rows arrive after the page does, and a choice brings another pane.
    const seen = new MutationObserver(look);
    seen.observe(area, { childList: true, subtree: true, attributeFilter: ['data-shown'] });
    area.addEventListener('scroll', look, { capture: true, passive: true });
    return () => {
      seen.disconnect();
      area.removeEventListener('scroll', look, { capture: true });
    };
  }, [on]);
  return more;
}

export function MeraButton(): ReactNode {
  const { path, get } = useAddress();
  const connection = useConnection();
  const phone = useLayout().phone;
  const calm = useCalm();
  const api = useApi();
  const view = useChatView();
  const busy = !!view?.busy;
  const ready = useAnswerReady() && !busy;
  useChatStream(busy);
  // A page reloaded while Mera works says so too.
  useEffect(() => {
    if (!view) void api<Reads['/api/chat/']>('/api/chat/').then(
        // A panel opened since has its own view on the way.
        (v) => !lastRequest() && takeView(v),
        () => undefined,
      );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Whether the pod answers: asked again on each tab, and every few seconds while it does not.
  const status = useRead<Reads['/api/status/']>(connection.kind === 'ready' ? '/api/status/' : null, { live: true });
  const down = connection.kind !== 'ready' || !!status.error;
  const { reload } = status;
  useEffect(() => {
    if (!status.error) return;
    const timer = setInterval(() => void reload(), 5000);
    return () => clearInterval(timer);
  }, [status.error, reload]);

  const tab = tabOf(path);
  const [sweeping, setSweeping] = useState(true);
  const [pointed, setPointed] = useState(0);
  useEffect(() => {
    setSweeping(true);
    const timer = setTimeout(() => setSweeping(false), SWEEP_MS);
    return () => clearTimeout(timer);
  }, [tab, pointed]);
  useEffect(() => void (tab && void reload()), [tab, reload]);
  const sweep = () => !sweeping && setPointed((n) => n + 1);

  const look = LOOKS[useLook() ?? ''] ?? THEMED;
  const away = useScrolledAway(phone, path);
  // Under 768 px a long Settings page has a switch or a value at the end of each row: the button stands half off the edge.
  const tucked = useMoreBelow(phone && path === '/settings/');

  const [corner, setCorner] = useState<Corner>('br');
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const from = useRef<DOMRect | null>(null);
  const dragged = useRef(false);
  useEffect(() => setCorner(storedCorner()), []);
  // Back from the panel.
  useEffect(() => {
    if (takeRefocus()) button.current?.focus({ preventScroll: true });
  }, []);
  // The glide from where it was let go to its corner.
  useLayoutEffect(() => {
    const was = from.current;
    const el = button.current;
    from.current = null;
    if (!was || !el || calm) return;
    const now = el.getBoundingClientRect();
    el.animate?.([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, [corner, drag, calm]);

  const move = (to: Corner) => {
    // Only a move that redraws glides.
    if (to !== corner || drag) from.current = button.current?.getBoundingClientRect() ?? null;
    setCorner(to);
    try {
      localStorage.setItem(CORNER_KEY, to);
    } catch {
      // Storage can be blocked: the corner holds for this page.
    }
  };

  // Changing the news server is one task with its own bar at the bottom edge.
  if (path === '/settings/' && get('page') === 'source') return null;

  const label = busy ? t('meraButton.working') : ready ? t('meraButton.answerReady') : t('web.chat.ask');
  return (
    <>
      <button
        ref={button}
        type="button"
        // A pane with a bar of its own keeps its room under it while this stands on the page (panes.tsx).
        data-mera
        aria-label={label}
        disabled={down}
        onPointerEnter={sweep}
        onFocus={sweep}
        onClick={() => {
          if (dragged.current) return void (dragged.current = false);
          // A turn that runs or waits is opened where it was asked.
          openChat(((busy || ready) && lastRequest()) || chatAt(path, get));
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'F10' || !e.shiftKey) return;
          e.preventDefault();
          setMenu(e.currentTarget);
        }}
        onPointerDown={(e) => {
          dragged.current = false;
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p) return;
          const x = e.clientX - p.x;
          const y = e.clientY - p.y;
          if (!p.moved && Math.hypot(x, y) <= DRAG_PX) return;
          p.moved = true;
          setDrag({ x, y });
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          const area = document.getElementById(PAGE_AREA)?.getBoundingClientRect();
          if (!p?.moved || !area) return;
          // The click that follows a drag must not open the chat.
          dragged.current = true;
          const to: Corner = `${e.clientY < area.top + area.height / 2 ? 't' : 'b'}${e.clientX < area.left + area.width / 2 ? 'l' : 'r'}`;
          move(to);
          setDrag(null);
        }}
        onPointerCancel={() => {
          press.current = null;
          setDrag(null);
        }}
        style={{ ...look.style, width: SIZE, height: SIZE, ...(drag && { translate: `${drag.x}px ${drag.y}px` }) }}
        className={cn(
          'm absolute z-20 flex cursor-pointer touch-none items-center justify-center rounded-full select-none disabled:cursor-default disabled:opacity-45 [&_.mm-pt]:[fill:currentColor]',
          'transition-[scale,opacity,translate] duration-80 active:scale-96 [[data-motion=off]_&]:transition-none',
          PLACE[corner],
          look.edge,
          // 26 px of it stays in the page's margin; the keyboard brings it back whole.
          tucked && (corner.endsWith('r') ? 'translate-x-[52px] focus-visible:translate-x-0' : '-translate-x-[52px] focus-visible:translate-x-0'),
          drag && 'cursor-grabbing transition-none',
          away && 'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100',
        )}
      >
        <span className="pointer-events-none flex transition-transform duration-180 [[data-motion=off]_&]:transition-none" style={{ transform: busy ? 'none' : `scale(${38 / LOGO})` }}>
          <MeraMark size={LOGO} state={busy ? 'work' : sweeping ? 'here' : 'still'} />
        </span>
      </button>
      <span role="status" className="sr-only">
        {ready ? t('meraButton.answerReady') : ''}
      </span>
      {menu && (
        <Menu label={t('web.chat.ask')} at={menu} onClose={() => setMenu(null)}>
          {MOVES.map(([to, key]) => (
            <MenuItem key={to} label={t(key)} checked={to === corner} onClick={() => move(to)} />
          ))}
        </Menu>
      )}
    </>
  );
}
