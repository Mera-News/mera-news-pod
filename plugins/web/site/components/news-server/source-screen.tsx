'use client';

import type { ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { NewsSourceFlow } from './steps';

/** /settings/?page=source */
export function NewsSourceScreen(): ReactNode {
  const { go, get } = useAddress();
  const server = () => go({ page: 'server', show: null });
  const show = get('show');
  return (
    <>
      <PaneHeader title={t('web.newsServer.change.title')} />
      <NewsSourceFlow key={show} start={show === 'key' || show === 'connect' ? show : undefined} settings onDone={server} onCancel={server} />
    </>
  );
}
