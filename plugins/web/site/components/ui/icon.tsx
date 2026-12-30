import type { ReactNode } from 'react';

/** The app's icon name, as in the specs. */
export type IconName = string;

export interface IconProps {
  name: IconName;
  size?: 16 | 18 | 20 | 24;
  className?: string;
}
export function Icon(_: IconProps): ReactNode {
  return null;
}
