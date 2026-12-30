'use client';

import { useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { useRuns } from '@/components/motion/use-runs';
import { cn } from '@/lib/utils';

export type EmptySceneKind = 'quiet' | 'profile' | 'stories' | 'saved' | 'archive' | 'checks' | 'activity' | 'inbox' | 'search' | 'publication' | 'gone' | 'failed';

/** The frame and the point every scene stands in. */
function Mark() {
  return (
    <>
      <circle className="mm-pt" cx="512" cy="748" r="20" />
      <use href="#mm-hex" className="mm-s" strokeWidth="24" />
    </>
  );
}

const card = { x: 392, y: 372, width: 240, height: 172, rx: 24, strokeWidth: 16 };
const vars = (v: Record<string, number>) => v as CSSProperties;

/** What stands inside the frame, per empty page. `id` keeps clip paths apart. */
const SCENES: Record<EmptySceneKind, (id: string) => ReactNode> = {
  quiet: () => (
    <>
      <g className="mm-eq-a">
        <g className="mm-eq-b">
          <g className="mm-eq-c">
            <use href="#mm-cone" className="mm-beam" />
          </g>
        </g>
      </g>
      <Mark />
    </>
  ),
  profile: () => (
    <>
      <path className="mm-ep-beam mm-f" d="M512 760 L352 492 H672 Z" />
      <g className="mm-ep-all mm-f">
        <rect className="mm-ep-w" x="352" y="414" width="88" height="30" rx="15" />
        <rect className="mm-ep-w mm-ep-w2" x="456" y="414" width="132" height="30" rx="15" />
        <rect className="mm-ep-w mm-ep-w3" x="604" y="414" width="68" height="30" rx="15" />
      </g>
      <path className="mm-s" d="M352 484H672" strokeWidth="10" opacity=".45" />
      <g className="mm-ep-caret">
        <rect className="mm-ep-blink mm-pt" x="350" y="394" width="12" height="70" rx="6" />
      </g>
      <circle className="mm-pt0" cx="512" cy="748" r="16" />
      <circle className="mm-pt mm-ep-pt" cx="512" cy="748" r="20" />
      <use href="#mm-hex" className="mm-s" strokeWidth="24" />
    </>
  ),
  stories: () => (
    <>
      <path className="mm-s mm-ghost" strokeWidth="12" d="M512 748C512 690 388 716 388 640V344" />
      <path className="mm-s mm-es-t" pathLength="1" strokeWidth="12" d="M512 748C512 690 388 716 388 640V344" />
      <g strokeWidth="12" style={{ stroke: 'var(--ink-3)' }}>
        {[610, 477, 344].map((y) => (
          <circle key={y} className="mm-ground" cx="388" cy={y} r="21" />
        ))}
      </g>
      <g className="mm-f">
        <circle className="mm-center mm-es-d" cx="388" cy="610" r="27" />
        <circle className="mm-center mm-es-d mm-es-2" cx="388" cy="477" r="27" />
        <circle className="mm-center mm-es-d mm-es-3 mm-pt" cx="388" cy="344" r="27" />
      </g>
      <g className="mm-f">
        <rect className="mm-es-b" x="448" y="597" width="196" height="26" rx="13" />
        <rect className="mm-es-b mm-es-2" x="448" y="464" width="228" height="26" rx="13" />
        <rect className="mm-es-b mm-es-3" x="448" y="331" width="168" height="26" rx="13" />
      </g>
      <Mark />
    </>
  ),
  saved: (id) => (
    <>
      <clipPath id={id}>
        <rect x="340" y="344" width="344" height="300" />
      </clipPath>
      <path className="mm-f" opacity=".3" d="M512 760 L362 596 H662 Z" />
      <rect className="mm-s" x="352" y="344" width="320" height="236" rx="28" strokeWidth="16" />
      <g className="mm-f" opacity=".28">
        <rect x="388" y="396" width="150" height="26" rx="13" />
        <rect x="388" y="446" width="118" height="26" rx="13" />
        <rect x="388" y="496" width="206" height="26" rx="13" />
      </g>
      <g clipPath={`url(#${id})`}>
        <path className="mm-ev-r mm-f" d="M572 344H636V482L604 454L572 482Z" />
      </g>
      <Mark />
    </>
  ),
  archive: (id) => (
    <>
      <clipPath id={id}>
        <rect x="300" y="190" width="424" height="296" />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <g className="mm-ea-c">
          <rect className="mm-s" x="412" y="430" width="200" height="150" rx="20" strokeWidth="16" />
          <g className="mm-f" opacity=".35">
            <rect x="442" y="462" width="120" height="22" rx="11" />
            <rect x="442" y="502" width="84" height="22" rx="11" />
          </g>
        </g>
      </g>
      <g className="mm-ea-l">
        <rect className="mm-s" x="340" y="486" width="344" height="52" rx="14" strokeWidth="16" />
      </g>
      <path className="mm-s" strokeWidth="16" d="M364 538V640a22 22 0 0 0 22 22H638a22 22 0 0 0 22-22V538M470 592H554" />
      <Mark />
    </>
  ),
  // shortcut: the fact-check page does not ship, so its scene is the bare frame; draw it from the motion sample when it does.
  checks: () => <Mark />,
  activity: () => (
    <>
      <g className="mm-f">
        {[3.4, 5.6, 2.6, 6.8, 4.4, 7.4, 3.8].map((h, i) => (
          <rect key={i} className="mm-ey-b" style={vars({ '--i': i, '--h': h })} x={340 + i * 52} y="576" width="32" height="34" rx="6" />
        ))}
      </g>
      <circle className="mm-pt mm-ey-p" cx="356" cy="664" r="20" />
      <use href="#mm-hex" className="mm-s" strokeWidth="24" />
    </>
  ),
  inbox: () => (
    <>
      <path className="mm-s" strokeWidth="16" d="M404 376H392a28 28 0 0 0-26 18L336 560V636a28 28 0 0 0 28 28H660a28 28 0 0 0 28-28V560L658 394a28 28 0 0 0-26-18H620" />
      <path className="mm-s" strokeWidth="16" d="M336 560H432L460 606H564L592 560H688" />
      <rect className="mm-ei-n mm-f" x="432" y="452" width="160" height="28" rx="14" />
      <path className="mm-ei-k mm-s" pathLength="1" strokeWidth="24" d="M448 428L494 474L578 384" />
      <Mark />
    </>
  ),
  search: () => (
    <>
      <g clipPath="url(#mm-in)">
        <g className="mm-eh-g">
          <g className="mm-ghost">
            <use href="#mm-cards" x="-53" />
            <use href="#mm-cards" x="457" />
            <use href="#mm-cards" x="967" />
          </g>
        </g>
        <use href="#mm-cone" className="mm-eh-b" />
        <rect className="mm-ground" x="425" y="453" width="174" height="134" rx="24" />
      </g>
      <rect className="mm-s" x="437" y="465" width="150" height="110" rx="16" strokeWidth="16" strokeDasharray="2 33" />
      <Mark />
    </>
  ),
  publication: () => (
    <>
      <rect className="mm-s" x="364" y="296" width="296" height="372" rx="26" strokeWidth="16" />
      <g className="mm-f">
        <g className="mm-eb-m mm-eb-1">
          <rect x="402" y="334" width="220" height="44" rx="6" />
        </g>
        <g className="mm-eb-m mm-eb-2">
          <rect x="402" y="334" width="96" height="44" rx="6" />
          <rect x="514" y="334" width="108" height="44" rx="6" />
        </g>
        <g className="mm-eb-m mm-eb-3">
          <circle cx="424" cy="356" r="22" />
          <rect x="462" y="342" width="160" height="28" rx="6" />
        </g>
      </g>
      <path className="mm-s" strokeWidth="10" d="M402 412H622" opacity=".5" />
      <rect className="mm-s" x="404" y="448" width="98" height="84" rx="10" strokeWidth="10" opacity=".4" />
      <g className="mm-f" opacity=".28">
        <rect x="526" y="444" width="96" height="20" rx="10" />
        <rect x="526" y="480" width="96" height="20" rx="10" />
        <rect x="526" y="516" width="64" height="20" rx="10" />
        <rect x="402" y="566" width="220" height="20" rx="10" />
        <rect x="402" y="602" width="150" height="20" rx="10" />
      </g>
      <Mark />
    </>
  ),
  gone: () => (
    <>
      <g clipPath="url(#mm-in)">
        <path className="mm-f" opacity=".3" d="M512 760 L390 556 H634 Z" />
      </g>
      <rect className="mm-s" {...card} strokeDasharray="2 34" style={{ color: 'var(--ink-3)' }} />
      <g className="mm-center mm-eg-c">
        <rect className="mm-s" {...card} />
        <g className="mm-f" opacity=".4">
          <rect x="428" y="416" width="150" height="24" rx="12" />
          <rect x="428" y="462" width="100" height="24" rx="12" />
        </g>
      </g>
      <Mark />
    </>
  ),
  failed: () => (
    <>
      <path className="mm-f" opacity=".3" d="M512 760 L390 556 H634 Z" />
      <rect className="mm-ef-c mm-s" pathLength="100" {...card} />
      <circle className="mm-ef-w" cx="512" cy="458" r="17" />
      <Mark />
    </>
  ),
};

export interface EmptySceneProps {
  kind: EmptySceneKind;
  size?: 156 | 96;
  done?: boolean;
  className?: string;
}
export function EmptyScene({ kind, size = 156, done, className }: EmptySceneProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  const id = `mm${useId().replace(/\W/g, '')}`;
  return (
    // Keyed, so another kind starts its own movement from the beginning.
    <svg key={kind} ref={ref} width={size} height={size} viewBox="146 146 732 732" className={cn('m mm-draw', kind === 'stories' && 'mm-mirror', done && 'mm-done', className)} aria-hidden focusable="false">
      {SCENES[kind](id)}
    </svg>
  );
}

export interface PaneHintProps {
  children: ReactNode;
  className?: string;
}
/** The last pane before anything is picked. Always still: it stands beside a list being read. */
export function PaneHint({ children, className }: PaneHintProps): ReactNode {
  return (
    <div className={cn('flex flex-1 flex-col items-center justify-center gap-3.5 px-4 py-12 text-center text-ink-2', className)}>
      <svg width="96" height="96" viewBox="146 146 732 732" className="mm-draw text-ink-3" aria-hidden focusable="false">
        <use href="#mm-hex" className="mm-s" strokeWidth="20" />
        <rect className="mm-s" {...card} strokeWidth="20" opacity=".6" />
        <circle className="mm-pt0" style={{ strokeWidth: 16 }} cx="512" cy="748" r="16" />
      </svg>
      <p className="max-w-[30ch] text-balance">{children}</p>
    </div>
  );
}
