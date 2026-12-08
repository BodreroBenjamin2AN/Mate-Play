import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;

export const PASSWORD_MIN = 12;
// Tope para que nadie mande megas de texto a scrypt.
export const PASSWORD_MAX = 128;

export function isStrongPassword(password) {
  return typeof password === 'string'
    && password.length <= PASSWORD_MAX
    && /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/.test(password);
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(storedHash, password) {
  if (typeof storedHash !== 'string' || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const [, salt, expectedHex] = storedHash.split('$');
  const expected = Buffer.from(expectedHex || '', 'hex');
  const derived = await scrypt(String(password), salt, KEY_LENGTH);
  return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
}

// Hash real de una contraseña descartable: con él, el login tarda lo mismo aunque el usuario no exista.
let dummyHashPromise = null;
export function dummyHash() {
  dummyHashPromise ??= hashPassword(crypto.randomBytes(24).toString('hex'));
  return dummyHashPromise;
}
