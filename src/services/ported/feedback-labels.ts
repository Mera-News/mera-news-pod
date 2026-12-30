// Ported from mera-app components/custom/feedback-tree (useFeedbackTreeEngine, label-vars and the
// headings of use-feedback-hub): which rows of "What's wrong with this story?" show, and their words.
import type { Words } from '../../plugin-api';
import { client } from '../client';

export interface TreeAction {
  type: string;
}
export interface TreeLeaf {
  cause?: 'config' | 'system' | 'source';
  actions?: TreeAction[];
  nudge?: string;
  confirm?: boolean;
  openChat?: boolean;
  seenOnly?: boolean;
}
export interface TreeNode {
  id: string;
  labelKey: string;
  answerKey?: string;
  icon: string;
  visibleIf?: object;
  children?: TreeNode[];
  leaf?: TreeLeaf;
}
export interface TreeContext {
  publicationName: string | null;
  countryCode: string | null;
  articleTitle: string | null;
  matchedTopics: { topicId: string; text: string }[];
  fact: { id: string; statement: string; topicTexts?: string[] } | null;
  publicationVisits: number;
  category?: string | null;
  eventType?: string | null;
  clusterSize?: number | null;
  geoText?: string | null;
  entity?: string | null;
  placeValue?: string | null;
}

export const HEADINGS: Record<string, { key: string; tell: string }> = {
  profile_change: { key: 'feedbackTree.menu.profileTitle', tell: 'feedbackTree.menu.tellProfile' },
  matters_less: { key: 'feedbackTree.menu.lessTitle', tell: 'feedbackTree.menu.tellProfile' },
  publication_issue: { key: 'feedbackTree.menu.siteTitle', tell: 'feedbackTree.menu.tellSite' },
  not_factual: { key: 'feedbackTree.menu.trustTitle', tell: 'feedbackTree.menu.tellTrust' },
};

const FACT_LABEL_MAX = 60;

export function labelVars(context: TreeContext): Record<string, string | number> {
  const publication = context.publicationName ?? '';
  const statement = (context.fact?.statement ?? '').trim();
  return {
    publication,
    visits: context.publicationVisits,
    eventType: context.eventType ?? '',
    entity: context.entity ?? '',
    place: context.geoText ?? '',
    site: publication,
    fact: statement.length <= FACT_LABEL_MAX ? statement : `${statement.slice(0, FACT_LABEL_MAX - 1).trimEnd()}…`,
  };
}

export const nodeLabel = (node: TreeNode, context: TreeContext): Words => ({ key: node.labelKey, vars: labelVars(context) });
export const nodeAnswer = (node: TreeNode, context: TreeContext): Words => ({ key: node.answerKey ?? node.labelKey, vars: labelVars(context) });

const actionsOf = (leaf: TreeLeaf, context: TreeContext) =>
  client<{ resolveLeafActions(leaf: TreeLeaf, context: TreeContext): unknown[] }>('news-harness/feedback-tree/resolve-leaf-actions').resolveLeafActions(leaf, context);

/** Never a row that would do nothing: an action leaf with no action, or a branch with nothing to show. */
export function visible(node: TreeNode, context: TreeContext): boolean {
  const { evaluateCondition } = client<{ evaluateCondition(condition: object | undefined, context: TreeContext): boolean }>('news-harness/feedback-tree/evaluate-condition');
  if (!evaluateCondition(node.visibleIf, context)) return false;
  const leaf = node.leaf;
  if (leaf) return !leaf.actions?.length || !!(leaf.openChat || leaf.nudge || leaf.seenOnly) || actionsOf(leaf, context).length > 0;
  return !node.children?.length || node.children.some((c) => visible(c, context));
}
