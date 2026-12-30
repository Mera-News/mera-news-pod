import type { ReactNode } from 'react';
import type { IconName } from './icon';

export interface ChipRowProps {
  label: string;
  value: string | null;
  chips: { id: string; label: string; icon?: IconName; flag?: string; removable?: boolean }[];
  onPick: (id: string) => void;
  onRemove?: (id: string) => void;
  /** `to` is the new position, from 0. */
  onMove?: (id: string, to: number) => void;
  className?: string;
}
export function ChipRow(_: ChipRowProps): ReactNode {
  return null;
}
