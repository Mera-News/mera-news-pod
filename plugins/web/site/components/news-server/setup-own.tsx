'use client';

// Which publications, when it fetches, and the last look: each with the cost beside it.
import type { ReactNode } from 'react';
import type { ApiError } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { SwitchRow } from '@/components/ui/row-group';
import type { NewsServerView, PublicationList } from '@/lib/api';
import { countryName, inSentence, number } from '@/lib/format';
import { t } from '@/lib/i18n';
import { costOf, everyLabel, megabytes } from '@/lib/news-cost';
import type { Draft } from '@/lib/news-setup';
import { chosenRows, countOf, sets } from '@/lib/publications';
import { PublicationChoices } from './choices';
import { CostPanel } from './cost';
import { IntervalMenu } from './interval';
import { Back, ExtLink, Footer, Problem, Screen, SELF_HOST } from './setup-parts';

const w = 'web.newsServer.when';
const l = 'web.newsServer.last';

export interface OwnProps {
  draft: Draft;
  onDraft: (next: Draft) => void;
  list: PublicationList;
  server: NewsServerView;
  /** "Start with this computer" can be set here. */
  canStart: boolean;
  busy: boolean;
  error: ApiError | null;
  go: (screen: 'which' | 'when' | 'last') => void;
  onBack: () => void;
  onStart: () => void;
  onMera: () => void;
}

