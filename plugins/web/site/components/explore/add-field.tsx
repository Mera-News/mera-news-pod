'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { HexRing, Spinner } from '@/components/motion/hex-ring';
import { SetupLight } from '@/components/motion/setup';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { useWrite, type ExploreTabs, type Side, type Writes } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useArea, useSetup } from '@/lib/setup';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { bolded, namedIn, placeRows, publicationRows, stepped, stillFits, type MatchRow } from './logic';

export interface Added {
  side: Side;
  /** The tab to open. */
  open: number;
  /** Set when something was written. */
  tabs?: ExploreTabs;
}

export interface AddFieldProps {
  side: Side;
  open: boolean;
  onClose: () => void;
  onAdded: (added: Added) => void;
  /** The matches stand under the field instead of lying over the page. */
  inline?: boolean;
  /** False when setup opened it: the keyboard stays where it is. */
  autoFocus?: boolean;
  className?: string;
  panelClassName?: string;
}

/** The field that takes the switch's place. A pick writes at once, opens the new tab and closes it. */
export function AddField(props: AddFieldProps) {
  // Mounted anew each time it opens, so nothing typed is kept.
  return props.open ? <Field key={props.side} {...props} /> : null;
}

interface Found {
  for: string;
  rows: MatchRow[];
  failed: boolean;
}

function Field({ side, onClose, onAdded, inline, autoFocus = true, className, panelClassName }: AddFieldProps) {
  const post = useWrite();
  const setup = useSetup();
  const lit = useArea('explore.add') === 'next';
  const list = useId();
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [active, setActive] = useState(-1);
  const [writing, setWriting] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const [round, setRound] = useState(0);
  const turn = useRef(0);
  const places = side === 'places';
  const text = typed.trim();
  // Nothing is listed for places before a letter; publications start with the reader's country.
  const asks = !places || !!text;

  useEffect(() => {
    const n = ++turn.current;
    if (!asks) return setFound(null);
    const timer = setTimeout(
      () => {
        const answer = places
          ? post<Writes['/api/explore/find-place/'][1]>('/api/explore/find-place/', { text }).then((r) => ({ for: text, rows: placeRows(r), failed: !!r.failed }))
          : post<Writes['/api/explore/find-publication/'][1]>('/api/explore/find-publication/', { text }).then((r) => ({ for: text, rows: publicationRows(r), failed: !!r.failed }));
        answer.then(
          (next) => n === turn.current && setFound(next),
          () => n === turn.current && setFound({ for: text, rows: [], failed: true }),
        );
      },
      text ? 300 : 0,
    );
    return () => clearTimeout(timer);
  }, [text, asks, places, round, post]);

  const searching = asks && found?.for !== text;
  const rows = !asks || !found ? [] : found.for === text ? found.rows : stillFits(found.rows, text);
  const failed = !searching && !!found?.failed;

  const pick = (row: MatchRow) => {
    if (writing) return;
    // Already a tab: only open it.
    if (row.open !== null) {
      onAdded({ side, open: row.open });
      return onClose();
    }
    setWriting(row.key);
    // In setup a publication is also starred, and the first place is the reader's own.
    const body = { ...row.body, ...(setup.on && { setup: true }), ...(setup.step === 'trust' && row.body.kind === 'publication' && { star: true }) };
    post<Writes['/api/explore/add/'][1]>('/api/explore/add/', body).then(
      ({ side: to, open, ...tabs }) => {
        onAdded({ side: to, open, tabs });
        onClose();
      },
      () => {
        setWriting(null);
        toast({ tone: 'error', title: t('you.sources.saveError') });
      },
    );
  };

  /** Return with no row chosen: only a name typed in full, or nothing to take and the field closes. */
  const enter = () => {
    const named = namedIn(rows, text);
    if (named) pick(named);
    else if (!rows.length) onClose();
  };
  useEffect(() => {
    if (!held || searching) return;
    setHeld(false);
    enter();
  }, [held, searching]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((at) => stepped(at, e.key === 'ArrowDown' ? 1 : -1, rows.length));
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const chosen = rows[active];
      if (chosen) pick(chosen);
      else if (searching) setHeld(true);
      else enter();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const label = t(places ? 'explore.setup.field' : 'explore.findPublication');
  // "No place found" needs a finished answer to words that were typed.
  const none = !searching && !failed && asks && !!found && !rows.length;
  const shown = asks && (rows.length > 0 || searching || failed || none);
  return (
    <div className={cn('relative min-w-0 flex-1', className)}>
      <div className="flex items-center gap-2">
        <SetupLight tone="next" on={lit} className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-ink-3 ps-3.5 pe-1 focus-within:border-ink">
          <Icon name={places ? 'place' : 'newspaper'} size={20} className="shrink-0 text-ink-3" />
          <input
            autoFocus={autoFocus}
            role="combobox"
            aria-expanded={shown}
            aria-controls={list}
            aria-activedescendant={active >= 0 && rows[active] ? `${list}-${active}` : undefined}
            aria-label={label}
            placeholder={label}
            value={typed}
            maxLength={80}
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              setTyped(e.target.value);
              setActive(-1);
              setHeld(false);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
          />
          {typed && <IconButton icon="cancel" size={16} label={t('trackedStories.filter.clear')} onClick={() => (setTyped(''), setActive(-1))} />}
        </SetupLight>
        <Button variant="text" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
      {shown && (
        <div className={cn(inline ? 'mt-2' : 'absolute inset-x-0 top-full z-20 mt-1 max-h-[60dvh] overflow-y-auto overscroll-contain', 'rounded-group border border-line bg-base p-1', panelClassName)}>
          <ul id={list} role="listbox" aria-label={label}>
            {rows.map((row, i) => (
              <li
                key={row.key}
                id={`${list}-${i}`}
                role="option"
                aria-selected={i === active}
                aria-label={row.open === null ? t('nav.arrange.addA11y', { name: [row.name, row.detail].filter(Boolean).join(', ') }) : row.name}
                // The field keeps the focus, so a click never loses what was typed.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(row)}
                className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-chip px-3 py-1.5 hover:bg-surface', i === active && 'bg-surface')}
              >
                {row.flag && <span aria-hidden>{row.flag}</span>}
                <span className="min-w-0 flex-1">
                  <Name name={row.name} typed={text} />
                  {row.detail && <span className="block text-small text-ink-2">{row.detail}</span>}
                </span>
                {writing === row.key ? <HexRing size={16} label={t('common.loading')} /> : row.open !== null && <Icon name="check" size={18} className="shrink-0" />}
              </li>
            ))}
          </ul>
          {searching && <Spinner label={t('subscriptions.searchInFlight')} className="px-3 py-2" />}
          {failed && (
            <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 text-body text-ink-2">
              <span className="flex-1">{t('subscriptions.searchError')}</span>
              <Button variant="outline" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => (setFound(null), setRound((r) => r + 1))}>
                {t('trackedStories.tryAgain')}
              </Button>
            </div>
          )}
          {none && (
            <p role="status" className="px-3 py-2 text-body text-ink-2">
              {t(places ? 'onboarding.v2.country.townNoMatch' : 'subscriptions.searchNoResults')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Name({ name, typed }: { name: string; typed: string }) {
  const [before, hit, after] = bolded(name, typed);
  return (
    <span className="block">
      {before}
      {hit && <strong className="font-bold">{hit}</strong>}
      {after}
    </span>
  );
}
