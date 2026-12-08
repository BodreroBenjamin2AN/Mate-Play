import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { createRequireAuth } from '../middleware/auth.js';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  dummyHash,
  hashPassword,
  isStrongPassword,
  verifyPassword
} from '../security/passwords.js';
import { hashToken, newRefreshToken, signAccessToken } from '../security/tokens.js';

const REFRESH_COOKIE = 'refresh_token';
const COOKIE_PATH = '/api/auth';
const WEAK_PASSWORD_MESSAGE = 'La contraseña debe tener entre 12 y 128 caracteres e incluir mayúsculas, minúsculas, números y símbolos.';
const LOCKED_MESSAGE = 'Cuenta bloqueada temporalmente por intentos fallidos. Intenta nuevamente más tarde.';

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email({ message: 'Email inválido' }).max(254),
  username: z.string().trim()
    .min(3, 'El usuario debe tener al menos 3 caracteres')
    .max(30, 'Máximo 30 caracteres')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Sólo se aceptan letras, números, guiones y guiones bajos'),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX)
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(PASSWORD_MAX)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: z.string().min(1).max(PASSWORD_MAX)
});

// A veces se tipea la contraseña en el campo de usuario: sólo se audita el identificador si parece un
// usuario o un email; si no, queda oculto para no guardar una contraseña en el registro.
function safeIdentifier(identifier) {
  const looksValid = /^[a-zA-Z0-9_-]{3,30}$/.test(identifier) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  return looksValid ? identifier : '(oculto)';
}

// Express 4 no captura rechazos de promesas: sin esto, un error async deja el pedido colgado.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function limiter(windowMs, max, options = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      req.app.locals.store.recordAudit({
        req, action: 'limite_intentos', result: 'denegado', details: { ruta: req.originalUrl.split('?')[0] }
      });
      res.status(429).json({ error: 'Demasiados intentos. Intenta nuevamente más tarde.' });
    },
    ...options
  });
}