/** The choices with the cost beside them from 880 px of room, wider from 1000, else under them. */
function Beside({ cost, children }: { cost: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-start gap-6 @min-[880px]:grid-cols-[minmax(0,1fr)_360px] @min-[1000px]:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <div className="min-w-0 @min-[880px]:sticky @min-[880px]:top-4">{cost}</div>
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Never behind a link: the one line that stays in view where the cost stands under the choices. */
function Bar({ count, everyMinutes, server }: { count: number; everyMinutes: number | null; server: NewsServerView }) {
  if (!count) return null;
  return <p className="text-small text-ink-2 @min-[880px]:hidden">{t('web.newsServer.cost.bar', { count, n: number(count), x: capital(costOf(count, everyMinutes, server).internet) })}</p>;
}

export function OwnScreens({ screen, ...p }: OwnProps & { screen: 'which' | 'when' | 'last' }): ReactNode {
  const { draft, onDraft, list, server, go } = p;
  const mine = draft.mine ?? [];
  const count = countOf(list, draft.selection, mine);
  const country =
    draft.selection.sets.find((s) => s.kind === 'country')?.code ?? mine[0] ?? list.rows[chosenRows(list, draft.selection, mine).values().next().value ?? 0]?.[1];
  const cost = draft.again ? null : (
    <CostPanel
      publications={count}
      all={list.rows.length}
      everyMinutes={draft.everyMinutes}
      server={server}
      only20={country ? { country: inSentence(countryName(country)), run: () => onDraft({ ...draft, selection: { ...draft.selection, way: 'twenty', sets: [{ kind: 'country', code: country }] } }) } : undefined}
      onMera={p.onMera}
    />
  );
  const back = (to: () => void) => <Back onClick={to} />;
  const bar = <Bar count={draft.again ? 0 : count} everyMinutes={draft.everyMinutes} server={server} />;

  if (screen === 'which') {
    return (
      <Screen title={t('web.newsServer.which.title')} width="max-w-[1080px]">
        <Beside cost={cost}>
          <PublicationChoices list={list} value={draft.selection} mine={mine} everyMinutes={draft.everyMinutes} onChange={(selection) => onDraft({ ...draft, selection })} />
        </Beside>
        <Footer
          start={back(p.onBack)}
          above={
            count === 0 ? (
              <p role="status" className="text-small">
                {t('web.newsServer.which.nothing')}
              </p>
            ) : (
              bar
            )
          }
        >
          <Button disabled={count === 0} onClick={() => go('when')}>
            {t('web.newsServer.continue')}
          </Button>
        </Footer>
      </Screen>
    );
  }

  if (screen === 'when') {
    const asked = draft.everyMinutes === null;
    const way = (checked: boolean, everyMinutes: number | null, label: string, note: string, children?: ReactNode) => (
      <div className="flex flex-col gap-2">
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="radio" name="news-server-when" checked={checked} onChange={() => onDraft({ ...draft, everyMinutes })} className="size-5 shrink-0 accent-ink" />
          <span className="min-w-0 flex-1 text-title">{label}</span>
          {everyMinutes !== null && <span className="text-caption text-ink-2">{t('web.newsServer.choice.recommended')}</span>}
        </label>
        <div className="flex flex-col items-start gap-2 ps-8 text-small text-ink-2">
          <p>{note}</p>
          {children}
        </div>
      </div>
    );
    return (
      <Screen title={t(`${w}.title`)} width="max-w-[1080px]">
        <Beside cost={cost}>
          <div role="radiogroup" aria-label={t(`${w}.title`)} className="flex flex-col gap-3">
            {way(
              !asked,
              draft.everyMinutes ?? 30,
              t(`${w}.byItself`),
              t(`${w}.byItselfNote`),
              !asked && (
                <span className="text-ink">
                  <IntervalMenu value={draft.everyMinutes} publications={count || 20} server={server} onChange={(everyMinutes) => onDraft({ ...draft, everyMinutes })} />
                </span>
              ),
            )}
            {way(asked, null, t(`${w}.ask`), t(`${w}.askNote`), <p>{t(`${w}.askSize`, { x: costOf(count || 20, null, server).internet.replace(/^about | each time$/g, '') })}</p>)}
          </div>
          {p.canStart && (
            <div className="border-t border-line pt-2">
              <SwitchRow title={t(`${w}.login`)} caption={draft.startWithComputer ? undefined : t(`${w}.loginOff`)} on={draft.startWithComputer} onChange={(startWithComputer) => onDraft({ ...draft, startWithComputer })} />
            </div>
          )}
        </Beside>
        <Footer start={back(() => go(draft.again ? 'last' : 'which'))} above={bar}>
          <Button onClick={() => go('last')}>{t('web.newsServer.continue')}</Button>
        </Footer>
      </Screen>
    );
  }

  const chosenSets = draft.selection.sets.flatMap(({ kind, code }) => sets(list, kind).find((s) => s.code === code) ?? []);
  const places = chosenSets.map((s) => (s.kind === 'country' ? inSentence(countryName(s.code)) : s.name));
  const joined = places.length > 1 ? `${places.slice(0, -1).join(', ')} ${t(`${l}.and`)} ${places.at(-1)}` : places.join('');
  const publications = draft.again
    ? t(`${l}.asBefore`)
    : draft.selection.way === 'all'
      ? t(`${l}.allOf`, { n: number(count) })
      : draft.selection.way === 'myself'
        ? t(`${l}.chosen`, { n: number(count) })
        : t(chosenSets.every((s) => s.kind === 'language') ? `${l}.in` : `${l}.from`, { n: number(count), places: joined });
  const rows: [string, string, (() => void) | null][] = [
    ['publications', publications, draft.again ? null : () => go('which')],
    ['fetches', everyLabel(draft.everyMinutes), () => go('when')],
    ...(p.canStart ? [['starts', t(draft.startWithComputer ? `${l}.withComputer` : `${l}.onOpen`), () => go('when')] as [string, string, () => void]] : []),
    ['news', t(`${l}.kept`), null],
  ];
  const needed = server.state !== 'downloaded';
  const modelNeeded = server.dataBytes < (server.modelBytes ?? 0);
  const folder = server.program.replace(/^(\/(Users|home)\/[^/]+|[A-Z]:\\Users\\[^\\]+)/, '~');
  const item = (label: string, value: ReactNode) => (
    <div className="contents">
      <dt className="text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
  return (
    <Screen title={t(`${l}.title`)} width="max-w-[1080px]">
      <Beside cost={cost}>
        <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-1">
          {rows.map(([label, value, change]) => (
            <div key={label} className="contents">
              <dt className="py-2 text-ink-2">{t(`${l}.${label}`)}</dt>
              <dd className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
                {value}
                {change && (
                  <button type="button" onClick={change} aria-label={`${t(`${l}.change`)}: ${t(`${l}.${label}`)}`} className="cursor-pointer text-info hover:underline">
                    {t(`${l}.change`)}
                  </button>
                )}
              </dd>
            </div>
          ))}
        </dl>
        {needed && (
          <>
            <p>{t(`${l}.second`)}</p>
            <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-2">
              {server.bytes !== null && server.diskBytes !== null && item(t(`${l}.program`), t(`${l}.programSize`, { mb: number(megabytes(server.bytes)), disk: number(megabytes(server.diskBytes)) }))}
              {server.modelBytes !== null && modelNeeded && item(t(`${l}.model`), t(`${l}.modelSize`, { mb: number(megabytes(server.modelBytes)) }))}
              {item(
                t(`${l}.folder`),
                <span className="flex items-center gap-1">
                  <span title={server.program} className="min-w-0 break-all">
                    {folder}
                  </span>
                  <IconButton icon="content-copy" label={t(`${l}.copy`)} size={16} onClick={() => void navigator.clipboard.writeText(server.program).catch(() => {})} />
                </span>,
              )}
            </dl>
          </>
        )}
        <p className="text-small text-ink-2">{t(`${l}.address`)}</p>
      </Beside>
      <Problem error={p.error} />
      <Footer
        start={back(() => (draft.again ? p.onBack() : go('when')))}
        above={
          <>
            {!draft.again && count > 500 && (
              <p className="flex flex-wrap items-center gap-2 text-small">
                <Icon name="warning" size={16} className="shrink-0 text-warning" />
                <span className="min-w-0 flex-1">{t(`${l}.tooMany`)}</span>
                <ExtLink href={SELF_HOST}>{t(`${l}.howOne`)}</ExtLink>
              </p>
            )}
            {bar}
          </>
        }
      >
        <Button busy={p.busy} onClick={p.onStart}>
          {t(needed ? `${l}.download` : `${l}.start`)}
        </Button>
      </Footer>
    </Screen>
  );
}
