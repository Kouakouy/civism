export function validateEnv(env: Record<string, unknown>) {
  const required = ['DATABASE_URL', 'JWT_SECRET', 'OTP_SECRET'];
  if (env.SMS_DRIVER === 'wassoya') {
    required.push('WASSOYA_BASE_URL', 'WASSOYA_API_KEY', 'WASSOYA_SENDER');
  } else if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
    // Le mode console écrit les codes dans les logs : interdit hors développement.
    throw new Error('SMS_DRIVER=wassoya est obligatoire hors développement');
  }
  for (const key of required) if (!env[key]) throw new Error(`${key} manquant`);
  for (const key of ['JWT_SECRET', 'OTP_SECRET']) {
    if (String(env[key]).length < 32) throw new Error(`${key} : 32 caractères minimum`);
  }
  return env;
}
