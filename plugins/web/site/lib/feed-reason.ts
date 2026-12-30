// Why a publication could not be fetched, in the reader's words.
import { t } from './i18n';

const CONNECTION = /did not answer within|ENOTFOUND|ECONN|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT/;
const k = 'web.newsServer.reason';

/** Why a publication could not be fetched, as one sentence. `status` and `reason` are the news server's. `byItself`: it fetches again without being asked. */
export function feedReason(status: string, reason: string | null, byItself: boolean): string {
  if (status === 'refused') return t(`${k}.private`);
  const text = reason ?? '';
  if (/Not an RSS or Atom feed|The feed has no items/.test(text)) return t(`${k}.noList`);
  const code = /^HTTP (\d{3})/.exec(text)?.[1];
  const sentence = code
    ? t(`${k}.${code === '404' || code === '410' ? 'notFound' : ['401', '403', '406', '429'].includes(code) ? 'refused' : 'error'}`, { code })
    : t(`${k}.${CONNECTION.test(text) ? 'noAnswer' : 'other'}`);
  return byItself ? `${sentence} ${t(`${k}.again`)}` : sentence;
}
