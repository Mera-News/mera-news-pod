import type { ReactNode } from 'react';
import type { ArticleView } from '@/lib/api';

export interface FollowStepProps {
  host: 'pane' | 'dialog';
  article?: ArticleView;
  onClose: () => void;
  onFollowed: (id: string) => void;
}
export function FollowStep(_: FollowStepProps): ReactNode {
  return null;
}
