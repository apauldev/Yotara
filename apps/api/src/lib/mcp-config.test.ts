import assert from 'node:assert/strict';
import test from 'node:test';
import { mcpServerEnabled, parseMcpEnabledEnv } from './mcp-config.js';

test('parseMcpEnabledEnv defaults to true when unset or empty and accepts true/false', () => {
  assert.equal(parseMcpEnabledEnv(undefined), true);
  assert.equal(parseMcpEnabledEnv(''), true);
  assert.equal(parseMcpEnabledEnv('   '), true);
  assert.equal(parseMcpEnabledEnv('true'), true);
  assert.equal(parseMcpEnabledEnv('TRUE'), true);
  assert.equal(parseMcpEnabledEnv(' false '), false);
  assert.equal(parseMcpEnabledEnv('FALSE'), false);
});

test('parseMcpEnabledEnv rejects typos and non-boolean values loudly', () => {
  for (const invalid of ['fasle', 'yes', 'no', '1', '0']) {
    assert.throws(() => parseMcpEnabledEnv(invalid), /Invalid MCP_ENABLED/);
  }
});

test('mcpServerEnabled reads process.env.MCP_ENABLED dynamically', () => {
  const prev = process.env['MCP_ENABLED'];
  try {
    delete process.env['MCP_ENABLED'];
    assert.equal(mcpServerEnabled(), true);

    process.env['MCP_ENABLED'] = 'false';
    assert.equal(mcpServerEnabled(), false);

    process.env['MCP_ENABLED'] = 'true';
    assert.equal(mcpServerEnabled(), true);

    process.env['MCP_ENABLED'] = 'typo';
    assert.throws(() => mcpServerEnabled(), /Invalid MCP_ENABLED/);
  } finally {
    if (prev === undefined) delete process.env['MCP_ENABLED'];
    else process.env['MCP_ENABLED'] = prev;
  }
});
