import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const backendDir = path.dirname(fileURLToPath(import.meta.url));

const INSECURE_SECRETS = new Set([
  'defaultAccessSecret',
  'defaultRefreshSecret',
  'replace-with-strong-secret',
  'replace-with-another-strong-secret'
]);

const DEFAULT_ORIGINS = [
  'http://localhost:4000',
  'http://127.0.0.1:4000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:5501',
  'http://127.0.0.1:5501'
];

function requireSecret(env, name) {
  const value = env[name];
  if (!value || value.length < 32 || INSECURE_SECRETS.has(value)) {
    throw new Error(`${name} falta o es inseguro: define un valor aleatorio de al menos 32 caracteres en backend/.env`);
  }
  return value;
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env = process.env) {
  const accessSecret = requireSecret(env, 'JWT_ACCESS_SECRET');
  const auditSecret = requireSecret(env, 'AUDIT_HMAC_SECRET');
  if (auditSecret === accessSecret) {
    throw new Error('AUDIT_HMAC_SECRET debe ser distinto de JWT_ACCESS_SECRET');
  }
  const production = env.NODE_ENV === 'production';

  const databaseFile = env.DATABASE_FILE === ':memory:'
    ? ':memory:'
    : path.resolve(backendDir, env.DATABASE_FILE || './data/mateplay.sqlite');

  const extraOrigins = String(env.FRONTEND_ORIGINS || env.FRONTEND_URL || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const admin = env.ADMIN_EMAIL && env.ADMIN_USERNAME && env.ADMIN_PASSWORD
    ? { email: env.ADMIN_EMAIL, username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }
    : null;

  return {
    production,
    port: positiveInt(env.PORT, 4000),
    databaseFile,
    frontendDir: path.resolve(backendDir, '../src'),
    allowedOrigins: [...new Set([...extraOrigins, ...(production ? [] : DEFAULT_ORIGINS)])],
    // Sólo detrás de un proxy conocido: si no, X-Forwarded-For lo falsifica cualquiera y esquiva el rate limit.
    trustProxy: env.TRUST_PROXY ? positiveInt(env.TRUST_PROXY, 1) : false,
    cookieDomain: env.COOKIE_DOMAIN || undefined,
    jwt: {
      accessSecret,
      accessExpiresIn: env.ACCESS_TOKEN_EXPIRES_IN || '15m',
      issuer: 'mateplay',
      audience: 'mateplay-web'
    },
    refreshTokenDays: positiveInt(env.REFRESH_TOKEN_DAYS, 7),
    lockout: {
      maxFailedLogins: positiveInt(env.MAX_FAILED_LOGINS, 5),
      lockMinutes: positiveInt(env.LOCK_MINUTES, 15)
    },
    rateLimit: {
      loginPer15Min: positiveInt(env.RATE_LIMIT_LOGIN, 10),
      registerPerHour: positiveInt(env.RATE_LIMIT_REGISTER, 10),
      sensitivePer15Min: positiveInt(env.RATE_LIMIT_SENSITIVE, 10),
      walletPer15Min: positiveInt(env.RATE_LIMIT_WALLET, 60)
    },
    auditSecret,
    backup: {
      dir: path.resolve(backendDir, env.BACKUP_DIR || './backups'),
      // 0 apaga los backups automáticos.
      intervalHours: env.BACKUP_INTERVAL_HOURS === '0' ? 0 : positiveInt(env.BACKUP_INTERVAL_HOURS, 24),
      retention: positiveInt(env.BACKUP_RETENTION, 14)
    },
    admin
  };
}
