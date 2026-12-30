'use client';

export interface Layout {
  panes: 1 | 2 | 3;
  rail: 'wide' | 'narrow' | 'none';
  docked: 'chat' | 'setup' | null;
  phone: boolean;
}
const WIDE: Layout = { panes: 3, rail: 'narrow', docked: null, phone: false };
export const useLayout = (): Layout => WIDE;
