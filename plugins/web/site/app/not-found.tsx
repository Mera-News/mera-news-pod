'use client';

import Link from 'next/link';
import { Empty } from '@/components/ui/empty';
import { t } from '@/lib/i18n';

export default function NotFound() {
  return (
    <Empty
      scene="gone"
      className="h-full"
      title={t('web.shell.notFound')}
      action={
        <Link href="/" className="text-body font-semibold text-info">
          {t('feed.forYouTitle')}
        </Link>
      }
    />
  );
}
