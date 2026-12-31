'use client';

// One note, in the last pane: its whole text and its one action. The daily tune-up is read and applied here.
import { useState } from 'react';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { confirm } from '@/components/ui/confirm';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useRead, useWrite, type Note, type Reads, type TuneUp, type Writes } from '@/lib/api';
import { openChat } from '@/lib/chat';
import { day } from '@/lib/format';
import { say, t } from '@/lib/i18n';
import { useLayout } from '@/lib/layout';
import { toast } from '@/lib/toast';
import { failedToast } from './inbox';
import { noteOpens } from './logic';
import { Failed } from './parts';

export interface NoteViewProps {
  note: Note;
  onArticle(id: string): void;
  onClose(): void;
}

export function NoteView({ note, onArticle, onClose }: NoteViewProps) {
  const post = useWrite();
  const [busy, setBusy] = useState(false);
  const opens = noteOpens(note);
  // Beside the list there is nothing to put off: "Not now" only leads back from the one pane.
  const alone = useLayout().panes === 1;

  const addBack = async () => {
    setBusy(true);
    try {
      const r = await post<Writes['/api/inbox/add-back/'][1]>('/api/inbox/add-back/', { id: note.id });
      toast({ tone: 'info', title: t(r.done ? 'notifications.factsEndedRestored' : 'notifications.factsEndedUndoGone') });
      onClose();
    } catch (e) {
      failedToast(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PaneHeader title={say(note.title)} />
      <div className="flex w-full max-w-[680px] flex-col items-start gap-3 px-4 md:px-5">
        <p className="text-small text-ink-3">{day(note.at)}</p>
        {/* A tune-up's card says it all; the note's own text would be one heading too many. */}
        {opens?.kind !== 'plan' && <p className="text-body break-words whitespace-pre-line">{say(note.body)}</p>}
        {opens?.kind === 'article' && (
          <Button variant="outline" onClick={() => onArticle(opens.id)}>
            {t(opens.label)}
          </Button>
        )}
        {opens?.kind === 'chat' && note.opens && 'chat' in note.opens && (
          <Button
            icon="chat-bubble-outline"
            onClick={() => {
              const o = note.opens;
              if (o && 'chat' in o) openChat({ page: o.chat, ...(o.draft && { draft: o.draft }), ...(o.note && { note: say(o.note) }) });
            }}
          >
            {t(opens.label)}
          </Button>
        )}
        {opens?.kind === 'ended' && (
          <div className="flex gap-2">
            <Button busy={busy} onClick={() => void addBack()}>
              {t('web.library.addBack')}
            </Button>
            {alone && (
              <Button variant="outline" onClick={onClose}>
                {t('optimisationPlan.notNow')}
              </Button>
            )}
          </div>
        )}
        {opens?.kind === 'plan' && <Plan onClose={onClose} />}
      </div>
    </>
  );
}

function Plan({ onClose }: { onClose(): void }) {
  const read = useRead<Reads['/api/inbox/plan/']>('/api/inbox/plan/');
  if (read.data) return <Choices plan={read.data} onClose={onClose} />;
  if (read.error) return <Failed error={read.error} onRetry={() => void read.reload()} />;
  return read.loading ? <RowSkeleton count={3} className="w-full" /> : <p className="text-body text-ink-2">{t('optimisationPlan.empty')}</p>;
}

const OPTION = 'flex min-h-11 cursor-pointer items-start gap-3 rounded-chip px-2 py-2 text-body hover:bg-surface';

function Choices({ plan, onClose }: { plan: TuneUp; onClose(): void }) {
  const post = useWrite();
  const [off, setOff] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const alone = useLayout().panes === 1;

  const apply = async () => {
    setBusy(true);
    try {
      const picked = Object.fromEntries(plan.questions.map((q) => [q.id, answers[q.id] ?? q.picked]));
      const r = await post<{ applied: boolean }>('/api/inbox/plan/', { leaveOut: off, answers: picked });
      toast(r.applied ? { tone: 'success', title: t('optimisationPlan.appliedTitle') } : { tone: 'error', title: t('hygiene.applyFailedTitle'), body: t('hygiene.applyFailedBody') });
      if (r.applied) onClose();
    } catch (e) {
      failedToast(e);
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    if (!(await confirm({ title: t('optimisationPlan.discard'), body: t('optimisationPlan.discardConfirm'), confirm: t('optimisationPlan.discardConfirmYes'), danger: true }))) return;
    try {
      await post('/api/inbox/plan/', { drop: true });
      onClose();
    } catch (e) {
      failedToast(e);
    }
  };

  return (
    <section className="flex w-full flex-col gap-4 rounded-card border border-line bg-surface p-4" aria-label={t('optimisationPlan.cardTitle')}>
      {plan.changes.length > 0 && (
        <fieldset>
          <legend className="pb-1 text-small font-bold text-ink-2">{t('optimisationPlan.autoSection')}</legend>
          {plan.changes.map((c) => (
            <label key={c.id} className={OPTION}>
              <input type="checkbox" checked={!off.includes(c.id)} onChange={(e) => setOff(e.target.checked ? off.filter((id) => id !== c.id) : [...off, c.id])} className="mt-0.5 size-4.5 shrink-0 accent-ink" />
              <span className="min-w-0 break-words">{c.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      {plan.questions.length > 0 && <p className="-mb-2 text-small font-bold text-ink-2">{t('optimisationPlan.reviewSection')}</p>}
      {plan.questions.map((q) => (
        <fieldset key={q.id} className="min-w-0">
          <legend className="text-body font-semibold break-words">{q.question}</legend>
          {q.why && <p className="text-small text-ink-2">{q.why}</p>}
          {q.conflicts.length > 0 && (
            <div className="mt-2 rounded-chip border border-line p-2 text-small">
              <p className="font-bold">{t('optimisationPlan.conflictsLabel')}</p>
              <ul>
                {q.conflicts.map((title) => (
                  <li key={title} dir="auto">
                    • {title}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {q.options.map((o, i) => (
            <label key={i} className={OPTION}>
              <input type="radio" name={q.id} checked={(answers[q.id] ?? q.picked) === i} onChange={() => setAnswers({ ...answers, [q.id]: i })} className="mt-0.5 size-4.5 shrink-0 accent-ink" />
              <span className="min-w-0 break-words">{say(o)}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <div className="flex flex-wrap justify-end gap-x-1 gap-y-2">
        <Button variant="text" size="sm" className="px-2" onClick={() => void discard()}>
          {t('optimisationPlan.discard')}
        </Button>
        {alone && (
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('optimisationPlan.notNow')}
          </Button>
        )}
        <Button size="sm" busy={busy} onClick={() => void apply()}>
          {t('optimisationPlan.apply')}
        </Button>
      </div>
    </section>
  );
}
