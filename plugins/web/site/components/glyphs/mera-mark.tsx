'use client';

import { useRef, type ReactNode, type SVGProps } from 'react';
import { useRuns } from '@/components/motion/use-runs';
import { cn } from '@/lib/utils';

const BOX = '146 146 732 732';

function Layer({ size, className, children, ...rest }: SVGProps<SVGSVGElement> & { size: number }) {
  return (
    <svg width={size} height={size} viewBox={BOX} className={cn('mm-draw', className)} aria-hidden focusable="false" {...rest}>
      {children}
    </svg>
  );
}

/** The highlighted card, the point and the frame: what never moves. `bold`: drawn so small that thin lines would blur. */
function Frame({ bold }: { bold: boolean }) {
  return (
    <>
      <rect className="mm-s" x="490" y="465" width="150" height="110" rx="14" strokeWidth={bold ? 32 : 16} />
      <circle className="mm-pt" cx="512" cy="748" r="20" />
      <use href="#mm-hex" className="mm-s" strokeWidth={bold ? 40 : 24} />
    </>
  );
}

export interface MeraMarkProps {
  size: number;
  state?: 'still' | 'here' | 'work';
  className?: string;
}
export function MeraMark({ size, state = 'still', className }: MeraMarkProps): ReactNode {
  const ref = useRef<HTMLSpanElement>(null);
  useRuns(ref);
  // The interior of the frame, where the cards run.
  const k = size / 732;
  const run = state === 'work';
  const bold = size < 28;
  return (
    // Stacked layers, so a moving light or card row is composited and never drawn again.
    <span ref={ref} aria-hidden className={cn('m relative inline-block shrink-0', state !== 'still' && `mm-${state}`, className)} style={{ width: size, height: size }}>
      {run && (
        <span className="absolute overflow-hidden" style={{ left: 133 * k, top: 158 * k, width: 466 * k, height: 416 * k }}>
          <Layer size={size} className="mm-run absolute max-w-none" style={{ left: -133 * k, top: -158 * k }}>
            <g className="mm-ghost">
              <use href="#mm-cards" />
              <use href="#mm-cards" x="510" />
            </g>
          </Layer>
        </span>
      )}
      <Layer size={size} className="absolute inset-0">
        {!run && !bold && (
          <g clipPath="url(#mm-in)">
            <use href="#mm-cards" className="mm-ghost" />
          </g>
        )}
        <Frame bold={bold} />
      </Layer>
      <Layer size={size} className="mm-light absolute inset-0">
        <use href="#mm-cone" fill="currentColor" opacity=".3" />
      </Layer>
    </span>
  );
}

export interface LightSwitchProps {
  size?: number;
  on: boolean;
  play?: boolean;
  className?: string;
}
export function LightSwitch({ size = 96, on, play, className }: LightSwitchProps): ReactNode {
  return (
    <Layer size={size} className={cn('m mm-switch', on && play && 'mm-play', className)}>
      <g clipPath="url(#mm-in)">
        <use href="#mm-cards" className="mm-ghost" />
        {on && <use href="#mm-cone" className="mm-beam" />}
      </g>
      {on && <rect className="mm-s mm-hi" x="490" y="465" width="150" height="110" rx="14" strokeWidth="16" />}
      <circle className="mm-pt0" cx="512" cy="748" r="16" />
      {on && <circle className="mm-pt" cx="512" cy="748" r="20" />}
      <use href="#mm-hex" className="mm-s" strokeWidth="24" style={on ? undefined : { color: 'var(--ink-3)' }} />
    </Layer>
  );
}

export interface OfflineMarkProps {
  size?: number;
  className?: string;
}
export function OfflineMark({ size = 156, className }: OfflineMarkProps): ReactNode {
  const ref = useRef<SVGSVGElement>(null);
  useRuns(ref);
  return (
    <svg ref={ref} width={size} height={size} viewBox={BOX} className={cn('m mm-draw', className)} aria-hidden focusable="false">
      <g className="mm-off-l">
        <path className="mm-s" strokeWidth="24" d="M512 170 L279 304 V720 L512 854" />
        <path className="mm-s mm-ghost" strokeWidth="10" d="M494 330H334a14 14 0 0 0-14 14v82a14 14 0 0 0 14 14h160M494 465H334a14 14 0 0 0-14 14v82a14 14 0 0 0 14 14h160M494 600H334a14 14 0 0 0-14 14v82a14 14 0 0 0 14 14h160" />
      </g>
      <g className="mm-off-r">
        <path className="mm-s" strokeWidth="24" d="M512 170 L745 304 V720 L512 854" />
        <path className="mm-s mm-ghost" strokeWidth="10" d="M530 330h160a14 14 0 0 1 14 14v82a14 14 0 0 1-14 14H530M530 465h160a14 14 0 0 1 14 14v82a14 14 0 0 1-14 14H530M530 600h160a14 14 0 0 1 14 14v82a14 14 0 0 1-14 14H530" />
      </g>
      <circle className="mm-pt0" cx="512" cy="770" r="16" />
    </svg>
  );
}
