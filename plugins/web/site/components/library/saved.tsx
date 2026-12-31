'use client';

// Read later and Archive: compact cards under the app's groups.
import { ArticleCard } from '@/components/article/card';
import { PaneHeader } from '@/components/shell/panes';
import { Button } from '@/components/ui/button';
import { ChipMenu } from '@/components/ui/chip-menu';
import { Empty } from '@/components/ui/empty';
import { Icon } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { Menu, MenuItem } from '@/components/ui/menu';
import { RowSkeleton } from '@/components/ui/skeleton';
import { useAddress } from '@/lib/address';
import { useWrite, type Read, type SavedGroupBy, type SavedPage } from '@/lib/api';
import { say, t } from '@/lib/i18n';
import { openSheet } from '@/lib/sheets';
import { toast } from '@/lib/toast';
import { Failed } from './parts';
import { cn } from '@/lib/utils';

export interface SavedListProps {
  read: Read<SavedPage>;
  archive: boolean;
  /** The article the address names, and the one the pane beside shows unasked. */
  open: string | null;
  preview: string | null;
  /** With a menu pane, Archive is its own row there. */
  menu: boolean;
  onOpen(id: string): void;
}

export function SavedList({ read, archive, open, preview, menu, onOpen }: SavedListProps) {
  const post = useWrite();
  const { go } = useAddress();
  const { data } = read;
  const rows = !!data?.total;

  const group = (by: SavedGroupBy) =>
    void post('/api/library/group/', { by }).then(
      () => read.reload(),
      () => toast({ tone: 'error', title: t('articleMenu.actionFailed') }),
    );

  const groups = [
    { value: 'newest', label: t('library.saved.groupNewest'), icon: 'schedule' },
    { value: 'facts', label: t('you.profile.facts'), icon: 'person-outline' },
    { value: 'priority', label: t('library.saved.groupPriority'), icon: 'outlined-flag' },
  ] as const;

  return (
    <>
      <PaneHeader
        title={t(archive ? 'library.saved.archive' : 'library.saved.readLater')}
        onBack={archive && !menu ? () => go({ view: null }) : undefined}
        end={
          <>
            {rows &&
              (menu ? (
                <ChipMenu<SavedGroupBy> label={t('library.saved.groupTitle')} value={data.groupBy} options={[...groups]} onChange={group} />
              ) : (
                // The pill would push the other buttons to a second row.
                <Menu
                  label={t('library.saved.groupTitle')}
                  trigger={
                    <button type="button" aria-label={t('library.saved.groupTitle')} title={t('library.saved.groupTitle')} className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface">
                      <Icon name="sort" size={20} />
                    </button>
                  }
                >
                  {groups.map((g) => (
                    <MenuItem key={g.value} icon={g.icon} label={g.label} checked={g.value === data.groupBy} onClick={() => group(g.value)} />
                  ))}
                </Menu>
              ))}
            {!menu && !archive && <IconButton icon="archive" label={t('library.saved.openArchive')} onClick={() => go({ view: 'archive' })} />}
            {rows && <IconButton icon="ios-share" label={t('savedExport.fabA11y')} onClick={() => openSheet({ kind: 'export', what: archive ? 'archive' : 'saved' })} />}
          </>
        }
      />
      <div className={cn('flex w-full max-w-[720px] flex-1 flex-col gap-3 px-4 md:px-5', !rows && data && 'mx-auto')}>
        {!data ? (
          read.error ? (
            <Failed error={read.error} onRetry={() => void read.reload()} />
          ) : (
            <RowSkeleton count={4} />
          )
        ) : !rows ? (
          archive ? (
            <Empty scene="archive" title={t('library.saved.emptyArchiveTitle')} body={t('library.saved.emptyArchiveBody')} />
          ) : (
            <Empty
              scene="saved"
              title={t('savedSuggestions.emptyTitle')}
              body={t('library.saved.emptyBody')}
              action={
                <Button variant="outline" onClick={() => go({ page: 'guides', guide: 'library' }, { path: '/settings/' })}>
                  {t('library.saved.learn')}
                </Button>
              }
            />
          )
        ) : (
          data.groups.map((g, i) => (
            <section key={`${data.groupBy} ${i}`} className="flex flex-col gap-3">
              {g.title && <h3 className="line-clamp-2 pt-2 text-body font-semibold text-ink-2">{say(g.title)}</h3>}
              {g.articles.map((a) => (
                <ArticleCard key={a.id} a={a} size="compact" surface="saved" selected={a.id === open ? true : a.id === preview ? 'preview' : undefined} onOpen={() => onOpen(a.id)} />
              ))}
            </section>
          ))
        )}
      </div>
    </>
  );
}
