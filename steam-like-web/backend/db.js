import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROLES_SISTEMA, TODOS, effectivePermissions } from './security/permissions.js';
import { createShopStore } from './shop.js';
import { createAuditStore } from './audit.js';
import { createDashboardStore } from './dashboard.js';

// Cada migración se aplica una sola vez, en orden. PRAGMA user_version guarda la última aplicada.
const MIGRATIONS = [
  `
  CREATE TABLE roles (
    name TEXT PRIMARY KEY,
    permisos TEXT NOT NULL DEFAULT '[]',
    sistema INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '${ROLES_SISTEMA.CLIENTE}' REFERENCES roles(name) ON UPDATE CASCADE,
    permisos TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0,
    failed_logins INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE refresh_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);
  `,
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- Montos en centavos (enteros): nada de redondeos de punto flotante con plata.
  ALTER TABLE users ADD COLUMN balance_cents INTEGER NOT NULL DEFAULT 0 CHECK (balance_cents >= 0);

  CREATE TABLE games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    screenshots TEXT NOT NULL DEFAULT '[]',
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    discount TEXT NOT NULL DEFAULT '',
    old_price TEXT NOT NULL DEFAULT '',
    base_rating_avg REAL NOT NULL DEFAULT 0,
    base_rating_count INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    game_id INTEGER NOT NULL REFERENCES games(id),
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    receipt_id TEXT NOT NULL UNIQUE,
    reference TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, game_id)
  );
  CREATE INDEX idx_purchases_game ON purchases(game_id);

  CREATE TABLE wallet_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('recarga', 'compra')),
    amount_cents INTEGER NOT NULL,
    balance_after_cents INTEGER NOT NULL CHECK (balance_after_cents >= 0),
    purchase_id INTEGER REFERENCES purchases(id),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_wallet_user ON wallet_movements(user_id);

  CREATE TABLE ratings (
    content_type TEXT NOT NULL CHECK (content_type IN ('juego', 'mod')),
    content_id TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (content_type, content_id, user_id)
  );

  CREATE TABLE mod_downloads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mod_id TEXT NOT NULL,
    game_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_mod_downloads_mod ON mod_downloads(mod_id);
  `,
  `
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL,
    actor_id INTEGER,
    actor_username TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    result TEXT NOT NULL CHECK (result IN ('ok', 'fallo', 'denegado')),
    ip TEXT,
    user_agent TEXT,
    details TEXT NOT NULL DEFAULT '{}',
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL
  );
  CREATE INDEX idx_audit_created ON audit_log(created_at);
  CREATE INDEX idx_audit_actor ON audit_log(actor_username COLLATE NOCASE);
  CREATE INDEX idx_audit_action ON audit_log(action);

  -- Sólo escritura: la aplicación nunca edita ni borra la auditoría.
  CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log es de sólo escritura'); END;
  CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log es de sólo escritura'); END;
  `,
  // v5: administrador maestro. Es la cuenta de administrador más antigua y ningún otro administrador
  // la puede degradar, desactivar ni intervenir. El índice garantiza que haya uno solo.
  `
  ALTER TABLE users ADD COLUMN is_master INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET is_master = 1
    WHERE id = (SELECT MIN(id) FROM users WHERE role = 'administrador');
  CREATE UNIQUE INDEX idx_users_one_master ON users(is_master) WHERE is_master = 1;
  `,
  // v6: reseñas con texto, como en Steam. El puntaje sigue siendo obligatorio; el comentario no.
  `
  ALTER TABLE ratings ADD COLUMN comment TEXT CHECK (comment IS NULL OR length(comment) <= 1000);
  CREATE INDEX idx_mod_downloads_game ON mod_downloads(game_id);
  `,
  // v7: mods agregados a un juego de la biblioteca, como las suscripciones del workshop de Steam.
  `
  CREATE TABLE mod_subscriptions (
    user_id INTEGER NOT NULL REFERENCES users(id),
    mod_id TEXT NOT NULL,
    game_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, mod_id)
  );
  CREATE INDEX idx_mod_subscriptions_mod ON mod_subscriptions(mod_id);
  `
];

export const SCHEMA_VERSION = MIGRATIONS.length;

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }

  const now = Date.now();
  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (name, permisos, sistema, created_at) VALUES (?, ?, 1, ?)');
  insertRole.run(ROLES_SISTEMA.CLIENTE, '[]', now);
  insertRole.run(ROLES_SISTEMA.ADMINISTRADOR, JSON.stringify([TODOS]), now);
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function parseList(json) {
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function openDatabase(file) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function createStore(db, { auditSecret }) {
  const sql = {
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userByLogin: db.prepare('SELECT * FROM users WHERE email = ? OR username = ?'),
    userExists: db.prepare('SELECT 1 AS found FROM users WHERE email = ? OR username = ?'),
    insertUser: db.prepare(`INSERT INTO users (email, username, password_hash, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    markMaster: db.prepare('UPDATE users SET is_master = 1 WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE is_master = 1)'),
    countActiveAdmins: db.prepare('SELECT COUNT(*) AS total FROM users WHERE role = ? AND active = 1'),
    rolePerms: db.prepare('SELECT permisos FROM roles WHERE name = ?'),
    listUsers: db.prepare('SELECT * FROM users ORDER BY id'),
    listRoles: db.prepare(`SELECT r.name, r.permisos, r.sistema,
        (SELECT COUNT(*) FROM users u WHERE u.role = r.name) AS usuarios
      FROM roles r ORDER BY r.sistema DESC, r.name`),
    roleByName: db.prepare('SELECT * FROM roles WHERE name = ?'),
    insertRole: db.prepare('INSERT INTO roles (name, permisos, sistema, created_at) VALUES (?, ?, 0, ?)'),
    updateRole: db.prepare('UPDATE roles SET permisos = ? WHERE name = ?'),
    deleteRole: db.prepare('DELETE FROM roles WHERE name = ? AND sistema = 0'),
    setRole: db.prepare('UPDATE users SET role = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?'),
    setUserPerms: db.prepare('UPDATE users SET permisos = ?, updated_at = ? WHERE id = ?'),
    deactivate: db.prepare('UPDATE users SET active = 0, token_version = token_version + 1, updated_at = ? WHERE id = ?'),
    activate: db.prepare(`UPDATE users SET active = 1, failed_logins = 0, locked_until = NULL, updated_at = ?
      WHERE id = ?`),
    bumpTokenVersion: db.prepare('UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?'),
    resetPassword: db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 1,
      token_version = token_version + 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?`),
    registerFailure: db.prepare(`UPDATE users SET failed_logins = failed_logins + 1, updated_at = ? WHERE id = ?
      RETURNING failed_logins`),
    lock: db.prepare('UPDATE users SET failed_logins = 0, locked_until = ?, updated_at = ? WHERE id = ?'),
    clearFailures: db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?'),
    setPassword: db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 0,
      token_version = token_version + 1, updated_at = ? WHERE id = ?`),
    insertRefresh: db.prepare('INSERT INTO refresh_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)'),
    refreshByHash: db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?'),
    revokeRefresh: db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL'),
    revokeUserRefresh: db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL'),
    deleteRefresh: db.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?'),
    deleteUserRefresh: db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?'),
    purgeRefresh: db.prepare('DELETE FROM refresh_tokens WHERE expires_at < ?')
  };

  function permissionsFor(user) {
    const role = sql.rolePerms.get(user.role);
    return effectivePermissions(parseList(role?.permisos ?? '[]'), parseList(user.permisos));
  }

  return {
    ...createShopStore(db),
    ...createAuditStore(db, auditSecret),
    ...createDashboardStore(db),

    transaction: (work) => transaction(db, work),

    findUserById: (id) => sql.userById.get(Number(id)),

    findUserByLogin(identifier) {
      const value = String(identifier).trim();
      return sql.userByLogin.get(value, value);
    },

    userExists: (email, username) => Boolean(sql.userExists.get(email, username)),

    createUser({ email, username, passwordHash, role = ROLES_SISTEMA.CLIENTE }) {
      const now = Date.now();
      const { lastInsertRowid } = sql.insertUser.run(email, username, passwordHash, role, now, now);
      return sql.userById.get(Number(lastInsertRowid));
    },

    // Sólo marca si todavía no hay maestro: el maestro no se transfiere ni se reemplaza desde la app.
    markMasterIfNone: (userId) => sql.markMaster.run(userId).changes > 0,

    hasActiveAdmin: () => sql.countActiveAdmins.get(ROLES_SISTEMA.ADMINISTRADOR).total > 0,

    countActiveAdmins: () => sql.countActiveAdmins.get(ROLES_SISTEMA.ADMINISTRADOR).total,

    // Lo único que sale del servidor sobre un usuario: nunca el hash ni los contadores internos.
    toSessionUser(user) {
      return {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        permisos: permissionsFor(user),
        debeCambiarPassword: Boolean(user.must_change_password),
        maestro: Boolean(user.is_master),
        saldo: user.balance_cents / 100
      };
    },

    // Vista de administración: incluye estado y permisos propios, pero tampoco el hash.
    toAdminUser(user) {
      return {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        permisosExtra: parseList(user.permisos),
        permisos: permissionsFor(user),
        activo: Boolean(user.active),
        bloqueadoHasta: user.locked_until && user.locked_until > Date.now() ? user.locked_until : null,
        debeCambiarPassword: Boolean(user.must_change_password),
        maestro: Boolean(user.is_master),
        creadoEn: user.created_at
      };
    },

    listUsers: () => sql.listUsers.all(),

    listRoles: () => sql.listRoles.all().map((role) => ({
      name: role.name,
      permisos: parseList(role.permisos),
      sistema: Boolean(role.sistema),
      usuarios: role.usuarios
    })),

    findRole(name) {
      const role = sql.roleByName.get(name);
      return role ? { name: role.name, permisos: parseList(role.permisos), sistema: Boolean(role.sistema) } : null;
    },

    createRole: (name, permisos) => sql.insertRole.run(name, JSON.stringify(permisos), Date.now()),
    updateRolePermissions: (name, permisos) => sql.updateRole.run(JSON.stringify(permisos), name),
    deleteRole: (name) => sql.deleteRole.run(name).changes > 0,

    setUserRole: (userId, role) => sql.setRole.run(role, Date.now(), userId),
    setUserPermissions: (userId, permisos) => sql.setUserPerms.run(JSON.stringify(permisos), Date.now(), userId),
    deactivateUser: (userId) => sql.deactivate.run(Date.now(), userId),
    activateUser: (userId) => sql.activate.run(Date.now(), userId),
    invalidateAccessTokens: (userId) => sql.bumpTokenVersion.run(Date.now(), userId),
    resetPassword: (userId, passwordHash) => sql.resetPassword.run(passwordHash, Date.now(), userId),

    permissionsFor,

    registerFailedLogin(user, { maxFailedLogins, lockMinutes }) {
      const now = Date.now();
      const { failed_logins: failures } = sql.registerFailure.get(now, user.id);
      if (failures >= maxFailedLogins) {
        sql.lock.run(now + lockMinutes * 60_000, now, user.id);
        return true;
      }
      return false;
    },

    clearFailedLogins: (userId) => sql.clearFailures.run(Date.now(), userId),

    updatePassword: (userId, passwordHash) => sql.setPassword.run(passwordHash, Date.now(), userId),

    storeRefreshToken(userId, tokenHash, expiresAt) {
      sql.insertRefresh.run(userId, tokenHash, expiresAt, Date.now());
    },

    findRefreshToken: (tokenHash) => sql.refreshByHash.get(tokenHash),

    revokeRefreshToken: (id) => sql.revokeRefresh.run(Date.now(), id),

    // Revocar (no borrar) permite detectar si alguien reutiliza un token robado.
    revokeAllRefreshTokens: (userId) => sql.revokeUserRefresh.run(Date.now(), userId),

    // Borrar (no revocar): un dispositivo con un token viejo queda afuera sin disparar la alarma de reutilización.
    deleteRefreshToken: (tokenHash) => sql.deleteRefresh.run(tokenHash),
    deleteUserRefreshTokens: (userId) => sql.deleteUserRefresh.run(userId),

    purgeExpiredRefreshTokens: () => sql.purgeRefresh.run(Date.now())
  };
}
