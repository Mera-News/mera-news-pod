'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useConnection } from '@/components/session';
import { chatOpenFor } from '@/lib/mera-pages';
import { openChat, useChatRequest } from '@/lib/chat';
import { cn } from '@/lib/utils';

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const KEY = 'mera-button-corner';
const SIZE = 56;
const MARGIN = 16;

const readCorner = (): Corner => {
  try {
    const c = localStorage.getItem(KEY);
    if (c === 'tl' || c === 'tr' || c === 'bl' || c === 'br') return c;
  } catch {
    // Storage can be blocked; the corner then lasts until the page is left.
  }
  return 'br';
};

const place: Record<Corner, string> = {
  tl: 'left-4 top-20',
  tr: 'right-4 top-20',
  // On a phone the tab bar sits at the bottom.
  bl: 'left-4 bottom-4 max-md:bottom-[calc(env(safe-area-inset-bottom)+100px)]',
  br: 'right-4 bottom-4 max-md:bottom-[calc(env(safe-area-inset-bottom)+100px)]',
};

/** The floating button that opens the chat with Mera for the page it is on. Drag it to another corner. */
export function MeraButton() {
  const c = useConnection();
  const path = usePathname();
  const chatOpen = useChatRequest() !== null;
  const [corner, setCorner] = useState<Corner>('br');
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => setCorner(readCorner()), []);

  if (c.kind !== 'ready' || !c.status.ai || chatOpen || path.startsWith('/start/')) return null;

  const style: CSSProperties | undefined = drag ? { left: drag.x, top: drag.y, right: 'auto', bottom: 'auto' } : undefined;
  return (
    <button
      type="button"
      aria-label="Chat with Mera"
      style={{ ...style, width: SIZE, height: SIZE, touchAction: 'none' }}
      className={cn('fixed z-30 overflow-hidden rounded-full border bg-card shadow-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', !drag && place[corner], drag && 'cursor-grabbing')}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
        s.moved = true;
        setDrag({ x: e.clientX - SIZE / 2, y: e.clientY - SIZE / 2 });
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (!s?.moved) return;
        const next: Corner = `${e.clientY < innerHeight / 2 ? 't' : 'b'}${e.clientX < innerWidth / 2 ? 'l' : 'r'}`;
        setCorner(next);
        setDrag(null);
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // See readCorner.
        }
        // The click that follows a drag must not open the chat.
        const stop = (ev: Event) => ev.stopImmediatePropagation();
        const el = e.currentTarget;
        el.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 0);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
      onClick={() => openChat(chatOpenFor(location.pathname, location.search))}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
      <img src="/mark.png" alt="" draggable={false} className="size-full object-cover" />
    </button>
  );
}
