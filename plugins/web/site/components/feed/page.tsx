'use client';

import { useState } from 'react';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { ReaderPane } from '@/components/reader/pane';
import { PaneHeader, Panes } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { useAiCase } from './ai-case';
import { previewId } from './lines';
import { FeedList } from './list';
import { ForYouSwitch } from './switch';
import { kept, useFeed } from './use-feed';

export function FeedPage() {
  const address = useAddress();
  const feed = useFeed();
  const { panes } = useLayout();
  const setup = useSetup();
  const picked = address.get('article');
  const reading = !!(picked || address.get('publication') || address.get('name'));
  // It does not change while the reader is on a page of their own choosing.
  kept.preview = previewId(kept.preview, feed.page?.rows ?? []);
  const preview = panes > 1 && !setup.on && !reading ? kept.preview : null;
  const close = () => address.go({ article: null, publication: null, name: null, country: null, pub: null, from: null });

  if (feed.page?.state === 'noProfile') return <Panes levels={[{ id: 'feed', label: t('feed.forYouTitle'), node: <NoProfile /> }]} depth={0} />;

  return (
    <Panes
      template="feed"
      depth={reading ? 1 : 0}
      levels={[
        {
          id: 'feed',
          label: t('feed.forYouTitle'),
          node: (
            <FeedList
              feed={feed}
              picked={picked}
              preview={preview}
              onOpen={(a) => !setup.blocked('article') && address.go({ article: a.id, publication: null, name: null, country: null, from: null })}
            />
          ),
        },
        {
          id: 'reader',
          label: t('web.feed.reader'),
          node: <ReaderPane preview={preview ? { id: preview } : null} />,
          // While the list loads it holds its place, so the Feed does not change width under the reader.
          empty: !reading && !preview && !!feed.page,
          parent: close,
        },
      ]}
    />
  );
}

/** No fact yet: one line and one button, by who would pick the news. */
function NoProfile() {
  const address = useAddress();
  const ai = useAiCase();
  const { blocked } = useSetup();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <PaneHeader title={t('feed.forYouTitle')} end={<ForYouSwitch value="feed" />} />
      <div className="mx-auto flex w-full max-w-120 flex-1 flex-col items-center justify-center gap-4 px-4 py-12 text-center">
        <EmptyScene kind="profile" />
        {ai === 'ai' && (
          <>
            <p className="text-title text-balance">{t('feed.noProfile.line')}</p>
            <Button onClick={() => address.go({ page: 'profile', add: '1' })}>{t('feed.noProfile.button')}</Button>
          </>
        )}
        {ai === 'agent' && (
          <>
            <p className="text-title text-balance">{t('web.feed.agentTitle')}</p>
            <p className="text-body text-pretty text-ink-2">{t('web.feed.agentStart')}</p>
            <Button
              icon="content-copy"
              onClick={() =>
                void navigator.clipboard.writeText(t('web.feed.agentPrompt')).then(
                  () => setCopied(true),
                  () => {},
                )
              }
            >
              <span aria-live="polite">{t(copied ? 'support.copied' : 'common.copy')}</span>
            </Button>
          </>
        )}
        {ai === 'none' && (
          <>
            <p className="text-title text-balance">{t('web.feed.addAiLine')}</p>
            <Button onClick={() => !blocked('tab') && address.go({ page: 'ai' }, { path: '/settings/' })}>{t('web.feed.addAi')}</Button>
          </>
        )}
      </div>
    </>
  );
}
