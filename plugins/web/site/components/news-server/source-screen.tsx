'use client';

import { useState, type ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { InSettings } from './setup-parts';
import { NewsSourceFlow } from './steps';

/** /settings/?page=source */
export function NewsSourceScreen(): ReactNode {
  const { go, get } = useAddress();
  const server = () => go({ page: 'server', show: null });
  const show = get('show');
  // The step's own title, so there is one.
  const [title, setTitle] = useState('');
  return (
    <>
      <PaneHeader title={title || t('web.newsServer.change.title')} />
      <InSettings.Provider value={setTitle}>
        <NewsSourceFlow key={show} start={show === 'key' || show === 'connect' ? show : undefined} settings onDone={server} onCancel={server} />
      </InSettings.Provider>
    </>
  );
}
