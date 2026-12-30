'use client';

export interface Address {
  path: string;
  get(key: string): string | null;
  /** Sets keys of the query; null deletes. `path` goes to another tab and drops every key not in the patch. */
  go(patch: Record<string, string | null>, opts?: { replace?: boolean; path?: string }): void;
}
const NOWHERE: Address = { path: '/', get: () => null, go: () => undefined };
/** The only code that reads or writes the query. */
export const useAddress = (): Address => NOWHERE;
