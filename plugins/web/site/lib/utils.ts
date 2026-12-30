import { createCn } from 'cn/config';

// The site's own sizes and corners, or a colour such as `text-ink` would remove `text-body` beside it.
export const cn = createCn({
  extend: {
    classGroups: {
      'font-size': [{ text: ['chip', 'caption', 'small', 'body', 'title', 'headline', 'page', 'article', 'sentence', 'figure'] }],
      rounded: [{ rounded: ['card', 'group', 'dialog', 'chip'] }],
    },
  },
});
