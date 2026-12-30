// One change-log row in words, from its action type and the data the row stores (`action_json`): the
// Mera News app's change-summary and action-display, answering `Words` for the site to say.
import type { Words } from '../../plugin-api';
import { client } from '../client';

export interface ChangeRow {
  readonly id: string;
  readonly actionType: string;
  readonly actionJson: string;
  /** The stored English line: used only to name the change an undo undid when nothing else names it. */
  readonly summary?: string | null;
}

/** What `getChangeTargets` answers for a target id: a topic, fact or filter's text, or a place. */
export type ChangeTarget = { text: string } | { city: string | null; countryCode: string };

export interface ChangeContext {
  readonly targets: ReadonlyMap<string, ChangeTarget>;
  /** The loaded rows, so an undo can name the change it undid. */
  readonly rowsById: ReadonlyMap<string, ChangeRow>;
}

type Action = Record<string, unknown>;

/** `personaAudit.actionLabels.*` by action type. */
const LABELS: Record<string, string> = {
  set_topic_weight: 'setTopicWeight',
  set_fact_weight: 'setFactWeight',
  set_location_weight: 'setLocationWeight',
  add_topic: 'addTopic',
  add_negative_topic: 'addNegativeTopic',
  retire_topic: 'retireTopic',
  suppress_topic: 'suppressTopic',
  add_suppression: 'addSuppression',
  retire_suppression: 'retireSuppression',
  set_high_priority: 'setHighPriority',
  set_publication_pref: 'setPublicationPref',
  set_source_scope_pref: 'setSourceScopePref',
  nudge_subscribe_publication: 'nudgeSubscribePublication',
  nudge_browse_related: 'nudgeBrowseRelated',
  reassign_topic: 'reassignTopic',
  merge_facts: 'mergeFacts',
  hygiene_delete_fact: 'hygieneDeleteFact',
  discard_fact: 'hygieneDeleteFact',
  add_location: 'addLocation',
  delete_location: 'deleteLocation',
  set_fact_places: 'setFactPlaces',
  set_fact_news_stopped: 'setFactNewsStopped',
  revert_change: 'revertChange',
  migrate_fact: 'migrateFact',
  set_scoring_override: 'setScoringOverride',
};

/** No inverse in the client, so no Undo. */
const NOT_REVERTIBLE = new Set(['revert_change', 'hygiene_delete_fact', 'discard_fact', 'add_location', 'delete_location', 'migrate_fact', 'set_scoring_override']);
/** Undoing these writes a topic, fact or filter row: once that row is deleted there is nothing to undo. */
const NEEDS_TARGET = new Set(['set_topic_weight', 'set_high_priority', 'add_topic', 'add_negative_topic', 'retire_topic', 'suppress_topic', 'set_fact_weight', 'set_fact_places', 'set_fact_news_stopped', 'add_suppression', 'retire_suppression']);

export const isRevertible = (actionType: string): boolean => !NOT_REVERTIBLE.has(actionType);
export const undoNeedsTarget = (actionType: string): boolean => NEEDS_TARGET.has(actionType);

/** The key under `personaAudit.sources` for a change's source. */
export const sourceLabelKey = (source: string): string => (['nudge', 'chat', 'feedback', 'digest', 'slider', 'migration', 'user', 'llm'].includes(source) ? source : 'unknown');

function parse(json: string): Action {
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' ? (v as Action) : {};
  } catch {
    return {};
  }
}

/** The row's `targetId`, or ''. */
export const targetIdOf = (row: ChangeRow): string => str(parse(row.actionJson).targetId);

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
// shortcut: English country names, send the code when the site has a second language.
const countryName = (alpha3: string): string => client<{ getCountryName(a3: string): string }>('algorithms/country-utils').getCountryName(alpha3);
function placeName(city: unknown, alpha2: unknown): string {
  if (str(city)) return str(city);
  const code = str(alpha2).toUpperCase();
  const alpha3 = code && client<{ alpha2ToAlpha3(a: string): string | null }>('explore/scopes').alpha2ToAlpha3(code);
  return alpha3 ? countryName(alpha3) : code;
}

