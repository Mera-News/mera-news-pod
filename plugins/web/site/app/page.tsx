'use client';

import { FeedPage } from '@/components/feed/page';
import { ProfilePage } from '@/components/profile/page';
import { useAddress } from '@/lib/address';

/** "For you": the Feed, and the Profile under the same address. */
export default function Page() {
  return useAddress().get('page') === 'profile' ? <ProfilePage /> : <FeedPage />;
}
