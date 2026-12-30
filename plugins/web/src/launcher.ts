// Update, remove and the news server's download, all done by the launcher that runs this pod. The launcher's process id never leaves here.
import { appHome, askLauncher, controlRequest, readLauncherState, supervised } from './app-home';
import { NewsError } from './news';

const notSupervised = () => new NewsError('not_supervised', 'Mera News was not started by its launcher, so it cannot do this itself.', 'Use the command you installed it with.');

/** The launcher's own views and refusals pass through; a launcher that cannot be asked gets one sentence. */
async function newsServer(method: 'GET' | 'POST', route: string): Promise<Record<string, unknown>> {
  try {
    return (await controlRequest(appHome(), method, route)) as Record<string, unknown>;
  } catch (e) {
    if (typeof (e as { next?: unknown }).next === 'string') throw e;
    throw new NewsError('launcher_unreachable', 'Mera News could not do that now.', 'Restart Mera News and try again.');
  }
}

async function act(route: string) {
  if (!supervised()) throw notSupervised();
  return newsServer('POST', route);
}

export function createLauncher() {
  const reads: Record<string, () => Promise<unknown>> = {
    '/api/update/': async () => {
      const u = readLauncherState(appHome()).update;
      return { supervised: supervised(), version: u?.current || null, latest: u?.latest ?? null, failed: u?.failed ?? null };
    },
    '/api/news-server/': async () => (supervised() ? { supervised: true, ...(await newsServer('GET', '/news-server')) } : { supervised: false }),
  };
  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    async '/api/update/'() {
      if (!supervised()) throw notSupervised();
      const u = readLauncherState(appHome()).update;
      if (!u?.latest || u.latest === u.current) throw new NewsError('up_to_date', 'Mera News is up to date.', 'There is nothing to do.');
      if (!askLauncher({ meraNews: 'update' })) throw notSupervised();
      return { updating: true };
    },
    async '/api/remove/'(body) {
      if (typeof body.deleteData !== 'boolean') throw new NewsError('bad_input', 'Say whether to delete your data too.', 'Reload the page and try again.');
      if (!supervised() || !askLauncher({ meraNews: 'uninstall', deleteData: body.deleteData })) throw notSupervised();
      return { removing: true };
    },
    '/api/news-server/download/': () => act('/news-server/download'),
    '/api/news-server/cancel/': () => act('/news-server/cancel'),
    async '/api/news-server/remove/'(body) {
      if (typeof body.deleteData !== 'boolean') throw new NewsError('bad_input', 'Say whether to delete your news and sources too.', 'Reload the page and try again.');
      return act(`/news-server/remove?deleteData=${Number(body.deleteData)}`);
    },
    async '/api/news-server/settings/'(body) {
      const every = body.everyMinutes;
      if (every !== null && !(Number.isInteger(every) && (every as number) >= 30 && (every as number) <= 1440)) {
        throw new NewsError('bad_input', 'Choose every 30 minutes to once a day, or only when you ask.', 'Reload the page and try again.');
      }
      return act(`/news-server/settings?everyMinutes=${every ?? 0}`);
    },
    '/api/news-server/restart/': () => act('/news-server/restart'),
    async '/api/news-server/delete-old/'(body) {
      if (![7, 30, 90].includes(body.days as number)) throw new NewsError('bad_input', 'Choose 7, 30 or 90 days.', 'Reload the page and try again.');
      return act(`/news-server/delete-old?days=${body.days}`);
    },
  };
  return { reads, writes };
}
