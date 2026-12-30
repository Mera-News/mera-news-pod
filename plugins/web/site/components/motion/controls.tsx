import type { ReactNode } from 'react';

export interface TrackFillProps {
  index: number;
  count: number;
  className?: string;
}
export function TrackFill(_: TrackFillProps): ReactNode {
  return null;
}

export interface SwitchKnobProps {
  on: boolean;
  className?: string;
}
export function SwitchKnob(_: SwitchKnobProps): ReactNode {
  return null;
}

export interface ChipInProps {
  children: ReactNode;
  className?: string;
}
export function ChipIn({ children }: ChipInProps): ReactNode {
  return children;
}
