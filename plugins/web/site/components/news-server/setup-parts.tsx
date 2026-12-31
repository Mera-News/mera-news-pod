'use client';

// Parts the screens of choosing and setting up a news server share.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const SELF_HOST = 'https://github.com/Mera-News/mera-news-data-server/blob/main/docs/self-host.md';

export const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));

/** Set in Settings: there the pane's header carries each screen's title and the way back. */
export const InSettings = createContext<((title: string) => void) | null>(null);
/** A screen with little on it stands in the middle of a wide window, its buttons right under it. */
const Short = createContext(false);

/** One screen: a column of `width`, centred outside Settings, its title first and focused. */
export function Screen({ title, width, short, children }: { title: string; width: string; short?: boolean; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const report = useContext(InSettings);
  useEffect(() => report?.(title), [report, title]);
  const middle = !!short && !report;
  return (
    <Short.Provider value={middle}>
      <div className="@container flex w-full flex-1 flex-col px-4 md:px-5">
        <div className={cn('flex w-full flex-1 flex-col gap-5 pt-6', !report && 'mx-auto', middle && 'md:justify-center md:pb-[12vh]', width)}>
          {title && !report && (
            <h2 ref={heading} tabIndex={-1} className="text-page text-balance outline-none">
              {title}
            </h2>
          )}
          {children}
        </div>
      </div>
    </Short.Provider>
  );
}

/** The way back under a screen, in Settings only: the first run has one arrow at the top. */
export function Back({ onClick }: { onClick: () => void }) {
  return useContext(InSettings) ? (
    <Button variant="text" onClick={onClick}>
      {t('common.back')}
    </Button>
  ) : null;
}

/**
 * The buttons stay at the bottom edge; `start` stands apart, at the other end. On a page with no Mera button, `data-bar`
 * takes away the room a pane keeps under its last line (shell/panes); the shadow hides what scrolls by once the phone's tab bar folds.
 */
export function Footer({ start, above, children }: { start?: ReactNode; above?: ReactNode; children?: ReactNode }) {
  const short = useContext(Short);
  return (
    <div data-bar className={cn('sticky bottom-0 z-10 mt-auto flex flex-col gap-2 bg-base py-3 shadow-[0_48px_0_var(--color-base),0_96px_0_var(--color-base)]', short && 'md:static md:mt-6 md:shadow-none')}>
      {above}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {start && <div className="me-auto">{start}</div>}
        {children}
      </div>
    </div>
  );
}

export function Problem({ error, message }: { error?: ApiError | null; message?: string | null }) {
  const text = message ?? error?.message;
  if (!text) return null;
  return (
    <p role="alert" className="text-small text-negative">
      {text} {!message && <span className="text-ink-2">{error?.next}</span>}
    </p>
  );
}

export function ExtLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('inline-flex items-center gap-1 text-info hover:underline', className)}>
      {children}
      <Icon name="open-in-new" size={16} />
    </a>
  );
}

/** A secret, hidden until asked. */
export function SecretField({ id, value, onChange, readOnly, onEnter }: { id: string; value: string; onChange: (v: string) => void; readOnly?: boolean; onEnter?: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        type={shown ? 'text' : 'password'}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value.trim())}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
      />
      <Button variant="outline" size="sm" aria-pressed={shown} aria-controls={id} onClick={() => setShown(!shown)}>
        {t('web.newsServer.key.show')}
      </Button>
    </div>
  );
}
