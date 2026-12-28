'use client';

import { useEffect, useState } from 'react';
import { ApiError, useApi, usePost } from '@/components/session';
import { Button } from '@/components/ui/button';
import { agentLines } from '@/lib/agent-lines';

interface Agent {
  command: string | null;
  args: string[];
  platform: string;
  mcpUrl: string | null;
  mcpb: string;
}

const PLUGINS_GUIDE = 'https://github.com/Mera-News/mera-news-pod/blob/main/docs/plugins.md';

export function AgentSection() {
  const get = useApi();
  const post = usePost();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [tab, setTab] = useState('desktop');
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => void get<Agent>('/api/agent/').then(setAgent, () => undefined), [get]);
  if (!agent) return null;

  const lines = agentLines(agent.command === null ? null : { command: agent.command, args: agent.args }, agent.platform, agent);
  const line = lines.find((l) => l.id === tab) ?? lines[0];
  const text = line.id === 'other' && token ? line.text.replace('<token>', token) : line.text;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The clipboard can be blocked; the text stays selectable in the box.
    }
  };
  const showToken = async () => {
    setError(null);
    try {
      setToken((await post<{ token: string }>('/api/agent/token/', {})).token);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError('Mera News could not answer.', 'Try again in a minute.'));
    }
  };

  return (
    <section id="agent" aria-labelledby="agent-title" className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <div>
        <h2 id="agent-title" className="text-[17px] font-semibold tracking-[-0.01em]">
          Connect an AI agent
        </h2>
        <p className="mt-1 max-w-[60ch] text-pretty text-muted-foreground">Add Mera News to the AI app you use, so it can read your news and your profile.</p>
      </div>
      <div role="tablist" aria-label="AI apps" className="flex flex-wrap gap-2">
        {lines.map((l) => (
          <Button key={l.id} role="tab" aria-selected={l.id === line.id} variant={l.id === line.id ? 'default' : 'outline'} size="sm" onClick={() => { setTab(l.id); setCopied(false); }}>
            {l.name}
          </Button>
        ))}
      </div>
      <div role="tabpanel" className="flex flex-col gap-2">
        {line.kind === 'download' ? (
          <a href={line.text} className="self-start text-[14px] underline">
            Download the Mera News extension
          </a>
        ) : (
          <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded-[8px] bg-muted p-3 font-mono text-[12px]">{text}</pre>
        )}
        {line.hint && <p className="text-[13px] text-muted-foreground">{line.hint}</p>}
        <div className="flex gap-2">
          {line.kind !== 'download' && (
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          )}
          {line.id === 'other' && !token && (
            <Button variant="outline" size="sm" onClick={() => void showToken()}>
              Show token
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-[13px]">
            <span className="font-medium">{error.message}</span> <span className="text-muted-foreground">{error.next}</span>
          </p>
        )}
      </div>
      {agent.command === null && <p className="text-[13px] text-muted-foreground">Install Mera News with its one command to connect other agents.</p>}
      <a href={PLUGINS_GUIDE} target="_blank" rel="noreferrer" className="self-start text-[14px] underline">
        Build your own page
      </a>
    </section>
  );
}
