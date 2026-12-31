'use client';

// The News server screen of the Mera News server, and of any other one: only what is known of it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EmptyScene } from '@/components/glyphs/empty-scene';
import { LightSwitch, MeraMark, OfflineMark } from '@/components/glyphs/mera-mark';
import { HexRing } from '@/components/motion/hex-ring';
import { useConnection } from '@/components/session';
import { Button, buttonVariants } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Row, RowGroup } from '@/components/ui/row-group';
import { useAddress } from '@/lib/address';
import type { NewsHealth, NewsServerView, Reads } from '@/lib/api';
import { number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { newsState, shownProblems } from '@/lib/news-state';
import { RemoveServerDialog } from './dialogs';
import { SELF_HOST } from './setup-parts';
import { ActError, ArrowLine, Problems, State, useAct, type ProblemAction } from './screen-parts';
import { ago, clock, every, problemText, serverName, size } from './screen-words';

const S = 'web.newsServer.screen';

export function ElsewhereScreen({ health, server, source, reload }: { health: NewsHealth; server: NewsServerView | null; source: Reads['/api/news-source/'] | null; reload: () => Promise<void> }) {
  const { go } = useAddress();
  const act = useAct(reload);
  const connection = useConnection();
  const [removing, setRemoving] = useState(false);
  const state = newsState(health, server, null);
  const mera = health.kind === 'mera';
  const status = connection.kind === 'ready' ? connection.status : null;

  // The figures come from one check when the page opens, and on "Check again". Never on a timer.
  const checked = useRef(false);
  const check = (id: string) => act.post(id, '/api/news-source/check/');
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    check('check');
  });

  const toSource = (show: 'key' | 'connect' | null = null) => go({ page: 'source', view: null, show });
  const toKey = () => toSource(mera ? 'key' : 'connect');
  const toReading = () => go({ page: 'reading', view: null });
  const problem = (code: NewsHealth['problems'][number]['code']) => health.problems.find((p) => p.code === code);
  const stops = state === 'unreachable' ? problem('unreachable') : health.problems.find((p) => p.stops);
  const button = (label: string, onClick: () => void, id = 'main', variant: 'main' | 'text' = 'main') => (
    <Button variant={variant} busy={act.busy === id} onClick={onClick}>
      {label}
    </Button>
  );
  const readNow = health.read && button(t('web.newsServer.sign.readNow'), () => act.post('main', '/api/reading/now/'));
  const checkAgain = (variant: 'main' | 'text') => button(t(`${S}.checkAgain`), () => check('check'), 'check', variant);
  const actionsFor = ({ code }: NewsHealth['problems'][number]): ProblemAction[] => {
    switch (code) {
      case 'key':
        return [{ label: t(`${S}.changeKey`), run: toKey }];
      case 'limit':
        return [{ label: t(`${S}.readLess`), run: toReading }];
      case 'too_old':
        return [{ label: t(`${S}.howUpdate`), href: SELF_HOST }];
      case 'unreachable':
      case 'getting_ready':
        return [{ label: t(`${S}.tryAgain`), run: () => check(code) }];
      case 'stale':
        return [{ label: t(`${S}.checkAgain`), run: () => check(code) }];
      case 'not_read':
        return [health.read?.paused ? { label: t('web.newsServer.sign.openReading'), run: toReading } : { label: t('web.newsServer.sign.readNow'), run: () => act.post(code, '/api/reading/now/') }];
      default:
        return [];
    }
  };

  let mark: ReactNode = <MeraMark size={96} />;
  let lines: (string | null | false)[] = [];
  let buttons: ReactNode = null;
  if (state === 'checking') mark = <HexRing size={40} label="" />;
  else if (state === 'unreachable' || state === 'noNews') {
    mark = state === 'unreachable' ? <OfflineMark size={96} /> : <EmptyScene kind="failed" size={96} />;
    lines = [stops ? problemText(health, stops) : null];
    buttons =
      stops &&
      actionsFor(stops).map((a) =>
        a.href ? (
          <a key={a.label} href={a.href} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>
            {a.label}
            <Icon name="open-in-new" size={16} />
          </a>
        ) : (
          <Button key={a.label} busy={act.busy === stops.code} onClick={(e) => a.run!(e.currentTarget)}>
            {a.label}
          </Button>
        ),
      );
  } else if (state === 'stale') {
    mark = <LightSwitch on={false} />;
    lines = [t(`${S}.line.stale`, { ago: ago(String(problem('stale')?.vars.at)) }), !mera && t(`${S}.line.stillFetching`)];
    buttons = checkAgain('main');
  } else if (state === 'notReading') {
    mark = <LightSwitch on={false} />;
    const at = String(problem('not_read')?.vars.at ?? '');
    lines = [health.read?.paused ? t('web.newsServer.sign.paused') : at ? t(`${S}.line.notRead`, { ago: ago(at) }) : t('web.newsServer.sign.notReadYet')];
    buttons = health.read?.paused ? button(t('web.newsServer.sign.openReading'), toReading) : readNow;
  } else {
    mark = <MeraMark size={96} state="here" />;
    const at = health.check?.lastArticleAt;
    const name = serverName(health, true);
    lines = [at ? t(`${S}.line.newest`, { name, ago: ago(at) }) : t(`${S}.line.server`, { name })];
    buttons = (
      <>
        {/* The status card beside this one reads Mera News already. */}
        {!mera && readNow}
        {checkAgain('text')}
      </>
    );
  }

  const read = health.read;
  const keyValue = source?.keyFromApp ? t(`${S}.keyFromApp`) : t(mera && !source?.keySaved ? `${S}.notSaved` : `${S}.saved`);
  const changeable = source && !source.keyFromApp;
  const changed = (value: string) => (
    <>
      {value}
      {changeable && <span className="ms-3 font-semibold text-ink">{t(`${S}.changeValue`)}</span>}
    </>
  );
  const midnight = new Date(new Date().setUTCHours(24, 0, 0, 0));
  const stopped = server && !server.inUse && server.state === 'downloaded';

  return (
    <>
      <div className="flex flex-col gap-4">
        <State mark={mark} word={t(`${S}.state.${state}`)} lines={lines}>
          {buttons}
        </State>
        <ActError act={act} id={stops ? ['main', 'check', stops.code] : ['main', 'check']} />
        <ArrowLine
          nodes={[t(`${S}.arrow.publications`), t(mera ? `${S}.arrow.meraServer` : `${S}.arrow.server`), t(`${S}.arrow.app`)]}
          links={[mera ? t(`${S}.arrow.everyHour`) : '', !read ? t(`${S}.arrow.onOpen`) : read.lastAt ? t(`${S}.arrow.read`, { ago: ago(read.lastAt) }) : t(`${S}.arrow.notRead`)]}
        />
        {/* The state already says the worst one. */}
        <Problems rows={shownProblems(state, health.problems).map((p) => ({ code: p.code, text: problemText(health, p), actions: actionsFor(p) }))} act={act} />
      </div>

      {(health.check?.articles24h != null || (read && status)) && (
        <RowGroup title={t(`${S}.gives`)}>
          {health.check?.articles24h != null && <Row title={t(`${S}.new24Row`)} value={number(health.check.articles24h)} />}
          {read && status && <Row title={t(`${S}.howOften`)} value={every(status.everyMinutes)} onClick={toReading} />}
        </RowGroup>
      )}

      <RowGroup title={t(`${S}.needs`)}>
        <Row title={t(mera ? `${S}.yourKey` : `${S}.itsKey`)} value={changed(keyValue)} onClick={changeable ? toKey : undefined} />
        {!mera && <Row title={t(`${S}.address`)} value={<span className="break-all">{changed(health.host)}</span>} onClick={changeable ? toKey : undefined} />}
        {mera && <Row title={t(`${S}.dailyLimit`)} value={t(`${S}.dailyValue`, { time: clock(midnight) })} />}
        <Row title={t(`${S}.gets`)} caption={mera ? t(`${S}.getsValue`) : `${t(`${S}.getsValue`)} ${t(`${S}.ownerSees`)}`} />
        <Row title={t(`${S}.onComputer`)} value={t(`${S}.nothingHere`)} />
        <Row title={t(`${S}.change`)} onClick={() => toSource()} />
      </RowGroup>

      {!mera && (
        <p className="px-4 text-body text-ink-2">
          {t(`${S}.setThere`)}{' '}
          <a href={SELF_HOST} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-ink underline">
            {t(`${S}.howManage`)}
            <Icon name="open-in-new" size={16} />
          </a>
        </p>
      )}

      {stopped && (
        <RowGroup title={t(`${S}.onComputer`)}>
          <Row title={t(`${S}.stoppedServer`, { size: size(Math.round(((server.diskBytes ?? 0) + server.dataBytes) / 1e7) * 1e7) })} />
          <Row title={t(`${S}.useAgain`)} onClick={() => toSource()} />
          <Row title={t(`${S}.removeIt`)} onClick={() => setRemoving(true)} />
        </RowGroup>
      )}
      {removing && server && (
        <RemoveServerDialog
          server={server}
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            setRemoving(false);
            void reload();
          }}
        />
      )}
    </>
  );
}
