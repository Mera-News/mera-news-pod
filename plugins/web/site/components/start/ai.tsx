'use client';

// "Save even more time": what an AI service adds, beside what this computer has already.
import { AiTeach } from '@/components/ai-teach';
import { useOwnSources } from '@/components/source-progress';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LineSkeleton } from '@/components/ui/skeleton';
import { useRead, type Reads, type StatusReply } from '@/lib/api';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { publishedKey } from './steps';
import { Title } from './title';

const ROWS = [
  ['newspaper', 'web.start.ai.news', 'onboarding.v2.trial.withNewsLine'],
  ['auto-awesome', 'onboarding.v2.trial.withAi', 'onboarding.v2.trial.withAiLine'],
] as const;

export function AiScreen({ ai, onNext }: { ai: StatusReply['ai']; onNext: () => void }) {
  const counts = useRead<Reads['/api/feed/counts/']>('/api/feed/counts/');
  const published = counts.data?.published;
  const own = useOwnSources();
  return (
    <div className="mx-auto grid w-full max-w-[960px] content-start gap-8 px-5 py-6 min-[1024px]:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
        <Title className="text-page">{t('onboarding.v2.trial.title')}</Title>
        {counts.loading ? (
          <LineSkeleton />
        ) : published ? (
          <p>
            <span className="block text-figure">{number(published)}</span>
            <span className="text-body text-ink-2">{t(publishedKey(own, published), { count: published })}</span>
          </p>
        ) : (
          <p className="text-body text-ink-2">{t(publishedKey(own, published))}</p>
        )}
        <p className="text-headline">{t('onboarding.v2.trial.never')}</p>
        <ul className="mt-2 flex flex-col gap-4">
          {ROWS.map(([icon, title, line]) => (
            <li key={title} className="flex gap-3">
              <Icon name={icon} className="mt-0.5 shrink-0 text-ink-2" />
              <span>
                <span className="block text-title">{t(title)}</span>
                <span className="block text-body text-ink-2">{t(line)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {ai ? (
          <>
            <p className="text-page break-words">{t('web.start.ai.yours', { model: ai.model, host: ai.host })}</p>
            <Button className="self-start" onClick={onNext}>
              {t('web.newsServer.continue')}
            </Button>
          </>
        ) : (
          // An agent that connects picks the news: the pod's own step is then past this screen.
          <AiTeach onDone={onNext} onSkip={onNext} onConnected={() => undefined} />
        )}
      </div>
    </div>
  );
}
