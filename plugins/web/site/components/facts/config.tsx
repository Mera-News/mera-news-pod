'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { MenuRow, Row, RowGroup } from '@/components/ui/row-group';
import { Sheet } from '@/components/ui/sheet';
import { useRead, useWrite, type FactEdit, type FactPage } from '@/lib/api';
import { t } from '@/lib/i18n';
import { failed } from './actions';
import { dayFromToday, dayOfChoice, dayWords, endChoices, startChoices, type DayChoice } from './logic';

type Edit = (change: FactEdit) => Promise<void>;
const LEVEL_WORDS = { low: 'facts.page.filterAll', medium: 'facts.page.feedLevelMedium', high: 'facts.page.feedLevelHigh' } as const;

function DaySheet({ title, value, min, max, onPick, onClose }: { title: string; value: string; min: string; max?: string; onPick: (day: string) => void; onClose: () => void }) {
  const [day, setDay] = useState(value);
  const fits = !!day && day >= min && (!max || day <= max);
  return (
    <Sheet
      open
      size="small"
      title={title}
      onClose={onClose}
      footer={
        <Button disabled={!fits} onClick={() => onPick(day)}>
          {t('common.done')}
        </Button>
      }
    >
      <Input type="date" aria-label={title} min={min} max={max} value={day} onChange={(e) => setDay(e.target.value)} />
    </Sheet>
  );
}

function CountrySheet({ onPick, onClose }: { onPick: (code: string) => void; onClose: () => void }) {
  const read = useRead<{ all: { code: string; name: string; flag: string }[] }>('/api/countries/');
  const [q, setQ] = useState('');
  const found = read.data?.all.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Sheet open title={t('you.fact.places.addCountry')} onClose={onClose}>
      <Input aria-label={t('you.fact.places.search')} placeholder={t('you.fact.places.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      {read.error && <p role="alert" className="pt-3 text-body text-ink-2">{read.error.message}</p>}
      <div className="h-80 overflow-y-auto pt-2">
        {found?.map((c) => <Row key={c.code} title={`${c.flag} ${c.name}`} end={<span />} onClick={() => onPick(c.code)} />)}
        {found && !found.length && <p className="py-6 text-center text-body text-ink-2">{t('you.fact.places.noCountry')}</p>}
      </div>
    </Sheet>
  );
}

function Places({ page, edit }: { page: FactPage; edit: Edit }) {
  const [adding, setAdding] = useState(false);
  const chips = [...(page.anywhere ? [{ id: 'GLOBAL', label: t('you.fact.places.anywhere') }] : []), ...page.places];
  return (
    <RowGroup title={t('you.fact.places.about')}>
      <div className="flex flex-wrap items-center gap-2 p-2">
        {chips.map((p) => (
          <span key={p.id} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line ps-3.5 pe-1 text-body">
            {p.label}
            <button type="button" aria-label={t('you.fact.places.remove', { place: p.label })} onClick={() => void edit({ removePlace: p.id })} className="flex size-7 cursor-pointer items-center justify-center rounded-full hover:bg-raised">
              <Icon name="close" size={16} />
            </button>
          </span>
        ))}
        {!chips.length && <span className="px-1 text-body text-ink-2">{t('you.fact.places.notSet')}</span>}
        <Button variant="text" size="sm" icon="add" onClick={() => setAdding(true)}>
          {t('you.fact.places.addCountry')}
        </Button>
        {!page.anywhere && (
          <Button variant="text" size="sm" icon="public" onClick={() => void edit({ anywhere: true })}>
            {t('you.fact.places.anywhere')}
          </Button>
        )}
      </div>
      {adding && (
        <CountrySheet
          onClose={() => setAdding(false)}
          onPick={(code) => {
            setAdding(false);
            void edit({ addPlace: code });
          }}
        />
      )}
    </RowGroup>
  );
}

/** How much of the fact's news shows, from which day, until which, and about which places. */
export function FactConfig({ page, reload }: { page: FactPage; reload: () => Promise<void> }): ReactNode {
  const write = useWrite();
  const [picking, setPicking] = useState<'startsAt' | 'endsAt' | null>(null);
  const { card, weekBefore } = page;
  const edit: Edit = async (change) => {
    try {
      await write('/api/fact/edit/', { id: card.id, change });
    } catch (e) {
      failed(e);
    }
    await reload();
  };
  const day = (key: 'startsAt' | 'endsAt', choice: DayChoice) => {
    if (choice === 'pick') setPicking(key);
    else if (choice !== 'current') void edit({ [key]: dayOfChoice(choice, weekBefore) } as FactEdit);
  };
  const options = (choices: DayChoice[], words: 'starts' | 'ends', current: string | null) =>
    choices.map((value) => ({ value, label: value === 'current' ? dayWords(current!) : t(value === 'pick' ? 'you.fact.ends.pick' : `you.fact.${words}.${value}`) }));
  return (
    <>
      <RowGroup>
        <MenuRow
          title={t('facts.page.showMe')}
          value={card.level}
          options={(['low', 'medium', 'high'] as const).map((value) => ({ value, label: t(LEVEL_WORDS[value]) }))}
          onChange={(level) => void edit({ level })}
        />
        <MenuRow<DayChoice>
          title={t('you.fact.starts.title')}
          value={card.startsAt ? 'current' : 'now'}
          options={options(startChoices(card.startsAt, weekBefore, card.endsAt), 'starts', card.startsAt)}
          onChange={(c) => day('startsAt', c)}
        />
        <MenuRow<DayChoice>
          title={t('you.fact.ends.title')}
          value={card.endsAt ? 'current' : 'never'}
          options={options(endChoices(card.endsAt), 'ends', card.endsAt)}
          onChange={(c) => day('endsAt', c)}
        />
      </RowGroup>
      <Places page={page} edit={edit} />
      {picking && (
        <DaySheet
          title={t(picking === 'startsAt' ? 'you.fact.starts.title' : 'you.fact.ends.title')}
          value={card[picking] ?? ''}
          min={dayFromToday(0)}
          max={picking === 'startsAt' ? (card.endsAt ?? undefined) : undefined}
          onClose={() => setPicking(null)}
          onPick={(picked) => {
            setPicking(null);
            void edit({ [picking]: picked } as FactEdit);
          }}
        />
      )}
    </>
  );
}
