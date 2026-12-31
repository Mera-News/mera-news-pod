'use client';

import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { Empty } from '@/components/ui/empty';
import { t } from '@/lib/i18n';

export default function NotFound() {
  return (
    <Empty
      scene="gone"
      className="h-full"
      title={t('web.shell.notFound')}
      action={
        <Link href="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {t('web.shell.goForYou')}
        </Link>
      }
    />
  );
}
