'use client';

import { useEffect, useRef, useState } from 'react';
import { MeraMark } from '@/components/glyphs/mera-mark';
import { Spinner } from '@/components/motion/hex-ring';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { useAddress } from '@/lib/address';
import { useRead, useWrite, type ArticleView, type FeedbackAnswer, type FeedbackLevel, type FeedbackRow, type FeedbackView, type Reads, type Writes } from '@/lib/api';
import { answerFor, feedbackHandoff, feedbackToast, headline } from '@/lib/article';
import { openChat } from '@/lib/chat';
import { say, t } from '@/lib/i18n';
import { toast } from '@/lib/toast';

interface Step {
  level: FeedbackLevel;
  /** The rows that led here. */
  path: string[];
}

const BECAUSE_MAX = 60;
const quoted = (s: string) => (s.length <= BECAUSE_MAX ? s : `${s.slice(0, BECAUSE_MAX - 1).trimEnd()}…`);

/** The level a reader leaves without a pick to say the places are wrong; also its one answer. */
const PLACE = 'wrong_place';

function Row({ icon, label, hint, given, chevron, onClick }: { icon: string; label: string; hint?: string; given?: boolean; chevron?: boolean; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 rounded-chip px-2 py-2 text-start hover:bg-raised">
      <span className={given ? 'text-positive' : 'text-ink-2'}>{icon === 'mera' ? <MeraMark size={20} /> : <Icon name={given ? 'check-circle' : icon} size={20} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-body text-ink">{label}</span>
        {hint && <span className="block text-small text-ink-2">{hint}</span>}
      </span>
      {chevron && <Icon name="chevron-right" size={18} className="text-ink-3" />}
    </button>
  );
}

/** The pod's countries, for "Choose a country"; the reader's own come first. */
function Countries({ onPick }: { onPick(code: string): void }) {
  const [text, setText] = useState('');
  const { data, error } = useRead<Reads['/api/countries/']>('/api/countries/');
  if (error) return <p role="alert" className="text-body text-negative">{error.message}</p>;
  if (!data) return <Spinner label={t('feedbackTree.menu.chooseCountry')} />;
  const own = new Set(data.yours.map((c) => c.code));
  const find = text.trim().toLowerCase();
  const rows = [...data.yours, ...data.all.filter((c) => !own.has(c.code))].filter((c) => c.name.toLowerCase().includes(find));
  return (
    <>
      <Input autoFocus aria-label={t('you.fact.places.search')} placeholder={t('you.fact.places.search')} value={text} onChange={(e) => setText(e.target.value)} />
      <ul>
        {rows.map((c) => (
          <li key={c.code}>
            <button type="button" onClick={() => onPick(c.code)} className="flex min-h-11 w-full items-center gap-3 rounded-chip px-2 text-start text-body text-ink hover:bg-raised">
              <span aria-hidden>{c.flag}</span>
              {c.name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** "What's wrong with this story?". Saved on the first answer; one toast with one Undo when it closes. */
export function FeedbackSheet({ article, onAnswered, onBack, onClose }: { article: ArticleView; onAnswered(): void; onBack?(): void; onClose(): void }) {
  const post = useWrite();
  const { go } = useAddress();
  const id = article.id;
  const { data, error, reload } = useRead<FeedbackView>(`/api/feedback/?id=${encodeURIComponent(id)}`);
  const [stack, setStack] = useState<Step[]>([]);
  const [country, setCountry] = useState<{ row: FeedbackRow; path: string[] } | null>(null);
  const [given, setGiven] = useState<FeedbackAnswer[]>([]);
  /** The answer that was not saved, to send again. */
  const [unsent, setUnsent] = useState<(() => void) | null>(null);
  const answers = [...(data?.answers ?? []), ...given];
  const step = stack.at(-1);
  const level = step?.level ?? data?.root;
  const home = () => {
    setStack([]);
    setCountry(null);
  };

  const answer = async (leaf: string, path: string[], value?: string) => {
    const r = await post<Writes['/api/feedback/answer/'][1]>('/api/feedback/answer/', { id, leaf, path, ...(value !== undefined && { value }) });
    setGiven((g) => [...g, { leaf, ...r }]);
    onAnswered();
  };
  /** Leaving the places with no pick still says they are wrong: Mera checks them again, as in the app. */
  const leavePlace = async () => {
    if (step?.level.id === PLACE) await answer(PLACE, [PLACE]).catch(() => {});
  };

  const ended = useRef(false);
  const end = async () => {
    if (ended.current || !data) return;
    ended.current = true;
    await leavePlace();
    void post<Writes['/api/feedback/close/'][1]>('/api/feedback/close/', { id }).then(
      (r) => {
        if (r) toast({ tone: 'success', title: feedbackToast(r), undo: async () => void (await post('/api/undo/', { undo: r.undo })) });
      },
      // The answers are already saved; only their one summary is lost.
      () => {},
    );
  };
  const close = () => {
    void end();
    onClose();
  };
  // An answer such as "Never show" can take the card away, and this sheet with it: its toast still comes.
  const left = useRef<() => void>(() => {});
  left.current = () => void ((given.length || step?.level.id === PLACE) && end());
  useEffect(() => () => left.current(), []);

  const send = async (leaf: string, path: string[], value?: string): Promise<boolean> => {
    try {
      setUnsent(null);
      await answer(leaf, path, value);
      home();
      return true;
    } catch {
      setUnsent(() => () => void send(leaf, path, value));
      return false;
    }
  };

  const pick = async (row: FeedbackRow) => {
    const path = [...(step?.path ?? []), row.id];
    if (row.opens) return setStack((s) => [...s, { level: row.opens!, path }]);
    if (row.does === 'pickCountry') return setCountry({ row, path });
    if (row.does === 'tellMera') {
      close();
      return openChat({ article: id, feedback: feedbackHandoff(data!.root, answers, say(level!.title), data!.because) });
    }
    if (row.confirm && !(await confirm({ title: say(row.confirm.title), body: say(row.confirm.body), confirm: say(row.label), danger: true }))) return;
    if (row.leaf && !(await send(row.leaf, path))) return;
    if (row.does === 'openFact' && row.factId) {
      close();
      go({ page: 'profile', fact: row.factId }, { path: '/' });
    }
  };

  const atRoot = !step && !country;
  const again = atRoot && answers.length > 0;
  const title = country ? t('feedbackTree.menu.chooseCountry') : again ? t('feedbackTree.menu.again') : level ? say(level.title) : t('feedbackTree.menu.title');
  const subtitle = again ? t('web.article.pickAnother') : atRoot && data?.because ? t('feedbackTree.menu.factSubtitle', { fact: quoted(data.because) }) : null;
  const goBack = country ? () => setCountry(null) : step ? () => (void leavePlace(), setStack((s) => s.slice(0, -1))) : onBack && (() => (close(), onBack()));

  return (
    <Sheet
      open
      size="small"
      title={title}
      onClose={close}
      footer={
        <Button variant="text" onClick={close}>
          {t(answers.length ? 'common.done' : 'common.cancel')}
        </Button>
      }
    >
      {goBack && <Row icon="arrow-back" label={t('common.back')} onClick={goBack} />}
      {subtitle && <p className="pb-2 text-small text-ink-2">{subtitle}</p>}
      {!data && error && (
        <div role="alert" className="flex flex-col items-start gap-2 py-2">
          <p className="text-body text-negative">{error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void reload()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {unsent && (
        <div role="alert" className="flex items-center justify-between gap-2 pb-2">
          <p className="text-body text-negative">{t('articleMenu.actionFailed')}</p>
          <Button variant="outline" size="sm" onClick={unsent}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {!data && !error && <Spinner label={headline(article)} />}
      {country ? (
        <Countries onPick={(code) => void send(country.row.leaf ?? country.row.id, country.path, code)} />
      ) : (
        level?.rows.map((row) => {
          const said = answerFor(row, answers);
          return <Row key={row.id} icon={row.icon} label={say(row.label)} hint={said ? say(said) : row.hint && say(row.hint)} given={!!said} chevron={!!row.opens || row.does === 'pickCountry'} onClick={() => void pick(row)} />;
        })
      )}
      {level?.note && !country && <p className="pt-2 text-small text-ink-2">{say(level.note)}</p>}
    </Sheet>
  );
}
