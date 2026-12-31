'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePost, useRestarting, type ApiError } from '@/components/session';
import { RowSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useRead, type ExploreTabs, type PublicationList, type Reads } from '@/lib/api';
import { t } from '@/lib/i18n';
import { alpha3For } from '@/lib/key-request';
import { noteLoginAsked, readDraft, saveDraft, type Draft } from '@/lib/news-setup';
import { regions, suggested } from '@/lib/publications';
import { ChangeServerDialog } from './dialogs';
import { BeforeScreen, ChoiceScreen, SetScreen, type Kind } from './setup-choice';
import { ConnectScreen, KeyScreen } from './setup-key';
import { OwnScreens } from './setup-own';
import { asError, Problem, Screen } from './setup-parts';
import { ProgressScreen } from './setup-progress';

type Step = 'choice' | 'key' | 'connect' | 'before' | 'own';

/** The key and connect screens come back after a reload. */
const STEP = 'mera-news-source-step';
/** Set before the restart that ends the flow, so the page after it goes on. */
const DONE = 'mera-news-source-done';

const read = (at: () => Storage, key: string) => {
  try {
    return at().getItem(key);
  } catch {
    return null;
  }
};
const write = (at: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) at().removeItem(key);
    else at().setItem(key, value);
  } catch {
    // Storage can be blocked; the step then lasts until the page is left.
  }
};

/** A tab's flag back to its country, as the site's alpha-3. */
const fromFlag = (flag?: string) => (flag ? alpha3For([...flag].map((c) => String.fromCharCode(c.codePointAt(0)! - 0x1f1e6 + 65)).join('')) : undefined);

/** In Settings, a server that has its publications is not set up again by an old draft. */
const unfinished = (settings: boolean) => {
  const d = readDraft();
  return settings && d?.loaded ? null : d;
};

export interface FlowProps {
  /** Opens on this step, to change what is saved. */
  start?: 'key' | 'connect';
  onDone: () => void;
  /** Changing the server from Settings: asks before the restart, and can be left. */
  settings?: boolean;
  onCancel?: () => void;
  onFrame?: (frame: Frame) => void;
}

/** What the first run's frame draws for the screen shown: its arrow, and how far along it is, 0 to 1. */
export interface Frame {
  back: (() => void) | null;
  share: number;
}

const SHARE = { choice: 0, key: 0.5, connect: 0.5, before: 0.2, which: 0.2, when: 0.4, last: 0.6, progress: 0.8 };

