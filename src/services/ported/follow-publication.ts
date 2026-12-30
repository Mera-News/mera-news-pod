// Preferring a publication the way the Mera News app does: under every name it is known by, with
// Explore's list of publication tabs filled first.
import { client } from '../client';
import { PodError } from '../ledger';
import { addPublicationTab, ensurePublicationTabs, type TabEntry } from './explore-pages';

export interface PrefResult {
  applied: boolean;
  changeLogId?: string;
  changeLogIds?: string[];
  /** A hide's stories are still there until this runs. */
  commitPurge?: () => unknown;
}

export const prefActions = () =>
  client<{
    setSourcePrefFromUi(target: { kind: 'publisher'; names: string[] } | { kind: 'country'; countryAlpha2: string; label: string }, level: 'none' | 'prioritised' | 'muted'): Promise<PrefResult>;
    revertSourcePrefChange(result: PrefResult): Promise<boolean>;
  }>('database/services/publication-pref-ui-actions');

export const writeFailed = () => new PodError('write_failed', 'The change could not be saved.', 'try again');

/** Every name a preference is written under. Refuses (throws) when they cannot be had: a write under
 *  part of the names would reach part of the publication's news. */
export async function allPrefNames(publisherId: string | null, name: string): Promise<string[]> {
  const sources = client<{
    fetchPublicationPrefNames(hints: { publisherId: string; publisherName: string }): Promise<string[]>;
    resolvePublicationPrefNames(hints: { publisherName: string }): Promise<string[]>;
  }>('database/services/publisher-source-names');
  if (!publisherId) return sources.resolvePublicationPrefNames({ publisherName: name });
  try {
    return await sources.fetchPublicationPrefNames({ publisherId, publisherName: name });
  } catch {
    throw new PodError('news_unavailable', 'The news server could not answer, so nothing was changed.', 'try again in a minute');
  }
}

/** The star and the Explore tab, both or neither. */
export async function followWithTab(tab: TabEntry & { publisherId: string }): Promise<void> {
  await ensurePublicationTabs();
  const res = await prefActions().setSourcePrefFromUi({ kind: 'publisher', names: await allPrefNames(tab.publisherId, tab.rawName) }, 'prioritised');
  try {
    if (!res.applied) throw writeFailed();
    await addPublicationTab(tab);
  } catch (error) {
    await prefActions().revertSourcePrefChange(res);
    throw error;
  }
}
