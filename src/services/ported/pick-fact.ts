// The person's fact a story matched, among the candidates the caller found (the story's linked facts,
// else the facts holding its topic texts): the one holding the most of the story's matched topic
// texts, ties to the first. Topic TEXTS are compared: a fact's metadata.topics holds texts, never ids.
import { client } from '../client';

export interface PickableFact {
  id: string;
  statement: string;
  metadata?: { topics?: string[] | null } | null;
}

export function pickMatchedFact(facts: readonly PickableFact[], matchedTopicTexts: readonly string[]): { id: string; statement: string; topicTexts: string[] } | null {
  const matched = new Set(matchedTopicTexts);
  let best: PickableFact | null = null;
  let bestCount = -1;
  for (const f of facts) {
    const n = (f.metadata?.topics ?? []).filter((text) => matched.has(text)).length;
    if (n > bestCount) {
      best = f;
      bestCount = n;
    }
  }
  if (!best) return null;
  const { primaryStatement } = client<{ primaryStatement(statement: string): string }>('stores/fact-rows-selector');
  return { id: best.id, statement: primaryStatement(best.statement), topicTexts: [...(best.metadata?.topics ?? [])] };
}
