import type { ReactNode } from 'react';
import type { FactReading, PodServices } from '@/lib/api';

type AddFact = Parameters<PodServices['onboarding']['addFact']>;

export interface FactChoiceProps {
  card: FactReading;
  onAdd: (option: number, mode: AddFact[2], days: AddFact[3]) => void;
  onSkip: () => void;
}
export function FactChoice(_: FactChoiceProps): ReactNode {
  return null;
}
