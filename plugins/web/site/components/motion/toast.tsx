import type { ReactNode } from 'react';
import type { ToastTone } from '@/lib/toast';

export interface ToastMotionProps {
  children: ReactNode;
  className?: string;
}
export function ToastMotion({ children }: ToastMotionProps): ReactNode {
  return children;
}

export interface ToastBadgeProps {
  tone: ToastTone;
  className?: string;
}
export function ToastBadge(_: ToastBadgeProps): ReactNode {
  return null;
}
