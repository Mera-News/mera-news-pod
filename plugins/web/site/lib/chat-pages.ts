// What the Mera button opens at each address, and what the panel offers there: the Mera News app's page
// hints (its mera-button/mera-pages), minus the ones that need web search.
import type { ChatOpen } from './chat';
import { t } from './i18n';

/** A tap fills the box, or sends at once. */
export interface Starter {
  label: string;
  fill?: string;
  send?: string;
}
export interface PageChat {
  /** Drawn by the page until the first message; it costs no model call. */
  intro: string;
  starters: Starter[];
  /** The sentence copied for a connected AI app. */
  copy: string;
  /** The first chat ever opens with the welcome here. */
  welcome: boolean;
  /** "Mera can make mistakes", which the app shows on article and story chats. */
  notice: boolean;
}
export interface PageExtra {
  /** The fact a fact page is about. */
  statement?: string;
  /** The article was picked for the person. */
  pick?: boolean;
}

/** The article in the reader pane first, then what the address shows. */
export function chatAt(path: string, get: (key: string) => string | null): ChatOpen {
  const article = get('article');
  if (article) return { article };
  if (get('publication') || get('name')) return { page: 'world' };
  if (path === '/') {
    if (get('page') !== 'profile') return { page: 'feed' };
    const fact = get('fact');
    if (fact) return { page: 'interest', subject: fact };
    return { page: get('view') === 'publications' ? 'sources' : 'facts' };
  }
  if (path === '/stories/') return { page: 'stories' };
  if (path === '/explore/' || path === '/search/') return { page: 'world' };
  if (path === '/library/') return { page: 'library' };
  return { page: path === '/settings/' ? 'settings' : 'feed' };
}

const fill = (key: string): Starter => ({ label: t(key), fill: t(key) });
const send = (key: string): Starter => ({ label: t(key), send: t(`${key}Message`) });
const today = () => t('web.chat.copy.today');

export function chatFor(open: ChatOpen, { statement, pick }: PageExtra = {}): PageChat {
  const base = { welcome: false, notice: false };
  if ('article' in open)
    return {
      ...base,
      notice: true,
      intro: t(pick ? 'articleFeedback.intro' : 'articleFeedback.introArticle'),
      starters: [send(pick ? 'articleFeedback.chipWhy' : 'articleFeedback.chipMoreLikeThis'), send('articleFeedback.chipDontWant')],
      copy: today(),
    };
  const page = 'followStory' in open ? 'stories' : open.page;
  switch (page) {
    case 'feed':
      return {
        ...base,
        welcome: true,
        intro: t('meraIntro.feed'),
        starters: [fill('meraHints.feed.moreNews'), fill('meraHints.feed.addHome'), { label: t('meraHints.stories.follow'), fill: t('meraDraft.followStory') }],
        copy: t('web.chat.copy.feed'),
      };
    case 'interest':
      return {
        ...base,
        intro: t('meraIntro.interest'),
        starters: statement
          ? [
              { label: t('meraHints.interest.change'), fill: t('meraDraft.changeInterest', { statement }) },
              { label: t('meraHints.interest.remove'), fill: t('meraDraft.removeInterest', { statement }) },
            ]
          : [],
        copy: statement ? t('web.chat.copy.interest', { statement }) : t('web.chat.copy.facts'),
      };
    case 'facts':
    case 'profile':
      return { ...base, welcome: true, intro: t('meraIntro.facts'), starters: [fill('meraHints.facts.change'), fill('meraHints.facts.remove')], copy: t('web.chat.copy.facts') };
    case 'stories':
      return { ...base, notice: true, intro: t('trackedStories.followChatIntro'), starters: [fill('meraHints.stories.follow'), fill('meraHints.stories.name')], copy: t('web.chat.copy.stories') };
    case 'world':
      return { ...base, intro: t('meraIntro.world'), starters: [fill('meraHints.world.family')], copy: t('web.chat.copy.world') };
    case 'sources':
      return { ...base, intro: t('meraIntro.sources'), starters: [fill('meraHints.sources.whatFollow')], copy: today() };
    case 'library':
    case 'checks':
      return { ...base, intro: t('meraIntro.library'), starters: [fill('meraHints.library.likeToRead')], copy: today() };
    default:
      // The app's "How is my data handled?" is left out: its answer describes the phone app, not this website.
      return { ...base, intro: t('meraIntro.settings'), starters: [fill('meraHints.settings.whatCanYouDo')], copy: today() };
  }
}

export const chatPage = (path: string, get: (key: string) => string | null, extra?: PageExtra): PageChat & { open: ChatOpen } => {
  const open = chatAt(path, get);
  return { open, ...chatFor(open, extra) };
};