export function createAuthRouter({ store, config }) {
  const router = Router();
  const requireSession = createRequireAuth({ store, config }, { allowPendingPasswordChange: true });
  const minutes = (count) => count * 60_000;

  const loginLimiter = limiter(minutes(15), config.rateLimit.loginPer15Min, { skipSuccessfulRequests: true });
  const registerLimiter = limiter(minutes(60), config.rateLimit.registerPerHour);
  const sensitiveLimiter = limiter(minutes(15), config.rateLimit.sensitivePer15Min);

  function cookieOptions(maxAge) {
    return {
      httpOnly: true,
      secure: config.production,
      sameSite: 'strict',
      path: COOKIE_PATH,
      domain: config.cookieDomain,
      ...(maxAge === undefined ? {} : { maxAge })
    };
  }

  function startSession(res, user) {
    const refreshToken = newRefreshToken();
    const lifetime = config.refreshTokenDays * 24 * 60 * 60 * 1000;
    store.storeRefreshToken(user.id, hashToken(refreshToken), Date.now() + lifetime);
    res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(lifetime));
    return { user: store.toSessionUser(user), accessToken: signAccessToken(user, config.jwt) };
  }

  const audit = (req, action, extra = {}) => store.recordAudit({ req, action, ...extra });

  function rejectSession(res) {
    res.clearCookie(REFRESH_COOKIE, cookieOptions());
    return res.status(401).json({ error: 'Sesión inválida' });
  }

  router.post('/register', registerLimiter, wrap(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validación de registro fallida',
        details: parsed.error.issues.map((issue) => ({ campo: issue.path.join('.'), message: issue.message }))
      });
    }

    const { email, username, password } = parsed.data;
    if (!isStrongPassword(password)) {
      return res.status(400).json({ error: WEAK_PASSWORD_MESSAGE });
    }
    if (store.userExists(email, username)) {
      audit(req, 'registro', { result: 'fallo', details: { email, username, motivo: 'duplicado' } });
      return res.status(409).json({ error: 'El usuario o email ya están en uso' });
    }

    const user = store.createUser({ email, username, passwordHash: await hashPassword(password) });
    audit(req, 'registro', { actor: user, target: { type: 'usuario', id: user.id }, details: { email } });
    return res.status(201).json(startSession(res, user));
  }));

  router.post('/login', loginLimiter, wrap(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Credenciales inválidas' });
    }

    const { identifier, password } = parsed.data;
    const user = store.findUserByLogin(identifier);

    if (!user || !user.active) {
      await verifyPassword(await dummyHash(), password);
      audit(req, 'login', {
        actor: user ?? null,
        result: 'fallo',
        details: { identificador: safeIdentifier(identifier), motivo: user ? 'cuenta_inactiva' : 'usuario_inexistente' }
      });
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }
    if (user.locked_until && user.locked_until > Date.now()) {
      audit(req, 'login', { actor: user, result: 'denegado', details: { motivo: 'cuenta_bloqueada' } });
      return res.status(429).json({ error: LOCKED_MESSAGE });
    }

    if (!(await verifyPassword(user.password_hash, password))) {
      const locked = store.registerFailedLogin(user, config.lockout);
      audit(req, 'login', { actor: user, result: 'fallo', details: { motivo: 'contrasena_incorrecta' } });
      if (locked) {
        audit(req, 'cuenta_bloqueada', {
          actor: user, target: { type: 'usuario', id: user.id }, details: { minutos: config.lockout.lockMinutes }
        });
      }
      return locked
        ? res.status(429).json({ error: LOCKED_MESSAGE })
        : res.status(401).json({ error: 'Credenciales inválidas' });
    }

    store.clearFailedLogins(user.id);
    store.purgeExpiredRefreshTokens();
    // Una sola sesión activa por cuenta: entrar desde otro lado cierra las anteriores.
    store.deleteUserRefreshTokens(user.id);
    audit(req, 'login', { actor: user, details: user.must_change_password ? { passwordTemporal: true } : {} });
    return res.json(startSession(res, store.findUserById(user.id)));
  }));

  router.post('/refresh-token', (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) {
      return rejectSession(res);
    }

    const stored = store.findRefreshToken(hashToken(token));
    if (!stored) {
      return rejectSession(res);
    }
    if (stored.revoked_at) {
      // Un token ya rotado que vuelve a aparecer fue copiado: se cierran todas las sesiones de la cuenta.
      store.revokeAllRefreshTokens(stored.user_id);
      audit(req, 'sesion_reutilizada', {
        actor: store.findUserById(stored.user_id) ?? null,
        result: 'denegado',
        target: { type: 'usuario', id: stored.user_id },
        details: { accion: 'se cerraron todas las sesiones de la cuenta' }
      });
      return rejectSession(res);
    }

    const user = store.findUserById(stored.user_id);
    if (stored.expires_at < Date.now() || !user || !user.active) {
      store.revokeRefreshToken(stored.id);
      return rejectSession(res);
    }

    store.revokeRefreshToken(stored.id);
    return res.json(startSession(res, user));
  });

  router.get('/me', requireSession, (req, res) => res.json({ user: req.user }));

  router.post('/change-password', sensitiveLimiter, requireSession, wrap(async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }

    const { currentPassword, newPassword } = parsed.data;
    const user = store.findUserById(req.user.id);
    if (!(await verifyPassword(user.password_hash, currentPassword))) {
      audit(req, 'cambio_password', { result: 'fallo', details: { motivo: 'contrasena_actual_incorrecta' } });
      return res.status(400).json({ error: 'La contraseña actual no es correcta' });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ error: WEAK_PASSWORD_MESSAGE });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
    }

    // updatePassword sube token_version: todo access token emitido antes deja de valer.
    store.updatePassword(user.id, await hashPassword(newPassword));
    store.deleteUserRefreshTokens(user.id);
    audit(req, 'cambio_password', { target: { type: 'usuario', id: user.id } });
    return res.json(startSession(res, store.findUserById(user.id)));
  }));

  router.post('/logout', (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (token) {
      const stored = store.findRefreshToken(hashToken(token));
      if (stored) {
        audit(req, 'logout', { actor: store.findUserById(stored.user_id) ?? null });
      }
      store.deleteRefreshToken(hashToken(token));
    }
    res.clearCookie(REFRESH_COOKIE, cookieOptions());
    return res.json({ ok: true });
  });

  return router;
}
