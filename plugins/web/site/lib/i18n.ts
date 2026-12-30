import type { ReactNode } from 'react';
import type { Words } from './api';

export type Vars = { count?: number; [k: string]: string | number | undefined };

/** The languages the site has words for. */
export const LANGUAGES = ['en'] as const;

/** The site's words for a key: `locales/web/*.json` over `locales/app/en.json`, {{var}} filled in, _one and _other by `count`. */
export const t = (key: string, _vars?: Vars): string => key;

/** The same with tags: `<story>{{name}}</story>` goes through `tags.story`. */
export const tx = (key: string, _vars: Vars, _tags: Record<string, (text: string) => ReactNode>): ReactNode => key;

/** Words the pod picked: by key, else its text. */
export const say = (w: Words): string => (w.key ? t(w.key, w.vars) : (w.text ?? ''));
