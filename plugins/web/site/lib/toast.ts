'use client';

export type ToastTone = 'success' | 'info' | 'warning' | 'error' | 'neutral';
export interface ToastRequest {
  tone?: ToastTone;
  title: string;
  body?: string;
  /** Shows "Undo", then "Change undone". */
  undo?: () => Promise<void>;
  action?: { label: string; run(): void };
  /** Closed without undo. */
  onGone?: () => void;
}
export function toast(_t: ToastRequest): void {}
