import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import {
  createUser,
  findRefreshToken,
  findUserByEmail,
  findUserByEmailOrUsername,
  findUserById,
  findUserByUsername,
  revokeRefreshToken,
  revokeRefreshTokensByUserId,
  storeRefreshToken,
  revokeExpiredRefreshTokens
} from '../db.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email({ message: 'Email inválido' }).max(254),
  username: z.string().min(3, 'El usuario debe tener al menos 3 caracteres').max(30, 'Máximo 30 caracteres').regex(/^[a-zA-Z0-9_-]+$/, 'Sólo se aceptan letras, números, guiones y guiones bajos'),
  password: z.string().min(12, 'La contraseña debe tener al menos 12 caracteres')
});

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1)
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    return res.status(429).json({ error: 'Demasiados intentos. Intenta nuevamente más tarde.' });
  }
});

const accessTokenSecret = process.env.JWT_ACCESS_SECRET || 'defaultAccessSecret';
const refreshTokenSecret = process.env.JWT_REFRESH_SECRET || 'defaultRefreshSecret';
const accessTokenExpiry = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const refreshTokenExpiry = process.env.REFRESH_TOKEN_EXPIRES_IN || '7d';

function sanitizeInput(value) {
  return String(value || '').trim().replace(/[<>"'`;&]/g, '');
}

function validatePasswordStrength(password) {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/.test(password);
}

function generateJwtToken(payload, secret, expiresIn) {
  return jwt.sign(payload, secret, { expiresIn });
}

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

async function verifyPassword(storedHash, password) {
  if (typeof storedHash !== 'string' || !storedHash.startsWith('scrypt$')) {
    return false;
  }

  const [, salt, expectedHash] = storedHash.split('$');
  const expectedBuffer = Buffer.from(expectedHash, 'hex');

  const derivedKey = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });

  if (expectedBuffer.length !== derivedKey.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, derivedKey);
}

function setRefreshTokenCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production';
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth'
  };
  if (process.env.COOKIE_DOMAIN) {
    cookieOptions.domain = process.env.COOKIE_DOMAIN;
  }
  res.cookie('refresh_token', token, cookieOptions);
}

function clearRefreshTokenCookie(res) {
  res.clearCookie('refresh_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth'
  });
}

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validación de registro fallida', details: parsed.error.errors });
  }

  const email = sanitizeInput(parsed.data.email).toLowerCase();
  const username = sanitizeInput(parsed.data.username);
  const password = parsed.data.password;

  if (!validatePasswordStrength(password)) {
    return res.status(400).json({
      error: 'La contraseña debe tener al menos 12 caracteres, incluir mayúsculas, minúsculas, números y símbolos.'
    });
  }

  if (findUserByEmail(email) || findUserByUsername(username)) {
    return res.status(409).json({ error: 'El usuario o email ya están en uso' });
  }

  const passwordHash = await hashPassword(password);

  const user = createUser({ email, username, passwordHash });
  const accessToken = generateJwtToken({ sub: user.id, username: user.username }, accessTokenSecret, accessTokenExpiry);
  const refreshToken = generateJwtToken({ sub: user.id }, refreshTokenSecret, refreshTokenExpiry);
  const refreshTokenExpiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;

  storeRefreshToken(user.id, refreshToken, refreshTokenExpiresAt);
  setRefreshTokenCookie(res, refreshToken);

  return res.status(201).json({
    user: { id: user.id, email: user.email, username: user.username },
    accessToken
  });
});

router.post('/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Credenciales inválidas' });
  }

  const identifier = sanitizeInput(parsed.data.identifier).toLowerCase();
  const password = parsed.data.password;
  const user = findUserByEmailOrUsername(identifier);

  if (!user) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }

  const passwordValid = await verifyPassword(user.password_hash, password);
  if (!passwordValid) {
    return res.status(401).json({ error: 'Credenciales inválidas' });
  }

  revokeExpiredRefreshTokens();
  revokeRefreshTokensByUserId(user.id);

  const accessToken = generateJwtToken({ sub: user.id, username: user.username }, accessTokenSecret, accessTokenExpiry);
  const refreshToken = generateJwtToken({ sub: user.id }, refreshTokenSecret, refreshTokenExpiry);
  const refreshTokenExpiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;

  storeRefreshToken(user.id, refreshToken, refreshTokenExpiresAt);
  setRefreshTokenCookie(res, refreshToken);

  return res.json({ user: { id: user.id, email: user.email, username: user.username }, accessToken });
});

router.post('/refresh-token', async (req, res) => {
  const refreshToken = req.cookies?.refresh_token;
  if (!refreshToken) {
    return res.status(401).json({ error: 'Sesión inválida' });
  }

  const storedToken = findRefreshToken(refreshToken);
  if (!storedToken || storedToken.expires_at < Date.now()) {
    clearRefreshTokenCookie(res);
    if (storedToken) revokeRefreshToken(refreshToken);
    return res.status(401).json({ error: 'Sesión inválida' });
  }

  try {
    const payload = jwt.verify(refreshToken, refreshTokenSecret);
    if (!payload || !payload.sub) {
      revokeRefreshToken(refreshToken);
      clearRefreshTokenCookie(res);
      return res.status(401).json({ error: 'Sesión inválida' });
    }

    revokeRefreshToken(refreshToken);

    const newRefreshToken = generateJwtToken({ sub: storedToken.user_id }, refreshTokenSecret, refreshTokenExpiry);
    const refreshTokenExpiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
    storeRefreshToken(storedToken.user_id, newRefreshToken, refreshTokenExpiresAt);
    setRefreshTokenCookie(res, newRefreshToken);

    const newAccessToken = generateJwtToken({ sub: storedToken.user_id, username: storedToken.username }, accessTokenSecret, accessTokenExpiry);
    return res.json({ accessToken: newAccessToken });
  } catch (error) {
    revokeRefreshToken(refreshToken);
    clearRefreshTokenCookie(res);
    return res.status(401).json({ error: 'Sesión inválida' });
  }
});

router.get('/me', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, accessTokenSecret);
    if (!payload || !payload.sub) {
      return res.status(401).json({ error: 'No autorizado' });
    }

    const user = findUserById(payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'No autorizado' });
    }

    return res.json({ user });
  } catch (error) {
    return res.status(401).json({ error: 'No autorizado' });
  }
});

router.post('/logout', async (req, res) => {
  const refreshToken = req.cookies?.refresh_token;
  if (refreshToken) {
    revokeRefreshToken(refreshToken);
    clearRefreshTokenCookie(res);
  }
  return res.json({ ok: true });
});

export default router;
