import type { ReactNode } from 'react';
import type { NewsServerView } from '@/lib/api';

/** "Use {name} from now on? Mera News restarts." */
export interface ChangeServerDialogProps {
  name: string;
  onClose: () => void;
  onConfirm: () => void;
}
export function ChangeServerDialog(_: ChangeServerDialogProps): ReactNode {
  return null;
}

/** "Remove the news server from this computer?", and the removing. */
export interface RemoveServerDialogProps {
  server: NewsServerView;
  onClose: () => void;
  onRemoved: () => void;
}
export function RemoveServerDialog(_: RemoveServerDialogProps): ReactNode {
  return null;
}
