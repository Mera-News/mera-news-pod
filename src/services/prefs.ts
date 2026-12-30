// The settings rows the website reads and writes, under the Mera News app's own keys and formats.
// A row that is read, changed and written back goes through `serial`.
import { client } from './client';

export type PrefKey =
  | 'nav_order_world'
  | 'onboarding_done'
  | 'onboarding_step'
  | 'onboarding_home_town'
  | 'startup_tab'
  | 'feed_algo'
  | 'feed_minimap'
  | 'related_articles_sort'
  | 'saved_group_by'
  | 'stories_page_opened'
  | 'explore_publications'
  | 'explore_regions_added'
  | 'mera_skip_notes';

const settings = () =>
  client<{ getSetting(key: string): Promise<string | null>; setSetting(key: string, value: string): Promise<void>; deleteSetting(key: string): Promise<void> }>('database/services/setting-service');

export const readPref = (key: PrefKey): Promise<string | null> => settings().getSetting(key);

/** Null deletes the row. */
export const writePref = (key: PrefKey, value: string | null): Promise<void> => (value === null ? settings().deleteSetting(key) : settings().setSetting(key, value));
