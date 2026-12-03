/**
 * Cross-platform entry point for the API dev server.
 *
 * Fail-closed boot guards treat an unset NODE_ENV as production-like, so local
 * dev needs a `development` default — but an explicitly set value (production,
 * staging, or anything else) must survive so the guards still do their job.
 * Doing this in Node rather than in a shell assignment keeps `pnpm dev:api`
 * working on cmd/PowerShell as well as POSIX shells.
 */
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api');

/** Default NODE_ENV for local dev without overriding an explicit value. */
export function devEnvironment(env) {
  return { ...env, NODE_ENV: env.NODE_ENV ?? 'development' };
}

export function runDev() {
  const env = devEnvironment(process.env);
  process.env['NODE_ENV'] = env['NODE_ENV'];

  const child = spawn('pnpm', ['exec', 'tsx', 'watch', 'src/server.ts'], {
    cwd: apiDir,
    env,
    stdio: 'inherit',
    // pnpm uses cmd.exe/PowerShell on Windows; the command needs a shell there.
    shell: process.platform === 'win32',
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
  child.on('error', (error) => {
    console.error(error);
    process.exit(1);
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runDev();
}
