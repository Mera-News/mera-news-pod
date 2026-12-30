'use client';

import type { ReactNode } from 'react';

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  /** The label of a check box under the body. */
  check?: string;
}
export const confirm = (_c: ConfirmRequest): Promise<false | { checked: boolean }> => Promise.resolve(false);

export function ConfirmHost(): ReactNode {
  return null;
}
