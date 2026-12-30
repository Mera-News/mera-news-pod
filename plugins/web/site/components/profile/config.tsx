'use client';

import type { ReactNode } from 'react';
import { failed } from '@/components/facts/actions';
import { Row, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { useRead, useWrite, type Prefs } from '@/lib/api';
import { t } from '@/lib/i18n';

/** What steers the Feed, at the end of the Profile. Titles only, as in the app. */
export function ProfileConfig({ view, onView }: { view: string | null; onView: (view: 'publications' | 'changes') => void }): ReactNode {
  const prefs = useRead<Prefs>('/api/prefs/', { live: true });
  const write = useWrite();
  const set = async (change: Partial<Prefs>) => {
    try {
      await write('/api/prefs/', change);
    } catch (e) {
      failed(e);
    }
    await prefs.reload();
  };
  return (
    <>
      <RowGroup>
        <Row title={t('you.profile.sources')} current={view === 'publications'} onClick={() => onView('publications')} />
        <Row title={t('you.profile.changes')} current={view === 'changes'} onClick={() => onView('changes')} />
      </RowGroup>
      {prefs.data && (
        <RowGroup>
          <SwitchRow title={t('feedAlgorithm.autoTitle')} on={prefs.data.autoInsert} onChange={(autoInsert) => void set({ autoInsert })} />
          <SwitchRow title={t('display.minimapTitle')} on={prefs.data.minimap} onChange={(minimap) => void set({ minimap })} />
        </RowGroup>
      )}
    </>
  );
}
