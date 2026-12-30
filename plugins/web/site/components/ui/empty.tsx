import type { ReactNode } from 'react';
import { EmptyScene, type EmptySceneKind } from '@/components/glyphs/empty-scene';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

export interface EmptyProps {
  scene?: EmptySceneKind;
  icon?: IconName;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}
export function Empty({ scene, icon, title, body, action, className }: EmptyProps): ReactNode {
  return (
    <div className={cn('flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center', className)}>
      {scene ? <EmptyScene kind={scene} /> : icon && <Icon name={icon} size={24} className="text-ink-3" />}
      <h3 className="max-w-[40ch] text-title text-balance">{title}</h3>
      {body && <div className="max-w-[48ch] text-body text-pretty text-ink-2">{body}</div>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
