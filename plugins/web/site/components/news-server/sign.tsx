import type { ReactNode } from 'react';

export interface NewsSign {
  text: string;
  /** No new news arrives because of it: the Settings item gets its dot. */
  alert: boolean;
  action: { label: string; href?: string; run?: () => Promise<void> } | null;
}
/** What the Feed's bar and the Settings item say about the news server; null when there is nothing to say. */
export const useNewsSign = (): NewsSign | null => null;

/** "Fetching your first news: 12 of 20 publications", on a page that has no stories yet; else nothing. */
export function FirstFetchLine(): ReactNode {
  return null;
}

/** "Your news server has no publications from Portugal." with "Add 20"; nothing when it has some, or is not on this computer. */
export function MissingPublications(_: { alpha3: string }): ReactNode {
  return null;
}
