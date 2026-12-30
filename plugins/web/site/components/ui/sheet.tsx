import type { ReactNode } from 'react';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  size?: 'normal' | 'small';
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}
export function Sheet(_: SheetProps): ReactNode {
  return null;
}
