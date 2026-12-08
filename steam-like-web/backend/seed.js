import { hashPassword, isStrongPassword } from './security/passwords.js';
import { ROLES_SISTEMA } from './security/permissions.js';

// Crea el primer administrador desde .env. Nunca toca una base que ya tiene uno.
export async function ensureAdmin(store, adminConfig) {
  if (store.hasActiveAdmin()) {
    return { created: false, reason: 'ya-existe' };
  }
  if (!adminConfig) {
    return { created: false, reason: 'sin-configuracion' };
  }
  if (!isStrongPassword(adminConfig.password)) {
    throw new Error('ADMIN_PASSWORD es débil: mínimo 12 caracteres con mayúsculas, minúsculas, números y símbolos.');
  }

  const email = adminConfig.email.trim().toLowerCase();
  const username = adminConfig.username.trim();
  if (store.userExists(email, username)) {
    throw new Error('ADMIN_EMAIL o ADMIN_USERNAME ya pertenecen a otra cuenta: elige otros valores.');
  }

  const passwordHash = await hashPassword(adminConfig.password);
  const admin = store.createUser({ email, username, passwordHash, role: ROLES_SISTEMA.ADMINISTRADOR });
  store.markMasterIfNone(admin.id);
  return { created: true, email };
}
