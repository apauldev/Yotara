import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { accounts, sessions, users, verifications } from '../db/schema.js';
import {
  getAppBaseUrl,
  getFrontendResetUrl,
  getFrontendVerificationUrl,
  getTrustedOrigins,
} from './auth-origins.js';
import { devMode, isLocalDevMode } from './dev-mode.js';
import { localAccountsEnabled } from './local-accounts.js';
import { assertAuthSecretConfigured } from './auth-secret.js';
import { storeResetLink } from './dev-reset-store.js';
import { isProductionLikeEnv } from './runtime-env.js';
import { SESSION_FRESH_AGE_SECONDS } from './session-policy.js';
import { revokeAllApiTokensForUser } from '../services/api-token-service.js';

const appBaseUrl = getAppBaseUrl();
const trustedOrigins = getTrustedOrigins();
const useSecureCookies = isProductionLikeEnv() || appBaseUrl.startsWith('https://');

/**
 * Whether email verification is required for sign-in.
 *
 * Always false in dev mode (which flips the require-email flag and prevents
 * email validation from impeding local/test work). Otherwise true outside
 * explicit development/test (fail closed), or in dev/test when
 * REQUIRE_EMAIL_VERIFICATION=true. False otherwise — explicit dev/test default
 * keeps registration frictionless.
 *
 * This is the single source of truth for gating: auth config, the runtime flag
 * exposed to the frontend, and the unverified-account cleanup all read it.
 */
export function emailVerificationRequired(): boolean {
  if (devMode()) {
    return false;
  }
  if (localAccountsEnabled()) {
    return false;
  }
  return isProductionLikeEnv() || process.env['REQUIRE_EMAIL_VERIFICATION'] === 'true';
}

// Evaluated at module load so the guard runs before the server serves traffic.
assertAuthSecretConfigured();

const isLocalAccounts = localAccountsEnabled();

export const auth = betterAuth({
  baseURL: appBaseUrl,
  basePath: '/auth',
  trustedOrigins,
  database: drizzleAdapter(db, {
    provider: 'sqlite',
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  user: {
    additionalFields: {
      passwordSetupRequired: {
        type: 'boolean',
        required: false,
        defaultValue: false,
        returned: true,
        // Set only by the verified email-first signup hook and cleared by
        // /me/password/set. If clients could write it through Better Auth's
        // /auth/update-user, any session holder could flip it on and reset the
        // password without knowing the current one.
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user, context) => {
          if (localAccountsEnabled()) {
            throw new Error('Account registration is disabled in local accounts mode.');
          }
          if (
            emailVerificationRequired() &&
            context?.request?.url.includes('/auth/sign-up/email')
          ) {
            return { data: { ...user, passwordSetupRequired: true } };
          }
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: emailVerificationRequired(),
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 3600, // 1 hour (matches email copy)
    ...(isLocalAccounts
      ? {}
      : {
          sendResetPassword: async ({
            user,
            url,
          }: {
            user: { email: string; name: string };
            url: string;
          }) => {
            const frontendUrl = getFrontendResetUrl(url);
            const { sendPasswordResetEmail } = await import('./email.js');
            // The email must link straight to the frontend, not the API's
            // redirect-based callback route (whose empty-callbackURL failure mode
            // dead-ends on /auth/error?error=INVALID_TOKEN).
            await sendPasswordResetEmail(user, frontendUrl);
            // In dev mode, stash the URL so the frontend can show it directly
            // instead of forcing the developer to dig through server logs.
            if (isLocalDevMode()) {
              storeResetLink(user.email, frontendUrl);
            }
          },
          onPasswordReset: async ({ user }) => {
            // Verified email-first accounts that lose their session (e.g. idle
            // expiry or SESSION_ABSOLUTE_MAX_DAYS) before calling
            // /me/password/set cannot sign in while passwordSetupRequired=true.
            // Completing a reset sets a real user-chosen password, so clear the
            // flag to restore self-service sign-in.
            db.update(users)
              .set({ passwordSetupRequired: false, updatedAt: new Date() })
              .where(
                and(
                  eq(users.id, user.id),
                  eq(users.emailVerified, true),
                  eq(users.passwordSetupRequired, true),
                ),
              )
              .run();
            revokeAllApiTokensForUser(user.id);
          },
        }),
  },
  emailVerification: {
    // 15-minute verification link (matches the email copy).
    expiresIn: 900,
    // Auto-create a session once the email link is clicked, so the user can
    // set a real password immediately (the account starts with a throwaway
    // placeholder password).
    autoSignInAfterVerification: true,
    ...(isLocalAccounts
      ? {}
      : {
          sendVerificationEmail: async ({
            user,
            url,
          }: {
            user: { email: string; name: string };
            url: string;
          }) => {
            const { sendVerificationEmail } = await import('./email.js');
            await sendVerificationEmail(user, getFrontendVerificationUrl(url));
          },
        }),
  },
  advanced: {
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax',
      secure: useSecureCookies,
    },
    useSecureCookies,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh after 24 hours
    freshAge: SESSION_FRESH_AGE_SECONDS, // 24 hours for sensitive ops
  },
});
