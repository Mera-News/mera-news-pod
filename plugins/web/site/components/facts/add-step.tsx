import type { ReactNode } from 'react';

export interface AddFactStepProps {
  host: 'pane' | 'dialog';
  onClose: () => void;
  onSaved: (id: string) => void;
}
export function AddFactStep(_: AddFactStepProps): ReactNode {
  return null;
}
