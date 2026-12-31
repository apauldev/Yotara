import type { FastifyInstance, FastifyReply } from 'fastify';
import { eq } from 'drizzle-orm';
import { auth } from '../lib/auth.js';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { getCorsOrigins } from '../lib/auth-origins.js';
import {
  getRemainingLockoutSeconds,
  recordFailedAttempt,
  clearAttempts,
} from '../lib/login-lockout.js';
import { checkRateLimitOrThrow } from '../lib/email.js';
import { recordEmailSend } from '../lib/email-rate-limit.js';
import { banIp, isIpBanned } from '../lib/blocked-ips.js';
import { bypassLoginLockout } from '../lib/dev-mode.js';
import { localAccountsEnabled, toLocalEmail } from '../lib/local-accounts.js';
import { shouldValidateSignupEmail, validateSignupEmail } from '../lib/email-validator.js';
import { scanDueNotifications } from '../services/notification-service.js';
import { revokeAllApiTokensForUser } from '../services/api-token-service.js';
import { isValidEmail, normalizeEmail } from '@yotara/shared';
import { normalizeAvatarImage } from '../lib/avatar.js';
import {
  SESSION_NOT_FRESH_MESSAGE,
  isFreshSession,
  revokeSessionIfPastCap,
} from '../lib/session-policy.js';

function toHeaders(source: Record<string, string | string[] | undefined>) {
  const headers = new Headers();

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
      continue;
    }

    headers.set(key, value);
  }

  return headers;
}

function getRequestBody(method: string, body: unknown, headers: Headers) {
  if (method === 'GET' || method === 'HEAD' || body == null) {
    return undefined;
  }

  if (typeof body === 'string') {
    return body;
  }

  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }

  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  return JSON.stringify(body);
}

/** Parse the request body into a Record, handling JSON strings. */
function parseRequestBody(body: unknown): unknown {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body;
}

/** Valid JSON can be a scalar or array — only objects have named fields. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MIN_SIGNUP_PASSWORD_LENGTH = 8;
const MAX_SIGNUP_PASSWORD_LENGTH = 128;

/**
 * Validate email-sending auth payloads before rate limiting records an attempt,
 * so malformed requests carrying a victim's email cannot burn their quota.
 */
function validateEmailActionPayload(
  body: Record<string, unknown>,
  isSignUp: boolean,
): { email: string } | { errorMessage: string } | null {
  const rawEmail = body['email'];
  if (typeof rawEmail !== 'string') {
    return null;
  }

  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { errorMessage: 'Please enter a valid email address.' };
  }

  if (isSignUp) {
    const password = body['password'];
    if (typeof password !== 'string' || password.length < MIN_SIGNUP_PASSWORD_LENGTH) {
      return {
        errorMessage: `Password is too short (minimum ${MIN_SIGNUP_PASSWORD_LENGTH} characters).`,
      };
    }
    if (password.length > MAX_SIGNUP_PASSWORD_LENGTH) {
      return {
        errorMessage: `Password is too long (maximum ${MAX_SIGNUP_PASSWORD_LENGTH} characters).`,
      };
    }
    const name = body['name'];
    if (typeof name !== 'string' || name.trim().length === 0) {
      return { errorMessage: 'Name is required.' };
    }
  }

  return { email };
}

function handleFailedSignIn(clientIp: string, email: string, reply: FastifyReply) {
  const invalidCredentialsMessage = localAccountsEnabled()
    ? 'Invalid username or password.'
    : 'Invalid email or password.';

  if (bypassLoginLockout()) {
    // Dev mode: plain invalid-credentials response — no attempt
    // counting, no lockout messaging.
    return reply.code(401).send({ message: invalidCredentialsMessage });
  }

  const result = recordFailedAttempt(clientIp, email);
  if (result.locked) {
    reply.header('Retry-After', String(result.remainingLockoutSeconds));
    return reply.code(429).send({
      message: `Account locked due to too many failed login attempts. Try again in ${Math.ceil(result.remainingLockoutSeconds / 60)} minutes.`,
      remainingAttempts: 0,
      retryAfterSeconds: result.remainingLockoutSeconds,
    });
  }

  return reply.code(401).send({ message: invalidCredentialsMessage });
}

