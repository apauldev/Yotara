/**
 * Fail-closed runtime environment classification.
 *
 * Production safeguards (strong BETTER_AUTH_SECRET, configured RESEND_API_KEY,
 * email verification, strict CORS/CSRF origins, secure cookies, signup domain
 * validation, and refusing unconfirmed dev mode) apply in every environment
 * EXCEPT explicit `'development'` or `'test'`. An unset NODE_ENV or a custom
 * value such as `'staging'` therefore fails closed.
 */
export function isDevelopmentOrTest(
  nodeEnv: string | undefined = process.env['NODE_ENV'],
): boolean {
  return nodeEnv === 'development' || nodeEnv === 'test';
}

export function isProductionLikeEnv(
  nodeEnv: string | undefined = process.env['NODE_ENV'],
): boolean {
  return !isDevelopmentOrTest(nodeEnv);
}
