import { loadConfig } from '../config.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCHEMA_VERSION, createStore, openDatabase } from '../db.js';
import { createBackupManager } from '../backup.js';
import { createApp } from '../app.js';
import { seedCatalog } from '../catalog.js';

export const STRONG_PASSWORD = 'Clave-Segura-2026!';

export function testConfig(overrides = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_FILE: ':memory:',
    JWT_ACCESS_SECRET: 'x'.repeat(48),
    AUDIT_HMAC_SECRET: 'a'.repeat(48),
    RATE_LIMIT_LOGIN: '1000',
    RATE_LIMIT_REGISTER: '1000',
    RATE_LIMIT_SENSITIVE: '1000',
    RATE_LIMIT_WALLET: '1000',
    BACKUP_INTERVAL_HOURS: '0',
    ...overrides
  });
}

// Levanta la app en un puerto libre con una base en memoria nueva.
export async function startTestServer({ env = {}, mount } = {}) {
  const config = testConfig(env);
  const db = openDatabase(config.databaseFile);
  const store = createStore(db, { auditSecret: config.auditSecret });
  seedCatalog(store, config.frontendDir);
  // Cada servidor de prueba tiene su propia carpeta de backups, nunca la real.
  const backupDir = env.BACKUP_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mp-backups-'));
  const backups = createBackupManager({
    db, store, dir: backupDir, secret: config.auditSecret, schemaVersion: SCHEMA_VERSION, retention: config.backup.retention
  });
  const app = createApp({ config, store, backups });
  mount?.(app, { config, store });

  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    config,
    store,
    db,
    backups,
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

export function refreshCookieFrom(response) {
  const header = response.headers.getSetCookie().find((cookie) => cookie.startsWith('refresh_token='));
  return header ? header.split(';')[0] : null;
}

export async function api(baseUrl, method, path, { body, token, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, cookie: refreshCookieFrom(response), response };
}

export async function register(baseUrl, { email = 'ana@example.com', username = 'ana', password = STRONG_PASSWORD } = {}) {
  return api(baseUrl, 'POST', '/api/auth/register', { body: { email, username, password } });
}
