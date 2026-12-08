import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../db.js';

test('la migración v5 marca como maestro al administrador más antiguo de una base existente', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mp-mig-')), 'db.sqlite');
  const db = openDatabase(file);
  const insert = db.prepare(`INSERT INTO users (email, username, password_hash, role, created_at, updated_at)
    VALUES (?, ?, 'x', ?, 0, 0)`);
  insert.run('c@x.com', 'cliente1', 'cliente');
  insert.run('a@x.com', 'viejo', 'administrador');
  insert.run('b@x.com', 'nuevo', 'administrador');
  // Simula una base anterior a v5: se deshace la columna y la versión, y se vuelve a abrir.
  db.exec(`DROP INDEX idx_users_one_master; ALTER TABLE users DROP COLUMN is_master;
    DROP INDEX idx_mod_downloads_game; ALTER TABLE ratings DROP COLUMN comment;
    DROP TABLE mod_subscriptions; PRAGMA user_version = 4;`);
  db.close();

  const migrated = openDatabase(file);
  const masters = migrated.prepare('SELECT username FROM users WHERE is_master = 1').all().map((row) => row.username);
  assert.deepEqual(masters, ['viejo']);
  assert.throws(() => migrated.exec("UPDATE users SET is_master = 1 WHERE username = 'nuevo'"), /UNIQUE/);
  migrated.close();
});
