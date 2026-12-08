import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export function signAccessToken(user, jwtConfig) {
  return jwt.sign({ tv: user.token_version }, jwtConfig.accessSecret, {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: jwtConfig.accessExpiresIn,
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience
  });
}

export function verifyAccessToken(token, jwtConfig) {
  return jwt.verify(token, jwtConfig.accessSecret, {
    algorithms: ['HS256'],
    issuer: jwtConfig.issuer,
    audience: jwtConfig.audience
  });
}

export function newRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
