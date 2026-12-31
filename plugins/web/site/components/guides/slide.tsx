'use client';

// One card of a guide: its picture, its words and its exercise.
import { useState, type ReactNode } from 'react';
import { EmptyScene, type EmptySceneKind } from '@/components/glyphs/empty-scene';
import { LightSwitch, MeraMark } from '@/components/glyphs/mera-mark';
import { LockMark } from '@/components/glyphs/small-marks';
import { Land } from '@/components/motion/pane-in';
import { Icon, type IconName } from '@/components/ui/icon';
import { wordsOf } from '@/lib/guides/chapters';
import type { Guide, Interaction, Placeholder, Slide as Card } from '@/lib/guides/types';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Icons the app already has a drawing for. */
const SCENES: Partial<Record<IconName, EmptySceneKind>> = {
  article: 'profile',
  bookmark: 'saved',
  'check-circle': 'quiet',
  insights: 'activity',
  newspaper: 'publication',
  'person-outline': 'profile',
  search: 'search',
  'track-changes': 'stories',
};

const disc = (name: IconName) => (
  <span className="relative grid size-16 place-items-center rounded-full border border-line bg-base">
    <Icon name={name} size={24} />
  </span>
);

function Picture({ visual, at }: { visual: Placeholder; at: string }): ReactNode {
  if (visual.kind === 'steps')
    return (
      // As tall as the other pictures, so the title under it stays where it is.
      <ol className="flex min-h-56 w-full flex-col justify-center gap-2">
        {Array.from({ length: visual.count }, (_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-chip bg-surface p-3">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border border-line text-small font-bold tabular-nums">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 text-body">{t(`${at}.steps.${i}`)}</span>
          </li>
        ))}
      </ol>
    );
  let art: ReactNode;
  if (visual.kind === 'logo') art = <MeraMark size={96} state="here" />;
  else if (visual.kind === 'cards')
    art = (
      <span className="flex w-56 flex-col gap-2">
        {Array.from({ length: visual.count }, (_, i) => (
          <span key={i} className="flex flex-col gap-1.5 rounded-chip border border-line bg-base px-3 py-2">
            <span className="h-1.5 w-3/4 rounded-full bg-ink-3" />
            <span className="h-1.5 w-1/2 rounded-full bg-line" />
          </span>
        ))}
      </span>
    );
  else if (visual.kind === 'orbit')
    art = (
      <span className="relative grid size-32 place-items-center">
        <span className="absolute inset-0 rounded-full border border-line" />
        {/* Once round. */}
        <span className="absolute inset-0 animate-spin [animation-duration:1.6s] [animation-iteration-count:1] motion-reduce:animate-none [[data-motion=off]_&]:animate-none">
          {['start-1/2 -top-1.5 -ms-1.5', 'start-1 bottom-5', 'end-1 bottom-5'].map((spot) => (
            <span key={spot} className={cn('absolute size-3 rounded-full bg-ink-3', spot)} />
          ))}
        </span>
        {disc(visual.name)}
      </span>
    );
  else if (visual.name === 'lock') art = <LockMark size={96} play />;
  else if (visual.name === 'forum') art = <MeraMark size={96} state="work" />;
  else if (visual.name === 'computer') art = <LightSwitch size={96} on />;
  else {
    const scene = SCENES[visual.name];
    art = scene ? <EmptyScene kind={scene} size={96} /> : disc(visual.name);
  }
  return (
    <div aria-hidden className="grid h-56 place-items-center rounded-group bg-surface p-4">
      {art}
    </div>
  );
}

const CHOICE = 'flex w-full cursor-pointer flex-col gap-1 rounded-chip border border-line p-3 text-start text-body hover:border-ink-3';
const PICKED = 'border-ink bg-raised';
const Hint = ({ children }: { children: ReactNode }) => <p className="text-small text-ink-3">{children}</p>;

type Kind<K extends Interaction['kind']> = Extract<Interaction, { kind: K }>;
interface Exercise<K extends Interaction['kind']> {
  x: Kind<K>;
  at: string;
  /** Enough of it is done: Next opens. */
  onDone(): void;
}

function Reveal({ x, at, onDone }: Exercise<'tap-to-reveal'>) {
  const [open, setOpen] = useState<readonly string[]>([]);
  const needed = x.requiredReveals ?? x.targets.length;
  return (
    <>
      <Hint>{needed < x.targets.length ? t('tutorials.hintRevealSome', { count: needed }) : t('tutorials.hintReveal')}</Hint>
      {x.targets.map(({ id, icon }) => {
        const on = open.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-expanded={on}
            className={cn(CHOICE, on && PICKED)}
            onClick={() => {
              if (on) return;
              setOpen([...open, id]);
              if (open.length + 1 >= needed) onDone();
            }}
          >
            <span className="flex items-center gap-3">
              <Icon name={icon} size={18} className={on ? 'text-mark' : 'text-ink-2'} />
              <span className="min-w-0 flex-1 font-semibold">{t(`${at}.reveal.${id}.label`)}</span>
              <Icon name="expand-more" size={18} className={cn('text-ink-3', on && 'rotate-180')} />
            </span>
            {on && <span className="text-ink-2">{t(`${at}.reveal.${id}.text`)}</span>}
          </button>
        );
      })}
    </>
  );
}

