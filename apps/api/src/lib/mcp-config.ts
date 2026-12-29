/**
 * Instance-level MCP kill-switch configuration (`MCP_ENABLED`).
 *
 * Per-user `user.mcpEnabled` defaults to `false` and is turned on in the
 * Settings → Integrations wizard. `MCP_ENABLED` stays `true` by default so
 * the wizard works out of the box without editing `.env` or restarting the
 * container; operators who want to forbid MCP server-wide can set
 * `MCP_ENABLED=false`.
 *
 * Strict parsing fails fast on typos (anything outside `undefined`, `''`,
 * `'true'`, `'false'`), matching Yotara's fail-fast config style.
 */
export function parseMcpEnabledEnv(rawValue: string | undefined): boolean {
  if (rawValue === undefined || rawValue.trim() === '') {
    return true;
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }

  throw new Error(
    `Invalid MCP_ENABLED "${rawValue}": must be "true" or "false" (or unset to default to true).`,
  );
}

/**
 * Whether MCP is available at the instance level (`MCP_ENABLED !== 'false'`).
 * Read dynamically so tests can toggle `process.env['MCP_ENABLED']`.
 */
export function mcpServerEnabled(): boolean {
  return parseMcpEnabledEnv(process.env['MCP_ENABLED']);
}

/** Validate `MCP_ENABLED` at module load so typos fail fast at boot. */
export function assertMcpConfigConfigured(): void {
  mcpServerEnabled();
}

assertMcpConfigConfigured();
