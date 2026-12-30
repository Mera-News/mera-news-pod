import type { ReactNode } from 'react';

export interface SetupDoneProps {
  title: string;
  className?: string;
}
export function SetupDone(_: SetupDoneProps): ReactNode {
  return null;
}

/** `on` false keeps the children where they are and only puts the light out, so a field inside keeps its text. */
export interface SetupLightProps {
  tone: 'ask' | 'next';
  /** Default true. */
  on?: boolean;
  children: ReactNode;
  className?: string;
}
export function SetupLight({ children }: SetupLightProps): ReactNode {
  return children;
}

export interface SetupRayProps {
  on: boolean;
  children: ReactNode;
  className?: string;
}
export function SetupRay({ children }: SetupRayProps): ReactNode {
  return children;
}
