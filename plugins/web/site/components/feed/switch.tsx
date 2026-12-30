'use client';

import { PillSwitch } from '@/components/ui/pill-switch';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';

/** "Feed | Profile", in the header of both. */
export function ForYouSwitch({ value }: { value: 'feed' | 'profile' }) {
  const address = useAddress();
  const { blocked } = useSetup();
  return (
    <PillSwitch
      label={t('feed.forYouTitle')}
      fill
      className="w-46"
      value={value}
      options={[
        { value: 'feed', label: t('tabs.deck'), icon: 'newspaper' },
        { value: 'profile', label: t('tabs.profile'), icon: 'person-outline' },
      ]}
      // The other side starts clean: nothing picked on this one comes along.
      onChange={(to) => {
        if (to === value || blocked('tab')) return;
        const clear = Object.fromEntries([...new URLSearchParams(location.search).keys()].map((key) => [key, null]));
        address.go({ ...clear, page: to === 'profile' ? to : null });
      }}
    />
  );
}