/** Choosing where news comes from, and setting that up. */
export function NewsSourceFlow({ start: opened, onDone, settings = false, onCancel, onFrame }: FlowProps): ReactNode {
  const post = usePost();
  const restarting = useRestarting();
  const source = useRead<Reads['/api/news-source/']>('/api/news-source/');
  const server = useRead<Reads['/api/news-server/']>('/api/news-server/');
  const list = useRead<PublicationList>('/api/sources/list/');
  const keep = useRead<Reads['/api/keep-running/']>('/api/keep-running/');
  const explore = useRead<ExploreTabs>('/api/explore/');

  const [draft, setDraft] = useState<Draft | null>(() => unfinished(settings));
  const [step, setStep] = useState<Step | null>(() => {
    if (opened) return opened;
    const d = unfinished(settings);
    if (d && (!settings || d.screen === 'progress')) return 'own';
    const kept = read(() => localStorage, STEP);
    return kept === 'key' || kept === 'connect' ? kept : null;
  });
  const [confirming, setConfirming] = useState<{ name: string; run: () => void } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const view = server.data?.supervised ? server.data : null;

  const to = useCallback((next: Step | null) => {
    setError(null);
    setStep(next);
    write(() => localStorage, STEP, next === 'key' || next === 'connect' ? next : null);
  }, []);
  const latest = useRef(draft);
  const change = useCallback((next: Draft | null) => {
    latest.current = next;
    setDraft(next);
    saveDraft(next);
  }, []);
  // An answer that comes after the reader went on must not bring the choices back.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => void (left.current = true);
  }, []);
  const note = useCallback((patch: Partial<Draft>) => {
    if (!left.current && latest.current) change({ ...latest.current, ...patch });
  }, [change]);
  const clear = () => {
    change(null);
    write(() => localStorage, STEP, null);
  };
  const done = () => {
    clear();
    left.current = true;
    onDone();
  };
  const finish = () => {
    clear();
    write(() => sessionStorage, DONE, '1');
    restarting();
  };
  const ask = (name: string, run: () => void) => (settings ? setConfirming({ name, run }) : run());

  const ended = useRef(false);
  useEffect(() => {
    if (ended.current || read(() => sessionStorage, DONE) !== '1') return;
    ended.current = true;
    write(() => sessionStorage, DONE, null);
    onDone();
  }, [onDone]);

  // The publications' choices start from the reader's countries, once the list and the countries are known.
  const countriesKnown = !!explore.data || !!explore.error;
  useEffect(() => {
    const listed = list.data;
    if (step !== 'own' || !listed || !countriesKnown) return;
    if (draft && (draft.screen === 'progress' || draft.list === listed.id)) return;
    const own = (explore.data?.places ?? []).flatMap((p) => (p.kind === 'country' || p.kind === 'region' || p.kind === 'town' ? (fromFlag(p.flag) ?? []) : []));
    const countries = [...new Set(own)];
    const mine = [...new Set([...countries, ...regions(navigator.languages)])];
    const selection = { way: 'twenty' as const, sets: suggested(listed, countries, navigator.languages), rows: new Set<number>(), addresses: [] };
    change(draft ? { ...draft, list: listed.id, mine, selection: { ...selection, addresses: draft.selection.addresses } } : { list: listed.id, screen: 'which', selection, mine, everyMinutes: 30, startWithComputer: true });
  }, [step, list.data, countriesKnown, draft, change, explore.data]);

  const useMera = () => {
    change(null);
    if (source.data?.kind === 'mera' && source.data.keySaved) return settings ? onCancel?.() : done();
    to('key');
  };
  const pickMera = () => {
    change(null);
    to('key');
  };
  const onContinue = (kind: Kind) => {
    // Also when it is in use: the key can be changed there.
    if (kind === 'mera') return pickMera();
    if (view?.inUse) return settings ? onCancel?.() : done();
    if (view && view.dataBytes > 0) return to('before');
    if (draft) change({ ...draft, screen: 'which' });
    to('own');
  };
  const forget = (which: 'mera' | 'other') => {
    setError(null);
    post('/api/news-source/forget/', { which }).then(
      () => source.reload(),
      (e) => setError(asError(e)),
    );
  };

  const useAgain = () => {
    if (!view) return;
    const screen = view.state === 'downloaded' ? 'progress' : 'last';
    const go = () => {
      change({ list: list.data?.id ?? null, screen, again: true, selection: { way: 'twenty', sets: [], rows: new Set(), addresses: [] }, everyMinutes: view.everyMinutes, startWithComputer: keep.data?.on ?? true });
      to('own');
    };
    if (screen === 'progress') ask(t('web.newsServer.change.own'), go);
    else go();
  };
  const startOver = () => {
    setBusy(true);
    setError(null);
    post('/api/news-server/remove/', { deleteData: true }).then(
      () => {
        setBusy(false);
        change(null);
        void server.reload();
        to('own');
      },
      (e) => {
        setBusy(false);
        setError(asError(e));
      },
    );
  };

  const canStart = keep.data?.available === 'yes';
  const start = async (d: Draft) => {
    setBusy(true);
    setError(null);
    try {
      if (canStart && !!keep.data?.on !== d.startWithComputer) await post('/api/keep-running/', { on: d.startWithComputer });
      if (canStart) noteLoginAsked();
      // Before the progress screen, so an earlier try's error is gone when it looks.
      if (view?.state === 'not_downloaded') await post('/api/news-server/download/', {});
      await server.reload();
      change({ ...d, screen: 'progress', sent: [], failed: [], asked: false, loaded: false });
    } catch (e) {
      setError(asError(e));
    }
    setBusy(false);
  };

  const reload = useCallback(() => Promise.all([source.reload(), server.reload()]), [source.reload, server.reload]);

  // Leaving an earlier server's last look forgets "again"; other choices are kept.
  const leaveOwn = () => {
    if (draft?.again) change(null);
    to(draft?.again ? 'before' : 'choice');
  };
  const screen = step === 'own' ? (draft?.screen ?? 'which') : step;
  const share = screen ? SHARE[screen] : 0;
  const back =
    screen === 'key' || screen === 'connect' || screen === 'before'
      ? () => to('choice')
      : !draft || screen === 'progress' || !screen
        ? null
        : screen === 'when'
          ? () => change({ ...draft, screen: draft.again ? 'last' : 'which' })
          : screen === 'last' && !draft.again
            ? () => change({ ...draft, screen: 'when' })
            : leaveOwn;
  const latestBack = useRef(back);
  latestBack.current = back;
  const canBack = !!back;
  useEffect(() => onFrame?.({ share, back: canBack ? () => latestBack.current?.() : null }), [onFrame, share, canBack]);

  const loading = (
    <Screen title="" width="max-w-[640px]">
      <RowSkeleton count={4} />
    </Screen>
  );
  // The progress screen goes on through a read that fails once.
  const failed = (!source.data && source.error) || (step === 'own' && ((!list.data && list.error) || (!server.data && server.error)));
  const render = () => {
    if (failed) {
      return (
        <Screen title="" width="max-w-[480px]">
          <Problem error={failed} />
          <Button className="self-start" onClick={() => void Promise.all([source.reload(), server.reload(), list.reload()])}>
            {t('common.tryAgain')}
          </Button>
        </Screen>
      );
    }
    if (step === 'own') {
      if (!draft || !list.data) return loading;
      if (draft.screen === 'progress') {
        return (
          <ProgressScreen
            draft={draft}
            onNote={note}
            list={list.data}
            source={source.data}
            server={server.data}
            reload={reload}
            onContinue={done}
            onMera={useMera}
            onBack={() => change({ ...draft, screen: 'last' })}
            // An earlier server had no list of choices: the suggested ones are made anew.
            onWhich={() => change(draft.again ? null : { ...draft, screen: 'which' })}
          />
        );
      }
      if (!view) return loading;
      return (
        <OwnScreens
          key={draft.screen}
          screen={draft.screen}
          draft={draft}
          onDraft={change}
          list={list.data}
          server={view}
          canStart={canStart}
          busy={busy}
          error={error}
          go={(screen) => change({ ...draft, screen })}
          onBack={leaveOwn}
          onStart={() => ask(t('web.newsServer.change.own'), () => void start(draft))}
          onMera={useMera}
        />
      );
    }
    if (!source.data || (!server.data && !server.error)) return loading;
    if (step === 'key') return <KeyScreen change={opened === 'key'} source={source.data} ask={ask} onBack={() => to('choice')} finish={finish} onDone={done} onUseOwn={() => onContinue('own')} />;
    if (step === 'connect') return <ConnectScreen source={source.data} ask={ask} onBack={() => to('choice')} finish={finish} onDone={done} />;
    if (step === 'before' && view) {
      return <BeforeScreen dataBytes={view.dataBytes} download={(view.bytes ?? 0) + (view.modelBytes ?? 0)} error={error} busy={busy} onUse={useAgain} onOver={startOver} onBack={() => to('choice')} />;
    }
    // A source the AI app set while installing is shown, not asked again.
    if (step !== 'choice' && !settings && source.data.kind === 'mera' && source.data.keySaved) return <SetScreen onContinue={done} onChange={() => to('choice')} />;
    return <ChoiceScreen source={source.data} server={server.data} settings={settings} error={error} onContinue={onContinue} onCancel={() => onCancel?.()} onConnect={() => to('connect')} onForget={forget} />;
  };

  return (
    <>
      {/* In Settings these screens do not come back by themselves after a page load: an update waits for them. */}
      {step === 'own' && draft?.screen !== 'progress' && <span hidden data-hold-reload />}
      {render()}
      {confirming && (
        <ChangeServerDialog
          name={confirming.name}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            confirming.run();
          }}
        />
      )}
    </>
  );
}

export interface NewsSourceStepsProps {
  onDone: () => void;
  onFrame?: (frame: Frame) => void;
}
export function NewsSourceSteps({ onDone, onFrame }: NewsSourceStepsProps): ReactNode {
  return <NewsSourceFlow onDone={onDone} onFrame={onFrame} />;
}
