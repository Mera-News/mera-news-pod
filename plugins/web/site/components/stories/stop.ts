import { confirm } from '@/components/ui/confirm';
import { t } from '@/lib/i18n';
import { toast } from '@/lib/toast';

/** Asks, then stops following. True once the story is gone. */
export async function stopFollowing(post: (path: string, body: object) => Promise<unknown>, id: string): Promise<boolean> {
  const yes = await confirm({
    title: t('trackedStories.stopFollowingConfirmTitle'),
    body: t('trackedStories.stopFollowingConfirmBody'),
    confirm: t('trackedStories.stopFollowing'),
    danger: true,
  });
  if (!yes) return false;
  try {
    await post('/api/followed/unfollow/', { id });
    return true;
  } catch {
    toast({ tone: 'error', title: t('errors.somethingWentWrong'), body: t('trackedStories.deleteFailed') });
    return false;
  }
}
