import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { devEnvironment } from './api-dev.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('API dev defaults NODE_ENV but preserves an explicit value', () => {
  assert.equal(devEnvironment({}).NODE_ENV, 'development');
  assert.equal(devEnvironment({ NODE_ENV: 'production' }).NODE_ENV, 'production');
  assert.equal(devEnvironment({ NODE_ENV: 'staging' }).NODE_ENV, 'staging');
});

test('API dev script uses the cross-platform wrapper', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'apps/api/package.json'), 'utf8'));
  assert.equal(pkg.scripts.dev, 'node ../../scripts/api-dev.mjs');
});
