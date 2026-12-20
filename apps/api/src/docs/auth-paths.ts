import { examples } from './examples.js';
import { authCookieSecurity } from './schemas/common.js';

export function authPaths() {
  return {
    '/auth/sign-up/email': {
      post: {
        tags: ['auth'],
        summary: 'Register a user with email and password',
        description: 'Creates a new user account and starts an authenticated session.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthSignUp#' },
              example: examples.authSignUp,
            },
          },
        },
        responses: {
          200: {
            description: 'User registered',
            content: {
              'application/json': {
                schema: { $ref: 'AuthUserResponse#' },
                example: examples.authUser,
              },
            },
          },
          400: {
            description: 'Invalid registration payload',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'User already exists',
                  code: 'USER_ALREADY_EXISTS',
                  status: 400,
                },
              },
            },
          },
        },
      },
    },
    '/auth/sign-in/email': {
      post: {
        tags: ['auth'],
        summary: 'Sign in with email and password',
        description:
          'Authenticates a user and returns the user profile while setting the session cookie.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthCredentials#' },
              example: examples.authSignIn,
            },
          },
        },
        responses: {
          200: {
            description: 'User authenticated',
            content: {
              'application/json': {
                schema: { $ref: 'AuthUserResponse#' },
                example: examples.authUser,
              },
            },
          },
          401: {
            description: 'Invalid credentials',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: examples.authError,
              },
            },
          },
        },
      },
    },
    '/auth/sign-out': {
      post: {
        tags: ['auth'],
        summary: 'Sign out the current session',
        description: 'Clears the session cookie for the authenticated user.',
        security: authCookieSecurity,
        responses: {
          200: {
            description: 'Session cleared',
            content: {
              'application/json': {
                schema: { $ref: 'AuthSignOutResponse#' },
                example: examples.authSignOut,
              },
            },
          },
          401: {
            description: 'No active session',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'Unauthorized',
                  code: 'UNAUTHORIZED',
                  status: 401,
                },
              },
            },
          },
        },
      },
    },
    '/auth/get-session': {
      get: {
        tags: ['auth'],
        summary: 'Fetch the current auth session',
        description:
          'Returns the Better Auth session and user, or null when signed out. This endpoint is cookie-based; send the session cookie to retrieve an authenticated session.',
        security: authCookieSecurity,
        responses: {
          200: {
            description: 'Authenticated session data, or null when signed out',
            content: {
              'application/json': {
                schema: { $ref: 'AuthSessionResponse#' },
                example: examples.authSession,
              },
            },
          },
        },
      },
    },
    '/auth/change-password': {
      post: {
        tags: ['auth'],
        summary: 'Change the authenticated user password',
        description:
          'Updates the password for the current user. Requires the current password for verification.',
        security: authCookieSecurity,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthChangePassword#' },
              example: examples.authChangePassword,
            },
          },
        },
        responses: {
          200: {
            description: 'Password updated',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { success: { type: 'boolean' } } },
                example: { success: true },
              },
            },
          },
          401: {
            description: 'Unauthorized or invalid current password',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'Invalid password',
                  code: 'INVALID_PASSWORD',
                  status: 401,
                },
              },
            },
          },
          403: {
            description: 'Session is not fresh — recent sign-in required',
            content: {
              'application/json': {
                schema: { $ref: 'ApiError#' },
                example: { message: 'Please sign in again to continue.' },
              },
            },
          },
        },
      },
    },
  };
}
