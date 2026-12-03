import type { Provider } from '@angular/core';
import { SANITIZE, provideMarkdown } from 'ngx-markdown';
import DOMPurify from 'dompurify';

/**
 * Markdown is rendered into the DOM with `[innerHTML]`, so the sanitizer must
 * be an explicit allowlist. A bare `DOMPurify.sanitize()` also permits form
 * controls, `style`, `id`, and `name`, which are unnecessary for markdown and
 * become dangerous as soon as a task or note is shared with another user.
 *
 * The tag list covers what a markdown renderer emits: headings, emphasis,
 * links, images, lists, code, quotes, rules, and tables. `span`/`div` with a
 * `class` are kept for syntax-highlighted code.
 */
const ALLOWED_TAGS = [
  'a',
  'blockquote',
  'br',
  'code',
  'del',
  'div',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'ul',
];

const ALLOWED_ATTR = ['alt', 'class', 'href', 'src', 'title'];

export function sanitizeMarkdown(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR });
}

export const MARKDOWN_UI_PROVIDERS: Provider[] = [
  ...provideMarkdown(),
  {
    provide: SANITIZE,
    useValue: sanitizeMarkdown,
  },
];
