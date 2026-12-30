import type { ReactNode } from 'react';
import type { StoryFilter } from '@/lib/api';

export interface ExportSheetProps {
  what: 'saved' | 'archive' | 'story';
  storyId?: string;
  filter?: StoryFilter;
  onClose: () => void;
}
export function ExportSheet(_: ExportSheetProps): ReactNode {
  return null;
}