export function applyCorsHeaders(reply: Pick<FastifyReply, 'header'>, origin: string | undefined) {
  if (!origin || !getCorsOrigins().includes(origin)) {
    return;
  }

  reply.header('access-control-allow-origin', origin);
  reply.header('access-control-allow-credentials', 'true');
  reply.header('vary', 'Origin');
}

export default async function authBridgePlugin(app: FastifyInstance) {
  app.options('/auth/*', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && getCorsOrigins().includes(origin)) {
      applyCorsHeaders(reply, origin);
      reply.header('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE');

      const requestedHeaders = request.headers['access-control-request-headers'];
      if (requestedHeaders) {
        reply.header('access-control-allow-headers', requestedHeaders);
      }
    }

    return reply.code(204).send();
  });

  app.route({
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'],
    url: '/auth/*',
    handler: async (request, reply) => {
      applyCorsHeaders(reply, request.headers.origin);

      const url = new URL(
        request.url,
        `${request.protocol ?? 'http'}://${request.headers.host ?? 'localhost'}`,
      );
      const isSignIn = request.method === 'POST' && url.pathname.startsWith('/auth/sign-in');
      const isSignUp = request.method === 'POST' && url.pathname.startsWith('/auth/sign-up/email');
      const isSignUpPath = request.method === 'POST' && url.pathname.startsWith('/auth/sign-up');
      const isForgetPassword =
        request.method === 'POST' && url.pathname.startsWith('/auth/request-password-reset');
      const isResetPassword =
        url.pathname === '/auth/reset-password' || url.pathname.startsWith('/auth/reset-password/');
      const isSendVerificationEmail =
        request.method === 'POST' && url.pathname === '/auth/send-verification-email';
      const isVerifyEmail =
        url.pathname === '/auth/verify-email' || url.pathname.startsWith('/auth/verify-email/');
      const isChangePassword =
        request.method === 'POST' &&
        (url.pathname === '/auth/change-password' ||
          url.pathname.startsWith('/auth/change-password/'));

      // Client IP is socket-derived unless the connection comes from an
      // explicitly trusted proxy, preventing spoofed forwarding headers from
      // selecting lockout or honeypot-ban keys.
      const clientIp = request.ip ?? 'unknown';

      // Parse body once for all branches
      const parsedBody = parseRequestBody(request.body);
      if (request.method === 'POST' && parsedBody === null) {
        return reply.code(400).send({ message: 'Invalid JSON body' });
      }

      // In local accounts mode, block signup, password-reset request/redemption,
      // and email-verification request/redemption before touching rate-limit or
      // honeypot state (closes pre-switch tokens too).
      if (
        localAccountsEnabled() &&
        (isSignUpPath ||
          isForgetPassword ||
          isResetPassword ||
          isSendVerificationEmail ||
          isVerifyEmail)
      ) {
        const message = isSignUpPath
          ? 'Account registration is disabled in local accounts mode. Contact your server administrator.'
          : isForgetPassword || isResetPassword
            ? 'Password reset via email is disabled in local accounts mode. Contact your server administrator.'
            : 'Email verification is disabled in local accounts mode.';
        return reply.code(403).send({ message, error: 'FORBIDDEN' });
      }

      // The app owns profile updates at PATCH /me, which validates avatars.
      // Better Auth's /auth/update-user accepts arbitrary additionalFields and
      // an unvalidated `image`, so it must not be reachable through the bridge.
      if (url.pathname === '/auth/update-user' || url.pathname.startsWith('/auth/update-user/')) {
        return reply.code(403).send({ message: 'Use PATCH /me to update your profile.' });
      }

      // Sign-up can carry an `image` field. Normalize it the same way /me does
      // so remote URLs, SVG, and malformed data URLs never reach the database.
      let forwardBody = request.body;
      if (isSignUp && isRecord(parsedBody) && 'image' in parsedBody) {
        try {
          parsedBody['image'] = normalizeAvatarImage(parsedBody['image'] as string | null);
          forwardBody = parsedBody;
        } catch (err) {
          return reply.code(400).send({
            message: err instanceof Error ? err.message : 'Invalid profile photo',
          });
        }
      }

      // Honeypot: hidden "website" field on the signup form. Bots fill it;
      // humans never see it. On trigger: ban the IP, return a fake success so
      // the bot can't tell it was caught, and create no user / send no email.
      //
      // The ban gates signup ONLY. Sign-in, verification, and reset never
      // consult blocked_ips — a honeypot trip must not lock a shared/CGNAT
      // address out of login or account recovery, and a banned bot has no
      // account to sign in to anyway. A previously banned IP is faked here too
      // (regardless of the website field), so a bot that stops filling the
      // honeypot still cannot create an account.
      if (isSignUp) {
        const website = isRecord(parsedBody) ? parsedBody['website'] : undefined;
        const honeypotTripped = typeof website === 'string' && website.trim() !== '';
        if (honeypotTripped) {
          banIp(clientIp);
        }
        if (honeypotTripped || isIpBanned(clientIp)) {
          return reply.code(200).send({ user: null, token: null });
        }
      }

      // Normalize once so rate limits, lockout, and validation share the same
      // key as the lowercased email Better Auth stores. Without this,
      // `Alice@x.com` and `alice@example.com` get separate rate-limit buckets.
      let loginEmail: string | null = null;
      if (isSignIn && isRecord(parsedBody) && typeof parsedBody.email === 'string') {
        const rawLoginEmail = parsedBody.email;
        if (localAccountsEnabled()) {
          try {
            loginEmail = toLocalEmail(rawLoginEmail);
            parsedBody['email'] = loginEmail;
            forwardBody = parsedBody;
          } catch {
            loginEmail = normalizeEmail(rawLoginEmail);
          }
        } else {
          loginEmail = normalizeEmail(rawLoginEmail);
        }
      }
      const isEmailAction = isSignUp || isForgetPassword || isSendVerificationEmail;
      let actionEmail: string | null = null;
      if (isEmailAction && isRecord(parsedBody)) {
        const validation = validateEmailActionPayload(parsedBody, isSignUp);
        if (validation && 'errorMessage' in validation) {
          return reply.code(400).send({
            message: validation.errorMessage,
            error: 'BAD_REQUEST',
          });
        }
        actionEmail = validation?.email ?? null;
      }
      const actionType = isSignUp
        ? ('signup' as const)
        : isForgetPassword
          ? ('reset' as const)
          : ('verify' as const);

      if (isSignIn && loginEmail) {
        const remaining = getRemainingLockoutSeconds(clientIp, loginEmail);
        if (remaining > 0) {
          reply.header('Retry-After', String(remaining));
          return reply.code(429).send({
            message: 'Account temporarily locked. Too many failed login attempts. Try again later.',
            remainingAttempts: 0,
            retryAfterSeconds: remaining,
          });
        }
      }

      if (actionEmail) {
        try {
          checkRateLimitOrThrow(actionEmail, actionType, clientIp);
        } catch (err) {
          const error = err as { statusCode: number; retryAfterSeconds: number; message: string };
          reply.header('Retry-After', String(error.retryAfterSeconds));
          return reply.code(error.statusCode).send({
            message: error.message,
            remainingAttempts: 0,
            retryAfterSeconds: error.retryAfterSeconds,
          });
        }
        // 3h: Record email send after payload validation (regardless of
        // whether the account exists) so rate limits cover new and existing
        // addresses without letting malformed requests exhaust another user's cap.
        recordEmailSend(actionEmail, actionType, clientIp);
      }

      if (isSignIn && loginEmail) {
        const [user] = await db
          .select({
            emailVerified: users.emailVerified,
            passwordSetupRequired: users.passwordSetupRequired,
          })
          .from(users)
          .where(eq(users.email, loginEmail))
          .limit(1);

        if (user?.emailVerified && user.passwordSetupRequired) {
          return handleFailedSignIn(clientIp, loginEmail, reply);
        }
      }

      // Domain/robustness checks run AFTER rate limiting (so invalid signups
      // still consume their quota) but BEFORE auth.handler() (so no SQLite
      // write transaction is held during a DNS lookup).
      if (isSignUp && actionEmail && shouldValidateSignupEmail()) {
        const validation = await validateSignupEmail(actionEmail);
        if (!validation.valid) {
          return reply.code(400).send({
            message: validation.reason ?? 'Invalid email address.',
            error: 'BAD_REQUEST',
          });
        }
      }

      const headers = toHeaders(request.headers);
      // Better Auth derives its own rate-limit buckets and session.ipAddress
      // from a raw x-forwarded-for header. Always give it Fastify's validated
      // client IP instead, so a spoofed header cannot select a fresh bucket or
      // poison the stored session IP.
      headers.delete('x-forwarded-for');
      if (clientIp !== 'unknown') {
        headers.set('x-forwarded-for', clientIp);
      }

      // Enforce the hard session lifetime cap across all Better Auth endpoints
      // (/auth/get-session, /auth/change-password, etc.). Deleting the row before
      // auth.handler() lets Better Auth emit the signed-out response (200 null
      // on /get-session, 401 on authenticated mutations) and clear the cookie.
      let activeSessionCreatedAt: Date | string | number | null = null;
      let activeUserId: string | null = null;
      if (headers.has('cookie')) {
        const existingSession = await auth.api.getSession({
          headers,
          query: { disableRefresh: true },
        });
        if (existingSession?.session) {
          if (!revokeSessionIfPastCap(existingSession.session)) {
            activeSessionCreatedAt = existingSession.session.createdAt;
            activeUserId = existingSession.user.id;
          }
        }
      }

      if (
        isChangePassword &&
        activeSessionCreatedAt !== null &&
        !isFreshSession(activeSessionCreatedAt)
      ) {
        return reply.code(403).send({ message: SESSION_NOT_FRESH_MESSAGE });
      }

      const body = getRequestBody(request.method, forwardBody, headers);
      const response = await auth.handler(
        new Request(url, {
          method: request.method,
          headers,
          body,
        }),
      );

      if (isChangePassword && response.status === 200 && activeUserId) {
        try {
          revokeAllApiTokensForUser(activeUserId);
        } catch (err) {
          app.log.error(
            { err, userId: activeUserId },
            'Failed to revoke API tokens after password change',
          );
        }
      }

      if (isSignIn && loginEmail) {
        if (response.status === 200) {
          clearAttempts(clientIp, loginEmail);
          // Scan for due/overdue notifications on login so the user sees them immediately
          const respJson = (await response.clone().json()) as {
            user?: { id: string };
          };
          const userId = respJson?.user?.id;
          if (userId) {
            try {
              // No timezone is available at login, so date-only tasks are
              // scanned and timed ones are left to the first tz-aware request
              // from the client rather than being judged against UTC.
              scanDueNotifications(userId);
            } catch (err) {
              app.log.error({ err, userId }, 'Failed to scan due notifications on login');
            }
          }
        } else if (response.status === 401 || response.status === 403) {
          // Do not reveal whether an account exists, is unverified, or gave
          // wrong credentials: record the failed attempt and return identical
          // 401 / 429 lockout responses across all failure modes.
          return handleFailedSignIn(clientIp, loginEmail, reply);
        }
      }

      reply.code(response.status);

      response.headers.forEach((value, key) => {
        if (key === 'set-cookie') {
          reply.header(key, response.headers.getSetCookie());
          return;
        }

        reply.header(key, value);
      });

      const text = await response.text();
      return reply.send(text);
    },
  });
}
