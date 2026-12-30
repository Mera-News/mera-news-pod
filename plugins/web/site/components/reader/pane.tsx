'use client';

import { PaneHint } from '@/components/glyphs/empty-scene';
import { PublicationPane } from '@/components/publication/pane';
import { useAddress } from '@/lib/address';
import { t } from '@/lib/i18n';
import { InReader } from '@/components/article/actions';
import { ReaderArticle } from './article';

/**
 * The last level of For you, Stories, Explore, Library and Search. The address names a publication or an
 * article; `preview` is what stands there before anything is picked, and marks nothing. `onBack`: the
 * article lies over something else in this pane, and an arrow takes it away.
 */
export function ReaderPane({ preview, onBack }: { preview?: { id: string } | null; onBack?: () => void }) {
  const { get, go } = useAddress();
  const picked = get('article');
  const id = picked ?? preview?.id;
  if (get('publication') || get('name'))
    return (
      <InReader value>
        {/* Back to what the pane showed under it; with nothing there, the pane's own arrow leaves. */}
        <PublicationPane onBack={id || onBack ? () => go({ publication: null, name: null, country: null, pub: null }) : undefined} />
      </InReader>
    );
  if (!id) return <PaneHint>{t('web.article.pickHint')}</PaneHint>;
  return (
    <InReader value>
      <ReaderArticle key={id} id={id} picked={!!picked} from={get('from')} onBack={onBack} />
    </InReader>
  );
}
