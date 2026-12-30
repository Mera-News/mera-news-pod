'use client';

import type { ReactNode } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { RowSkeleton } from '@/components/ui/skeleton';
import { t } from '@/lib/i18n';
import { useNewsServer } from './screen-data';
import { ElsewhereScreen } from './screen-elsewhere';
import { OwnScreen } from './screen-own';

export function NewsServerScreen(): ReactNode {
  const { health, server, source, sources, error, loading, reload } = useNewsServer();
  return (
    <>
      <PaneHeader title={t('web.newsServer.screen.title')} />
      {loading ? (
        <RowSkeleton count={5} />
      ) : !health ? (
        <Empty
          scene="failed"
          title={error?.message ?? t('common.tryAgain')}
          body={error?.next}
          action={
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : (
        <div className="flex w-full max-w-[680px] flex-col gap-8 px-4 md:px-5">
          {health.kind === 'own' ? (
            <OwnScreen health={health} server={server} sources={sources} reload={reload} />
          ) : (
            <ElsewhereScreen health={health} server={server} source={source} reload={reload} />
          )}
        </div>
      )}
    </>
  );
}
