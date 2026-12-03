import type { ValueProvider } from '@angular/core';
import { SANITIZE } from 'ngx-markdown';
import { MARKDOWN_UI_PROVIDERS, sanitizeMarkdown } from './markdown.providers';

describe('markdown sanitizer', () => {
  it('keeps markdown markup but drops form controls, style, id and name (SEC-9)', () => {
    const html =
      '<h1>Title</h1>' +
      '<p>text <strong>bold</strong> <a href="https://example.com">link</a></p>' +
      '<form id="f" name="form"><input name="email" value="victim"></form>' +
      '<style>body { display: none }</style><script>alert(1)</script>';

    const output = sanitizeMarkdown(html);

    expect(output).toContain('<h1>Title</h1>');
    expect(output).toContain('<strong>bold</strong>');
    expect(output).toContain('href="https://example.com"');
    expect(output).not.toContain('<form');
    expect(output).not.toContain('<input');
    expect(output).not.toContain('<style');
    expect(output).not.toContain('<script');
    expect(output).not.toContain(' id=');
    expect(output).not.toContain(' name=');
  });

  it('is the sanitizer provided for ngx-markdown', () => {
    const provider = MARKDOWN_UI_PROVIDERS.find(
      (candidate): candidate is ValueProvider =>
        typeof candidate === 'object' && 'provide' in candidate && candidate.provide === SANITIZE,
    );

    expect(provider?.useValue).toBe(sanitizeMarkdown);
  });
});
