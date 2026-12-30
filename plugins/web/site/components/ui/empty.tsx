import type { ReactNode } from 'react';
import type { EmptySceneKind } from '@/components/glyphs/empty-scene';
import type { IconName } from './icon';

export interface EmptyProps {
  scene?: EmptySceneKind;
  icon?: IconName;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}
export function Empty(_: EmptyProps): ReactNode {
  return null;
}
