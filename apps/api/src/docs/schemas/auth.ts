export const authSessionResponseSchema = {
  $id: 'AuthSessionResponse',
  type: 'object',
  required: ['session', 'user'],
  properties: {
    session: {
      anyOf: [{ $ref: 'Session#' }, { type: 'null' }],
    },
    user: {
      anyOf: [{ $ref: 'User#' }, { type: 'null' }],
    },
  },
} as const;

export const authCredentialsSchema = {
  $id: 'AuthCredentials',
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string' },
  },
  additionalProperties: false,
} as const;

export const authSignUpSchema = {
  $id: 'AuthSignUp',
  type: 'object',
  required: ['email', 'password', 'name'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string' },
    name: { type: 'string' },
  },
  additionalProperties: false,
} as const;

export const authUserResponseSchema = {
  $id: 'AuthUserResponse',
  type: 'object',
  required: ['user'],
  properties: {
    user: { $ref: 'User#' },
  },
} as const;

export const authSignOutResponseSchema = {
  $id: 'AuthSignOutResponse',
  type: 'object',
  properties: {
    success: { type: 'boolean' },
  },
  additionalProperties: true,
} as const;

export const authChangePasswordSchema = {
  $id: 'AuthChangePassword',
  type: 'object',
  required: ['currentPassword', 'newPassword'],
  properties: {
    currentPassword: { type: 'string' },
    newPassword: { type: 'string' },
    revokeOtherSessions: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

export const authErrorSchema = {
  $id: 'AuthError',
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string' },
    code: { type: 'string' },
    status: { type: 'integer' },
  },
  additionalProperties: true,
} as const;