function Choose({ x, at, onDone }: Exercise<'choose'>) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <Hint>{t('tutorials.hintChoose')}</Hint>
      {x.options.map(({ id, correct }) => {
        const on = picked === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            className={cn(CHOICE, on && PICKED)}
            onClick={() => {
              setPicked(id);
              if (!x.mustBeCorrect || correct) onDone();
            }}
          >
            <span className="flex items-center gap-3">
              {on ? (
                <Icon name={correct ? 'check-circle' : 'info-outline'} size={18} className={cn('shrink-0', correct ? 'text-positive' : 'text-ink-2')} />
              ) : (
                <span aria-hidden className="size-4.5 shrink-0 rounded-full border border-ink-3" />
              )}
              <span className="min-w-0 flex-1 font-semibold">{t(`${at}.choose.${id}.label`)}</span>
            </span>
            {on && <span className="text-ink-2">{t(`${at}.choose.${id}.feedback`)}</span>}
          </button>
        );
      })}
    </>
  );
}

function Sort({ x, at, onDone }: Exercise<'sort'>) {
  const [placed, setPlaced] = useState<readonly string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const card = (id: string) => t(`${at}.sort.cards.${id}`);

  const drop = (bucket: string) => {
    const chosen = x.cards.find((c) => c.id === picked);
    if (!chosen) return;
    if (chosen.bucketId !== bucket) return setWrong(bucket);
    setWrong(null);
    setPicked(null);
    setPlaced([...placed, chosen.id]);
    if (placed.length + 1 === x.cards.length) onDone();
  };

  return (
    <>
      <Hint>{t(placed.length === x.cards.length ? 'tutorials.sortDone' : picked ? 'tutorials.hintSortPick' : 'tutorials.hintSort')}</Hint>
      <div className="flex flex-wrap gap-2">
        {x.cards
          .filter((c) => !placed.includes(c.id))
          .map(({ id }) => (
            <button
              key={id}
              type="button"
              aria-pressed={picked === id}
              className={cn(CHOICE, 'w-auto', picked === id && PICKED)}
              onClick={() => {
                setWrong(null);
                setPicked(picked === id ? null : id);
              }}
            >
              {card(id)}
            </button>
          ))}
      </div>
      <div className="grid gap-2 @min-[420px]:grid-cols-2">
        {x.buckets.map(({ id, icon }) => (
          <button key={id} type="button" className={cn(CHOICE, 'min-h-24 border-dashed', wrong === id && 'border-negative')} onClick={() => drop(id)}>
            <span className="flex items-center gap-2 font-semibold">
              <Icon name={icon} size={16} className="text-mark" />
              {t(`${at}.sort.buckets.${id}`)}
            </span>
            {x.cards
              .filter((c) => c.bucketId === id && placed.includes(c.id))
              .map((c) => (
                <span key={c.id} className="flex items-center gap-2 text-ink-2">
                  <Icon name="check" size={16} />
                  {card(c.id)}
                </span>
              ))}
          </button>
        ))}
      </div>
    </>
  );
}

function BeforeAfter({ at, onDone }: Exercise<'before-after'>) {
  const [after, setAfter] = useState(false);
  return (
    <>
      <Hint>{t('tutorials.hintBeforeAfter')}</Hint>
      <button
        type="button"
        aria-pressed={after}
        className={cn(CHOICE, 'gap-2', after && PICKED)}
        onClick={() => {
          setAfter(!after);
          onDone();
        }}
      >
        <span className="flex items-center gap-2 text-small font-bold text-ink-2">
          <Icon name={after ? 'check-circle' : 'help-outline'} size={16} className={after ? 'text-positive' : ''} />
          {t(after ? 'tutorials.afterLabel' : 'tutorials.beforeLabel')}
        </span>
        <span>{t(`${at}.beforeAfter.${after ? 'after' : 'before'}`)}</span>
      </button>
    </>
  );
}

export function Slide({ guide, slide, onDone }: { guide: Guide; slide: Card; onDone(): void }): ReactNode {
  const at = wordsOf(guide, slide);
  const x = slide.interaction;
  const body = t(`${at}.body`);
  return (
    <Land className="@container flex flex-col gap-4">
      <Picture visual={slide.visual} at={at} />
      <h3 className="text-page text-balance">{t(`${at}.headline`)}</h3>
      {/* One sorting card's text is the same line as the hint under it. */}
      {body !== t('tutorials.hintSort') && <p className="text-body text-pretty text-ink-2">{body}</p>}
      {x && (
        <div className="flex flex-col gap-2">
          {x.kind === 'tap-to-reveal' ? (
            <Reveal x={x} at={at} onDone={onDone} />
          ) : x.kind === 'choose' ? (
            <Choose x={x} at={at} onDone={onDone} />
          ) : x.kind === 'sort' ? (
            <Sort x={x} at={at} onDone={onDone} />
          ) : (
            <BeforeAfter x={x} at={at} onDone={onDone} />
          )}
        </div>
      )}
    </Land>
  );
}
