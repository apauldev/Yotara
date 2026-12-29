import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  API_TOKEN_DISPLAY_PREFIX_LENGTH,
  API_TOKEN_PREFIX,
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

test('isApiTokenFormat rejects malformed tokens', () => {
  const valid = generateApiToken().secret;
  assert.equal(isApiTokenFormat(''), false);
  assert.equal(isApiTokenFormat('yt_pat_short'), false);
  assert.equal(isApiTokenFormat(`other_${valid.slice(API_TOKEN_PREFIX.length)}`), false);
  assert.equal(isApiTokenFormat(`${valid}x`), false);
  assert.equal(isApiTokenFormat(` ${valid}`), false);
  assert.equal(isApiTokenFormat(`${valid} `), false);
});
