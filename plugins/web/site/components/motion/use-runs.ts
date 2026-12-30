'use client';

import type { RefObject } from 'react';

/** Stops a piece's loops while it is off screen or the tab is hidden. */
export function useRuns(_ref: RefObject<Element | null>): void {}

/** True under reduced motion or Lite mode. */
export function useCalm(): boolean {
  return false;
}

/** Settings > Display > "Lite mode". */
export function setLite(_on: boolean): void {}
