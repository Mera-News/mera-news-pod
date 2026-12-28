'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { PhoneHeader } from '@/components/phone/ui';
import { useApi, useConnection, type Status } from '@/components/session';
import { AiServiceSection, AppearanceSection, DigestSection, KeepRunningSection, PodSection, SignOutSection } from '@/components/settings';
import { AgentSection } from '@/components/settings/agent';
import { NewsSourceSection } from '@/components/settings/news-source';
import { RemoveSection } from '@/components/settings/remove';
import { UpdateSection } from '@/components/settings/update';
import { TopBar } from '@/components/top-bar';
import { usePhone } from '@/lib/use-phone';

const INDEX = [
  ['source', 'News source and AI'],
  ['login', 'Start when my computer starts'],
  ['agent', 'Connect an AI agent'],
  ['appearance', 'Appearance'],
  ['update', 'Update'],
  ['remove', 'Remove Mera News'],
] as const;

export default function SettingsPage() {
  const c = useConnection();
  return c.kind === 'ready' ? <Settings initial={c.status} /> : null;
}

function Settings({ initial }: { initial: Status }) {
  const get = useApi();
  const [status, setStatus] = useState(initial);
  const phone = usePhone();
  const load = useCallback(() => void get<Status>('/api/status/').then(setStatus, () => undefined), [get]);
  useEffect(load, [load]);
  // A link to a group (#agent) lands on it once the page has drawn.
  useEffect(() => {
    if (location.hash.length > 1 && location.hash !== '#ai') document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [phone]);

  // Each group wraps the existing sections; the wrapper carries the anchor the index and links use.
  const group = (id: string, children: ReactNode) => (
    <div key={id} id={id === 'appearance' ? undefined : id} className="flex scroll-mt-24 flex-col gap-10">
      {children}
    </div>
  );
  const sections = [
    group('source', (
      <>
        <NewsSourceSection />
        <AiServiceSection status={status} onSaved={load} />
        <PodSection status={status} />
      </>
    )),
    group('login', <KeepRunningSection />),
    group('agent', (
      <>
        <AgentSection />
        <DigestSection />
      </>
    )),
    group('appearance', <AppearanceSection />),
    group('update', <UpdateSection />),
    group('signout', <SignOutSection />),
    group('remove', <RemoveSection />),
  ];

  if (phone) {
    return (
      <>
        <PhoneHeader>
          <h1 className="text-[22px] font-bold">Settings</h1>
        </PhoneHeader>
        <div className="flex flex-col gap-10 px-4 pt-4 pb-6">{sections}</div>
      </>
    );
  }
  return (
    <>
      <TopBar>
        <h1 className="text-[15px] font-semibold tracking-[-0.01em]">Settings</h1>
      </TopBar>
      <div className="flex gap-12 px-7 pt-8 pb-12">
        <nav aria-label="Settings sections" className="sticky top-[92px] hidden h-fit w-[220px] shrink-0 flex-col gap-1 lg:flex">
          {INDEX.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-[8px] px-3 py-2 text-[14px] text-muted-foreground hover:bg-muted hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex w-full max-w-[720px] flex-col gap-10">{sections}</div>
      </div>
    </>
  );
}
