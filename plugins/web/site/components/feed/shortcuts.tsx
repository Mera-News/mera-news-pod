'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useConnection } from '@/components/session';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Icon, type IconName } from '@/components/ui/icon';
import { useRead, useWrite, type ExploreTabs, type FollowedStoryView, type Note, type Offer, type SavedPage } from '@/lib/api';
import { inSentence } from '@/lib/format';
import { say, t } from '@/lib/i18n';
import { useSetup } from '@/lib/setup';
import { toast } from '@/lib/toast';

/** One of a row's two captions, picked once per page load and never stored. */
const picks = new Map<string, number>();
function caption(name: string, values?: Record<string, string>) {
  if (!picks.has(name)) picks.set(name, 1 + Math.floor(Math.random() * 2));
  return t(`feedShortcuts.${name}${picks.get(name)}`, values);
}

/** A waiting "follow this instead" offer: a reader with an empty Feed may never open the inbox. */
function FollowOffer() {
  const inbox = useRead<{ offers: Offer[]; notes: Note[] }>('/api/inbox/', { live: true });
  const post = useWrite();
  const [busy, setBusy] = useState(false);
  const offer = inbox.data?.offers.find((o) => o.kind === 'followInstead');
  if (!offer) return null;
  const vars = offer.summary.vars ?? {};

  const answer = async (yes: boolean) => {
    if (yes) {
      const ok = await confirm({
        title: t('hygiene.titleFollowInstead'),
        body: t(offer.takesFact ? 'hygiene.followInsteadFactGoes' : 'hygiene.followInsteadTopicMoves', vars),
        confirm: t('trackedStories.follow'),
        danger: offer.takesFact,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const reply = await post<{ done: boolean }>('/api/inbox/answer/', { id: offer.id, yes });
      if (yes) {
        if (!reply.done) throw new Error();
        toast({ tone: 'success', title: t('hygiene.followInsteadDoneTitle', vars), body: t('hygiene.followInsteadDoneBody', vars) });
      }
      await inbox.reload();
    } catch {
      toast({ tone: 'error', title: t('hygiene.applyFailedTitle'), body: t('hygiene.applyFailedBody') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
      <h3 className="text-title">{t('hygiene.titleFollowInstead')}</h3>
      <p className="text-body">{say(offer.summary)}</p>
      <p className="text-small text-ink-2">{t('hygiene.effectFollowInstead')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={busy} onClick={() => void answer(true)}>
          {t('trackedStories.follow')}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void answer(false)}>
          {t('hygiene.keepFact')}
        </Button>
      </div>
    </div>
  );
}

interface Shortcut {
  href: string;
  title: string;
  caption: string;
  icon?: IconName;
  flag?: string;
}

/** Where to go while the Feed has nothing more. */
export function Shortcuts({ reading }: { reading: boolean }) {
  const router = useRouter();
  const { blocked } = useSetup();
  const tabs = useRead<ExploreTabs>('/api/explore/');
  const saved = useRead<SavedPage>('/api/library/?list=later');
  const followed = useRead<{ stories: FollowedStoryView[] }>('/api/followed/');
  const c = useConnection();
  const places = tabs.data?.places ?? [];
  const world = places.findIndex((p) => p.kind === 'world');
  const country = places.findIndex((p) => p.kind === 'country');
  const follows = !!followed.data?.stories.length;
  // Before the first read ever finishes, an invitation stands in for the stories.
  // Without an AI service a followed story stays empty, so none is invited.
  const firstOpen = c.kind === 'ready' && !!c.status.ai && !c.status.lastRunAt;
  const rows: (Shortcut | false)[] = [
    { href: `/explore/?side=places&tab=${Math.max(0, world)}`, title: t('tabs.world'), caption: caption('world'), icon: 'public' },
    country >= 0 && { href: `/explore/?side=places&tab=${country}`, title: places[country]!.label, caption: caption('country', { country: inSentence(places[country]!.label) }), flag: places[country]!.flag, icon: 'public' },
    !!saved.data?.total && { href: '/library/?page=saved', title: t('nav.page.saved'), caption: caption('saved'), icon: 'bookmark' },
    (follows || firstOpen) && { href: '/stories/', title: t('nav.page.stories'), caption: follows ? caption('stories') : t('feedShortcuts.storiesInvite'), icon: 'format-list-bulleted' },
    { href: '/settings/?page=guides', title: t('feedShortcuts.tutorials'), caption: t('feedShortcuts.tutorials1'), icon: 'school' },
  ];
  return (
    <div className="@container flex flex-col gap-2.5">
      <FollowOffer />
      {reading && <h3 className="text-small font-bold text-ink-2">{t('feedShortcuts.header')}</h3>}
      <div className="grid gap-2.5 @min-[600px]:grid-cols-2">
        {rows.map(
          (row) =>
            row && (
              <button
                key={row.href}
                type="button"
                onClick={() => !blocked('tab') && router.push(row.href)}
                className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-card border border-line bg-surface px-3 py-2 text-start hover:border-ink-3"
              >
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink/16 text-title">
                  {row.flag || (row.icon && <Icon name={row.icon} size={20} />)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-bold">{row.title}</span>
                  <span className="line-clamp-2 text-body">{row.caption}</span>
                </span>
                <Icon name="chevron-right" size={20} className="shrink-0 text-ink-2 rtl:-scale-x-100" />
              </button>
            ),
        )}
      </div>
    </div>
  );
}