function targetName(target: ChangeTarget | undefined): string {
  if (!target) return '';
  return 'text' in target ? target.text.trim() : placeName(target.city, target.countryCode);
}

/** The row's action label, such as "Removed topic": what is said when nothing can be named. */
const actionLabel = (actionType: string): Words => ({ key: `personaAudit.actionLabels.${LABELS[actionType] ?? 'unknown'}` });

export function changeSummary(row: ChangeRow, ctx: ChangeContext): Words {
  const a = parse(row.actionJson);
  const id = str(a.targetId);
  const label = actionLabel(row.actionType);
  const named = (key: string, name: string): Words => (name ? { key: `personaAudit.summary.${key}`, vars: { name } } : label);
  const lookedUp = targetName(ctx.targets.get(id));

  switch (row.actionType) {
    case 'add_topic':
      return named('added', str(a.text) || lookedUp);
    case 'add_negative_topic':
      return named('muted', str(a.text) || lookedUp);
    case 'retire_topic':
      return named('removed', lookedUp);
    case 'set_topic_weight':
    case 'set_fact_weight':
    case 'set_location_weight': {
      // A fact's missing weight is the 1.0 baseline.
      const before = typeof a.before === 'number' ? a.before : 1;
      const after = typeof a.after === 'number' ? a.after : before;
      return named(after >= before ? 'countsMore' : 'countsLess', lookedUp);
    }
    case 'set_high_priority':
      return named(a.after === true ? 'pinned' : 'unpinned', lookedUp);
    case 'add_suppression':
      return named('notInterested', lookedUp || str(a.value));
    case 'retire_suppression':
      return named('showingAgain', str(a.pattern) || lookedUp);
    case 'set_publication_pref': {
      // targetId is the publication NAME.
      if (!id) return label;
      if (a.twoState === true && a.after === 'boost') return named('preferred', id);
      if (a.twoState === true && a.after === 'mute') return named('notPreferred', id);
      if (a.after === 'boost') return named('moreFrom', id);
      if (a.after === 'deprioritize') return { key: 'articleMenu.fewerFrom', vars: { source: id } };
      return named(a.after === 'mute' ? 'muted' : 'cleared', id);
    }
    case 'set_source_scope_pref': {
      // targetId is '{scopeKind}:{alpha3}'; only 'country' exists.
      const alpha3 = id.startsWith('country:') ? id.slice('country:'.length) : '';
      const name = str(a.label) || (alpha3 ? countryName(alpha3) : '');
      if (a.twoState === true && a.after === 'boost') return named('preferredSourcesFrom', name);
      if (a.after === 'boost') return named('moreSourcesFrom', name);
      if (a.after === 'deprioritize') return named('fewerSourcesFrom', name);
      return named('clearedSourcesFrom', name);
    }
    case 'add_location':
      return named('added', placeName(a.city, a.countryCode) || lookedUp);
    case 'delete_location':
      return named('removed', placeName(a.city, a.countryCode) || lookedUp);
    case 'discard_fact':
    case 'hygiene_delete_fact':
      return named('removed', str(a.statement) || lookedUp);
    case 'set_fact_places':
      return named('placesSet', lookedUp);
    case 'set_fact_news_stopped':
      return named('newsStopped', lookedUp);
    case 'migrate_fact':
      return named('carriedOver', lookedUp);
    case 'revert_change': {
      const undone = ctx.rowsById.get(id);
      const change = undone ? changeSummary(undone, ctx) : actionLabel(str(a.revertedActionType));
      // A var cannot be words itself: `change` reads alone today, and `changeKey` (with the other vars)
      // lets the site say the undone change in its own words.
      const plain = str(change.vars?.name ?? change.vars?.source) || str(undone?.summary);
      return { key: 'personaAudit.summary.undone', vars: { ...change.vars, change: plain, changeKey: change.key! } };
    }
    default:
      return label;
  }
}
