// What a page may say about where the reader's words to Mera go.
import { localHost } from '@/components/settings/logic';
import { t } from '@/lib/i18n';

interface Ai {
  host: string;
  model: string;
  relevanceModel: string;
}

// The pod's CLOUD_MODEL (src/ai-providers.ts): a program here can run a model on its maker's servers.
const cloud = (ai: Ai) => localHost(ai.host) && [ai.model, ai.relevanceModel].some((m) => /[:-]cloud$/.test(m.trim()));
const runsHere = (ai: Ai) => localHost(ai.host) && !cloud(ai);

/** `ownNews`: the news server is the reader's own, on this computer, so nothing Mera reads out of the words leaves it. */
export function aiLine(ai: Ai, ownNews: boolean): string {
  if (cloud(ai)) return t('web.settings.ai.cloud');
  if (!localHost(ai.host)) return t('web.settings.ai.goesTo', { host: ai.host });
  return t(ownNews ? 'web.settings.ai.staysOwn' : 'web.settings.ai.stays');
}

/** The last paragraph of Mera's first words. */
export const welcomeKey = (ai: Ai, ownNews: boolean): string =>
  !runsHere(ai) ? 'web.chat.welcomeShare' : ownNews ? 'web.chat.welcomeShareLocal' : 'web.chat.welcomeShareNews';
