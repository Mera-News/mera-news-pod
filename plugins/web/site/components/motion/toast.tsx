import type { ReactNode } from 'react';
import type { ToastTone } from '@/lib/toast';
import { cn } from '@/lib/utils';

export interface ToastMotionProps {
  children: ReactNode;
  className?: string;
}
export function ToastMotion({ children, className }: ToastMotionProps): ReactNode {
  return <div className={cn('m mm-toast', className)}>{children}</div>;
}

const TRIANGLE = <path d="M10 3.5L17.5 16H2.5L10 3.5ZM10 8.5v3.2M10 13.8v.01" />;
const SIGNS: Record<ToastTone, { ink: string; sign: ReactNode }> = {
  success: { ink: 'text-positive', sign: <path className="mm-tick" pathLength="1" d="M5 10.5l3 3 7-7" /> },
  info: { ink: 'text-info', sign: <path d="M10 9v5M10 6v.01" /> },
  warning: { ink: 'text-warning', sign: TRIANGLE },
  error: { ink: 'text-negative', sign: TRIANGLE },
  neutral: { ink: 'text-ink-2', sign: <path d="M10 9v5M10 6v.01" /> },
};

export interface ToastBadgeProps {
  tone: ToastTone;
  className?: string;
}
export function ToastBadge({ tone, className }: ToastBadgeProps): ReactNode {
  return (
    // Keyed, so "Change undone" draws its own tick.
    <span key={tone} aria-hidden className={cn('m mm-play grid size-8 shrink-0 place-items-center rounded-full bg-current/14', SIGNS[tone].ink, className)}>
      <svg width="18" height="18" viewBox="0 0 20 20" className="mm-draw" focusable="false">
        <g className="mm-s" strokeWidth="2">
          {SIGNS[tone].sign}
        </g>
      </svg>
    </span>
  );
}
