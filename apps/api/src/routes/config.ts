import type { FastifyInstance } from 'fastify';
import { emailVerificationRequired } from '../lib/auth.js';
import { devMode } from '../lib/dev-mode.js';
import { localAccountDomain, localAccountsEnabled } from '../lib/local-accounts.js';
import { mcpServerEnabled } from '../lib/mcp-config.js';

export default async function configRoutes(fastify: FastifyInstance) {
  fastify.get(
    '/config',
    {
      schema: {
        tags: ['meta'],
        summary: 'Get public client configuration',
        response: {
          200: {
            type: 'object',
            required: ['requireEmailVerification', 'devMode'],
            properties: {
              requireEmailVerification: { type: 'boolean' },
              devMode: { type: 'boolean' },
              accountMode: { type: 'string', enum: ['email', 'local'] },
              localAccountDomain: { type: ['string', 'null'] },
              signupsDisabled: { type: 'boolean' },
              passwordResetAvailable: { type: 'boolean' },
              mcpAvailable: { type: 'boolean' },
            },
          },
        },
      },
    },
    async () => {
      const localAccounts = localAccountsEnabled();
      return {
        requireEmailVerification: emailVerificationRequired(),
        devMode: devMode(),
        accountMode: localAccounts ? 'local' : 'email',
        localAccountDomain: localAccounts ? localAccountDomain() : null,
        signupsDisabled: localAccounts,
        passwordResetAvailable: !localAccounts,
        mcpAvailable: mcpServerEnabled(),
      };
    },
  );
}
