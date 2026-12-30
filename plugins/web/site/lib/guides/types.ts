// The guides as data: the app's tutorials, without its animation ids. No JSX, no words.
import type { IconName } from '@/components/ui/icon';

export type GuideLevel = 'basic' | 'advanced';

/** What stands above a card's words. */
export type Placeholder =
  | { kind: 'logo' }
  | { kind: 'icon'; name: IconName }
  | { kind: 'cards'; count: number }
  | { kind: 'orbit'; name: IconName }
  | { kind: 'steps'; count: number };

export type Interaction =
  | { kind: 'tap-to-reveal'; targets: { id: string; icon: IconName }[]; requiredReveals?: number }
  | { kind: 'choose'; options: { id: string; correct?: boolean }[]; mustBeCorrect?: boolean }
  | { kind: 'sort'; cards: { id: string; bucketId: string }[]; buckets: { id: string; icon: IconName }[] }
  | { kind: 'before-after' };

export interface Slide {
  /** Half of every word key of the card. */
  id: string;
  visual: Placeholder;
  interaction?: Interaction;
  /** The exercise is an invitation: Next works from the start. */
  optional?: boolean;
  /** Written again for a computer: its words are under `web.guides`, not the app's. */
  web?: boolean;
}

export interface Guide {
  id: string;
  level: GuideLevel;
  icon: IconName;
  slides: Slide[];
}
