'use client';

// The small shared pieces of the Settings screens.
import { createContext, Fragment, useContext, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { asError } from '@/components/settings/ai-form';
import { ApiError } from '@/components/session';
import { PaneHeader } from '@/components/shell/panes';
import { Icon, type IconName } from '@/components/ui/icon';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { cn } from '@/lib/utils';

/** The pod stopped: a screen stays readable, its controls grey. */
export const Stopped = createContext(false);

export function Screen({ title, end, onBack, children }: { title: string; end?: ReactNode; onBack?: () => void; children: ReactNode }) {
  const stopped = useContext(Stopped);
  const { panes } = useLayout();
  return (
    <>
      <PaneHeader title={title} end={end} onBack={onBack} />
      {/* With one pane the status card is out of sight, so the screen says it too. */}
      {stopped && panes === 1 && <p className="px-4 pb-3 text-body">{t('web.settings.status.offline')}</p>}
      {/* The header stays usable: the way back must not go grey. */}
      <div inert={stopped} className={cn('flex w-full max-w-[680px] flex-col gap-5 px-4 md:px-5', stopped && 'opacity-45')}>
        {children}
      </div>
    </>
  );
}

/** One write at a time, with its failure kept for one line under the control. True when it went through. */
export function useAct() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(asError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** A row that leaves the site, in the look of a `Row`. */
export function ExternalRow({ icon, title, value, href }: { icon?: IconName; title: string; value?: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-12 w-full items-center gap-3 rounded-chip border border-transparent px-3 py-2 text-start hover:border-ink-3 hover:bg-raised">
      {icon && <Icon name={icon} size={20} className="shrink-0 text-ink-2" />}
      <span className="min-w-0 flex-1 text-body">{title}</span>
      {value && <span className="text-body text-ink-2">{value}</span>}
      <Icon name="open-in-new" size={16} className="shrink-0 text-ink-3" />
    </a>
  );
}

/** A choice of one, as pills side by side (`list` false) or as rows. Native radios, so the arrow keys work. */
export function Radios<T extends string | number>({
  label,
  value,
  options,
  onChange,
  list,
  disabled,
  under,
}: {
  label: string;
  value: T | null;
  /** `note`: said at the end of a list's row. */
  options: { value: T; label: string; glyph?: ReactNode; note?: string }[];
  onChange: (value: T) => void;
  list?: boolean;
  disabled?: boolean;
  /** Stands under the chosen row of a list. */
  under?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0 disabled:opacity-45">
      <legend className="sr-only">{label}</legend>
      <div className={list ? 'flex flex-col' : 'flex flex-wrap gap-1.5'}>
        {options.map((o) => (
          <Fragment key={o.value}>
            <label
              className={cn(
                'flex cursor-pointer items-center gap-2 border has-focus-visible:outline-2 has-focus-visible:outline-ink',
                list
                  ? 'min-h-12 rounded-chip border-transparent px-3 text-body hover:border-ink-3 hover:bg-raised'
                  : 'min-h-11 flex-1 basis-24 flex-col justify-center gap-0.5 rounded-group border-line px-3 py-1.5 text-center text-body font-semibold hover:border-ink-3 has-checked:border-ink has-checked:bg-ink has-checked:text-on-accent',
                // Two and two on a phone, never three and one.
                !list && options.length === 4 && 'max-md:basis-[40%]',
              )}
            >
              <input type="radio" className="sr-only" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
              {o.glyph}
              <span className={list ? 'min-w-0 flex-1' : 'min-w-0 break-words'}>{o.label}</span>
              {o.note && <span className="text-small text-ink-2">{o.note}</span>}
              {list && o.value === value && <Icon name="check" size={18} className="shrink-0" />}
            </label>
          {under && o.value === value && <div className="flex min-w-0 flex-col gap-3 px-3 pt-1 pb-3">{under}</div>}
          </Fragment>
        ))}
      </div>
    </fieldset>
  );
}

/** What this browser keeps: the value of one key, redrawn when it changes here or in another tab. */
export function useStored(key: string): string | null {
  return useSyncExternalStore(
    (fn) => {
      window.addEventListener('storage', fn);
      return () => window.removeEventListener('storage', fn);
    },
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
}

/** Tells this tab that a kept value changed: the browser tells only the other tabs. */
export function storedChanged() {
  try {
    // Blocked storage reads as empty, which would undo the choice just made.
    void localStorage.length;
    window.dispatchEvent(new StorageEvent('storage'));
  } catch {
    // The choice holds for this page.
  }
}

export function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked; nothing to keep it in.
  }
  storedChanged();
}
