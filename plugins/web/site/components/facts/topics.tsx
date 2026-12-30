'use client';

import { useState, type ReactNode } from 'react';
import { ArticleCard } from '@/components/article/card';
import { Spinner } from '@/components/motion/hex-ring';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SwitchRow } from '@/components/ui/row-group';
import { Sheet } from '@/components/ui/sheet';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type FactEdit, type FactPage, type PickArticle } from '@/lib/api';
import { openChat } from '@/lib/chat';
import { t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { useSetup } from '@/lib/setup';
import { toast } from '@/lib/toast';
import { failed, useFactActions } from './actions';

const SKIP_CONFIRM = 'fact_topic_delete_skip_confirm';

/** The stories one topic found. */
function TopicArticles({ factId, topicId, onBack }: { factId: string; topicId: string; onBack: () => void }) {
  const { get, go } = useAddress();
  const setup = useSetup();
  // In three panes the story takes this pane's place, so the tab closes.
  const three = useLayout().panes === 3;
  const read = useRead<{ topic: { text: string }; articles: PickArticle[] }>(`/api/fact/topic/?id=${encodeURIComponent(factId)}&topic=${encodeURIComponent(topicId)}`, { live: true });
  return (
    <>
      <div className="flex items-center gap-2">
        <IconButton icon="arrow-back" label={t('common.back')} onClick={onBack} className="rtl:-scale-x-100" />
        <h3 className="min-w-0 text-body font-semibold break-words">{read.data?.topic.text}</h3>
      </div>
      {read.loading && <Spinner label={t('common.loading')} />}
      {read.error && <p role="alert" className="text-body text-ink-2">{read.error.message}</p>}
      {read.data?.articles.map((a) => (
        <ArticleCard
          key={a.id}
          a={a}
          size="compact"
          surface="fact"
          selected={get('article') === a.id}
          onOpen={() => !setup.blocked('article') && go({ article: a.id, publication: null, name: null, country: null, pub: null, ...(three && { tab: null, topic: null }) })}
        />
      ))}
      {read.data && !read.data.articles.length && <Empty icon="article" title={t('sources.noArticlesFound')} />}
    </>
  );
}

/** The fact's topics: what Mera looks for, and what it was told to leave. */
export function FactTopics({ page, reload, onRemoved }: { page: FactPage; reload: () => Promise<void>; onRemoved: () => void }): ReactNode {
  const { get, go } = useAddress();
  const write = useWrite();
  const actions = useFactActions();
  const { card, topics, showLess } = page;
  const [known] = useState(() => new Set(topics.map((x) => x.id)));
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [topic, setTopic] = useState('');
  const [saving, setSaving] = useState(false);
  const [less, setLess] = useState('');

  /** True once the pod took the change. */
  const edit = async (change: FactEdit) => {
    try {
      await write('/api/fact/edit/', { id: card.id, change });
    } catch (e) {
      failed(e);
      return false;
    }
    await reload();
    return true;
  };

  const remove = async (id: string) => {
    let skip = false;
    try {
      skip = localStorage.getItem(SKIP_CONFIRM) === '1';
    } catch {
      // Storage can be blocked: it asks every time.
    }
    if (!skip) {
      const yes = await confirm({ title: t('facts.page.deleteTopicTitle'), body: t('facts.page.deleteTopicBody'), confirm: t('common.delete'), danger: true, check: t('common.dontAskAgain') });
      if (!yes) return;
      try {
        if (yes.checked) localStorage.setItem(SKIP_CONFIRM, '1');
      } catch {
        // As above.
      }
    }
    try {
      await write('/api/onboarding/topics/remove/', { topicId: id });
    } catch (e) {
      failed(e);
    }
    await reload();
  };

  const more = async () => {
    setBusy(true);
    try {
      const { added } = await write<{ added: number }>('/api/onboarding/topics/more/', { factId: card.id });
      toast({ tone: added ? 'success' : 'info', title: added ? t('chatTopics.added', { count: added }) : t('chatTopics.nothingNew') });
    } catch {
      toast({ tone: 'error', title: t('configPanel.generateMoreTopicsFailedTitle'), body: t('chatTopics.moreFailed') });
    }
    await reload();
    setBusy(false);
  };

  const add = async () => {
    if (!topic.trim() || saving) return;
    setSaving(true);
    if (await edit({ addTopic: topic.trim() })) {
      setAdding(false);
      setTopic('');
    }
    setSaving(false);
  };

  const open = get('topic');
  if (open) return <TopicArticles key={open} factId={card.id} topicId={open} onBack={() => go({ topic: null }, { replace: true })} />;

  const looking = busy || card.step === 'finding' || card.work?.kind === 'finding';
  return (
    <>
      <SwitchRow title={t('facts.page.topicsAuto')} on={page.topicsAuto} onChange={(on) => void edit({ topicsAuto: on })} />
      {card.step === 'failed' && (
        <Button variant="outline" onClick={() => void actions.retry(card.id)}>
          {t('chatTopics.failed')} {t('configPanel.retryTopicGeneration')}
        </Button>
      )}
      {topics.length > 0 && (
        <ul className="rounded-group bg-surface p-1">
          {topics.map((x) => (
            <li key={x.id} className="flex items-center gap-2 pe-2">
              <button type="button" onClick={() => go({ tab: 'topics', topic: x.id })} className="min-h-12 min-w-0 flex-1 cursor-pointer rounded-chip px-3 py-2 text-start hover:bg-raised">
                <span className="block text-body break-words first-letter:uppercase">{x.text}</span>
                {!card.startsAt && <span className="block text-small text-ink-2">{t('facts.page.storyCount', { count: x.stories })}</span>}
              </button>
              {!known.has(x.id) && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-small font-semibold">{t('facts.page.new')}</span>}
              <IconButton icon="delete-outline" label={t('facts.page.deleteTopicA11y', { topic: x.text })} onClick={() => void remove(x.id)} />
            </li>
          ))}
        </ul>
      )}
      {!topics.length && !looking && card.step !== 'failed' && <p className="py-6 text-center text-body text-ink-2">{t(page.canSuggest ? 'chatTopics.none' : 'web.profile.noTopics')}</p>}
      {looking && <p role="status" className="text-small text-ink-2">{t('facts.page.stillLooking')}</p>}
      <div className="flex flex-wrap gap-2">
        {!page.askRemoval && (
          <Button variant="outline" icon="add" onClick={() => setAdding(true)}>
            {t('configPanel.addTopic')}
          </Button>
        )}
        {page.canSuggest && !page.askRemoval && (
          <Button icon="auto-awesome" busy={busy} onClick={() => void more()}>
            {busy ? t('chatTopics.finding') : t(topics.length ? 'facts.page.suggestMore' : 'chatTopics.findTopics')}
          </Button>
        )}
        {page.askRemoval && (
          <Button
            onClick={async () => {
              if (!(await actions.remove(card.id, card.statement, false))) return;
              openChat({ page: 'profile', note: `${t('chatTopics.seeWhatToSave')}: ${card.statement}` });
              onRemoved();
            }}
          >
            {t('chatTopics.seeWhatToSave')}
          </Button>
        )}
      </div>
      <section aria-label={t('facts.page.showLessOf')} className="flex flex-col gap-2 pt-2">
        <h3 className="text-small text-ink-3">{t('facts.page.showLessOf')}</h3>
        {showLess.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {showLess.map((x) => (
              <span key={x.id} className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full border border-line ps-3.5 pe-1 text-body">
                <span className="min-w-0 break-words">{x.text}</span>
                <button type="button" aria-label={t('facts.page.removeChipA11y', { text: x.text })} onClick={() => void edit({ undoShowLess: x.id })} className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface">
                  <Icon name="close" size={16} />
                </button>
              </span>
            ))}
          </div>
        )}
        <Input
          aria-label={t('facts.page.showLessOf')}
          placeholder={t('facts.page.showLessPlaceholder')}
          value={less}
          maxLength={80}
          onChange={(e) => setLess(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !less.trim()) return;
            if (await edit({ showLess: less.trim() })) setLess('');
          }}
        />
      </section>
      <Sheet
        open={adding}
        size="small"
        title={t('configPanel.addTopic')}
        onClose={() => setAdding(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
            <Button busy={saving} disabled={!topic.trim()} onClick={() => void add()}>
              {t(saving ? 'configPanel.adding' : 'configPanel.addTopic')}
            </Button>
          </>
        }
      >
        <p className="pb-3 text-body text-ink-2">{t('configPanel.addTopicDescription')}</p>
        <Input
          aria-label={t('configPanel.addTopic')}
          placeholder={t('configPanel.addTopicPlaceholder')}
          value={topic}
          maxLength={80}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void add()}
        />
      </Sheet>
    </>
  );
}
