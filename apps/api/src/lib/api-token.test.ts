import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  API_TOKEN_DISPLAY_PREFIX_LENGTH,
  API_TOKEN_PREFIX,
  extractBearerToken,
  generateApiToken,
  hashApiToken,
  isApiTokenFormat,
} from './api-token.js';

test('generateApiToken returns yt_pat_ format with 256-bit entropy and matching SHA-256 hash', () => {
  const first = generateApiToken();
  const second = generateApiToken();

  assert.notEqual(first.secret, second.secret);
  assert.ok(first.secret.startsWith(API_TOKEN_PREFIX));
  assert.equal(first.secret.length, API_TOKEN_PREFIX.length + 43);
  assert.equal(first.tokenPrefix, first.secret.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH));
  assert.equal(first.tokenHash, hashApiToken(first.secret));
  assert.equal(first.tokenHash, createHash('sha256').update(first.secret, 'utf8').digest('hex'));
  assert.equal(isApiTokenFormat(first.secret), true);
});

test('extractBearerToken parses case-insensitive Bearer headers without backtracking', () => {
  assert.deepEqual(extractBearerToken(undefined), { present: false, token: '' });
  assert.deepEqual(extractBearerToken(['Bearer a', 'Bearer b']), { present: true, token: '' });
  assert.deepEqual(extractBearerToken('Basic abc'), { present: false, token: '' });
  assert.deepEqual(extractBearerToken('BearerToken abc'), { present: false, token: '' });
  assert.deepEqual(extractBearerToken('Bearer'), { present: true, token: '' });
  assert.deepEqual(extractBearerToken('bearer   '), { present: true, token: '' });
  assert.deepEqual(extractBearerToken('  bEaReR \t yt_pat_example  '), {
    present: true,
    token: 'yt_pat_example',
  });
  const longSpaces = `Bearer ${' '.repeat(50_000)}tok`;
  assert.deepEqual(extractBearerToken(longSpaces), { present: true, token: 'tok' });
});

test('isApiTokenFormat rejects malformed tokens', () => {
  const valid = generateApiToken().secret;
  assert.equal(isApiTokenFormat(''), false);
  assert.equal(isApiTokenFormat('yt_pat_short'), false);
  assert.equal(isApiTokenFormat(`other_${valid.slice(API_TOKEN_PREFIX.length)}`), false);
  assert.equal(isApiTokenFormat(`${valid}x`), false);
  assert.equal(isApiTokenFormat(` ${valid}`), false);
  assert.equal(isApiTokenFormat(`${valid} `), false);
});
