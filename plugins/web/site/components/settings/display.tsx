'use client';

// Display: the app's three groups. All but the opening tab are kept in this browser.
import { useState, type ReactNode } from 'react';
import { setLite } from '@/components/motion/use-runs';
import { Problem } from '@/components/settings/ai-form';
import { MenuRow, RowGroup, SwitchRow } from '@/components/ui/row-group';
import { useRead, useWrite, type Prefs } from '@/lib/api';
import { currentAppearance, currentTextSize, setAppearance, setTextSize, type Appearance, type TextSize } from '@/lib/appearance';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SIZE_KEYS } from './menu';
import { Radios, Screen, store, storedChanged, useAct, useStored } from './parts';

const SIZES: [TextSize, number][] = [['compact', 0.9], ['default', 1], ['large', 1.15], ['larger', 1.3]];
const TABS: [Prefs['startupTab'], string][] = [['feed', 'tabs.deck'], ['stories', 'nav.page.stories'], ['explore', 'tabs.exploreTitle'], ['library', 'tabs.library']];

const disc = (dark: boolean) => <span aria-hidden className={cn('size-9 rounded-full border border-line', dark ? 'bg-[#1d1d1d]' : 'bg-[#d4d4d4]')} />;

export function DisplayScreen(): ReactNode {
  const prefs = useRead<Prefs>('/api/prefs/');
  const write = useWrite();
  const act = useAct();
  const [picked, setPicked] = useState<Prefs['startupTab'] | null>(null);
  useStored('mera-news-appearance');
  useStored('mera-text-size');
  const lite = useStored('mera-lite') === '1';
  const blur = useStored('mera-blur') === '1';
  const look = useStored('mera-button-look');
  // Until picked, the button takes the disc that stands out on the theme.
  const themeLook = globalThis.document?.documentElement.dataset.theme === 'light' ? 'dark' : 'light';

  const openOn = async (tab: Prefs['startupTab']) => {
    setPicked(tab);
    await act.run(async () => {
      await write('/api/prefs/', { startupTab: tab });
      await prefs.reload();
    });
    // Saved or not, the pod's answer is what shows.
    setPicked(null);
  };

  return (
    <Screen title={t('display.screenTitle')}>
      <RowGroup title={t('display.sectionText')}>
        <div className="flex flex-col gap-3 p-3">
          <p aria-hidden className="text-body">
            {t('display.textSizeTitle')}
          </p>
          <Radios
            label={t('display.textSizeTitle')}
            value={currentTextSize()}
            options={SIZES.map(([value, scale]) => ({
              value,
              label: t(SIZE_KEYS[value]),
              glyph: (
                <span aria-hidden style={{ fontSize: Math.round(14 * scale) }}>
                  A
                </span>
              ),
            }))}
            onChange={(size: TextSize) => {
              setTextSize(size);
              storedChanged();
            }}
          />
          <div>
            <p className="text-title">{t('display.textSizePreviewHeadline')}</p>
            <p className="text-small text-ink-2">{t('display.textSizePreviewBody')}</p>
          </div>
        </div>
      </RowGroup>

      <RowGroup title={t('display.sectionVisuals')}>
        <div className="flex flex-col gap-2 p-3">
          <p aria-hidden className="text-body">
            {t('display.appearanceTitle')}
          </p>
          <Radios
            label={t('display.appearanceTitle')}
            value={currentAppearance()}
            options={[
              { value: 'system', label: t('web.settings.display.system') },
              { value: 'light', label: t('display.appearanceLight') },
              { value: 'dark', label: t('display.appearanceDark') },
            ]}
            onChange={(a: Appearance) => {
              setAppearance(a);
              storedChanged();
            }}
          />
        </div>
        <div className="flex flex-col gap-2 p-3">
          <p aria-hidden className="text-body">
            {t('display.meraButtonTitle')}
          </p>
          <p className="text-small text-ink-2">{t('display.meraButtonHint')}</p>
          <Radios
            label={t('display.meraButtonTitle')}
            value={look === 'light' || look === 'dark' ? look : themeLook}
            options={[
              { value: 'light', label: t('web.settings.display.discLight'), glyph: disc(false) },
              { value: 'dark', label: t('web.settings.display.discDark'), glyph: disc(true) },
            ]}
            onChange={(v: string) => store('mera-button-look', v)}
          />
        </div>
        <SwitchRow title={t('security.blurImagesTitle')} caption={t('display.blurHint')} on={blur} onChange={(on) => store('mera-blur', on ? '1' : null)} />
        <SwitchRow
          title={t('display.liteModeTitle')}
          caption={t('web.settings.display.liteHint')}
          on={lite}
          onChange={(on) => {
            setLite(on);
            storedChanged();
          }}
        />
      </RowGroup>

      <RowGroup title={t('display.sectionStartup')}>
        <MenuRow
          title={t('display.openOn')}
          value={picked ?? prefs.data?.startupTab ?? 'feed'}
          options={TABS.map(([value, key]) => ({ value, label: t(key) }))}
          onChange={(tab) => void openOn(tab)}
        />
      </RowGroup>
      <Problem error={act.error ?? prefs.error} />
    </Screen>
  );
}
