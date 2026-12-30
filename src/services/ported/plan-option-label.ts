// Ported from the Mera News app (components/custom/floating-chat/plan-option-label.ts). A plan card's
// two fallback options carry the literals 'Apply' and 'Skip'; only those are the app's own words.
export function genericOptionLabel(
  opt: { label: string; action: string },
  t: (key: 'optimisationPlan.optionApply' | 'optimisationPlan.optionSkip') => string,
): string | null {
  if (opt.action === 'apply' && opt.label === 'Apply') return t('optimisationPlan.optionApply');
  if (opt.action === 'skip' && opt.label === 'Skip') return t('optimisationPlan.optionSkip');
  return null;
}
