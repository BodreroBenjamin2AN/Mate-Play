import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  applyPendingRestore, backupFileName, checkAuditAnchor, createBackupManager, hasValidSignature, isBackupDue,
  parseBackupFileName, selectForRetention, signRecord, validateBackup
} from '../backup.js';
import { SCHEMA_VERSION, createStore, openDatabase } from '../db.js';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer } from './helpers.js';

const SECRET = 'a'.repeat(48);
const HOUR = 60 * 60 * 1000;
const tempDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

describe('funciones de backup', () => {
  test('nombre de archivo: se arma y se valida; nada fuera del patrón pasa', () => {
    const name = backupFileName(new Date(2026, 2, 5, 9, 7, 3, 45), 'manual');
    assert.equal(name, 'mateplay-20260305-090703-045-manual.sqlite');
    assert.deepEqual(parseBackupFileName(name), { stamp: '20260305-090703-045', motivo: 'manual' });
    for (const bad of ['../mateplay.sqlite', 'mateplay-20260305-090703-045-manual.sqlite.json',
      'mateplay-20260305-090703-045-otro.sqlite', '..\\x', undefined]) {
      assert.equal(parseBackupFileName(bad), null);
    }
    assert.throws(() => backupFileName(new Date(), 'raro'));
  });

  test('la firma detecta cualquier cambio y no depende del orden de las claves', () => {
    const record = { archivo: 'x', bytes: 10 };
    const signed = { ...record, firma: signRecord(SECRET, record) };
    assert.equal(hasValidSignature(SECRET, signed), true);
    assert.equal(hasValidSignature(SECRET, { bytes: 10, archivo: 'x', firma: signed.firma }), true);
    assert.equal(hasValidSignature(SECRET, { ...signed, bytes: 11 }), false);
    assert.equal(hasValidSignature('b'.repeat(48), signed), false);
    assert.equal(hasValidSignature(SECRET, { ...record, firma: 'corta' }), false);
    assert.equal(hasValidSignature(SECRET, null), false);
  });

  test('retención: conserva los más nuevos y nunca los protegidos', () => {
    const backups = [1, 5, 3, 4, 2].map((fecha) => ({ archivo: `b${fecha}`, fecha }));
    assert.deepEqual(selectForRetention(backups, 3), ['b2', 'b1']);
    assert.deepEqual(selectForRetention(backups, 3, ['b1']), ['b2']);
    assert.deepEqual(selectForRetention(backups, 10), []);
  });

  test('backup automático: cuándo toca', () => {
    const now = 100 * HOUR;
    assert.equal(isBackupDue(null, now, 24), true);
    assert.equal(isBackupDue(now - 23 * HOUR, now, 24), false);
    assert.equal(isBackupDue(now - 24 * HOUR, now, 24), true);
    assert.equal(isBackupDue(null, now, 0), false);
  });

  test('ancla de auditoría', () => {
    const hashes = new Map([[1, 'h1'], [2, 'h2']]);
    const hashAt = (id) => hashes.get(id) ?? null;
    assert.deepEqual(checkAuditAnchor(null, hashAt), { ok: true, anclaId: null });
    assert.deepEqual(checkAuditAnchor({ ultimoId: 2, ultimoHash: 'h2' }, hashAt), { ok: true, anclaId: 2 });
    assert.equal(checkAuditAnchor({ ultimoId: 3, ultimoHash: 'h3' }, hashAt).ok, false);
    assert.equal(checkAuditAnchor({ ultimoId: 2, ultimoHash: 'otro' }, hashAt).ok, false);
  });
});

function fileEnv() {
  const root = tempDir('mp-bk-');
  const databaseFile = path.join(root, 'data', 'mateplay.sqlite');
  const dir = path.join(root, 'backups');
  const open = () => {
    const db = openDatabase(databaseFile);
    const store = createStore(db, { auditSecret: SECRET });
    const backups = createBackupManager({ db, store, dir, secret: SECRET, schemaVersion: SCHEMA_VERSION, retention: 3 });
    return { db, store, backups };
  };
  return { databaseFile, dir, open, settings: { dir, secret: SECRET, schemaVersion: SCHEMA_VERSION } };
}

const addUser = (store, name) => store.createUser({ email: `${name}@example.com`, username: name, passwordHash: 'scrypt$x' });

describe('copias y restauración sobre archivos', () => {
  test('crea una copia consistente, firmada y que pasa la validación', () => {
    const env = fileEnv();
    const { db, store, backups } = env.open();
    addUser(store, 'ana');
    store.recordAudit({ action: 'prueba' });

    const backup = backups.create('manual');
    assert.match(backup.archivo, /-manual\.sqlite$/);
    const manifest = validateBackup(env.settings, backup.archivo);
    assert.equal(manifest.versionEsquema, SCHEMA_VERSION);
    assert.equal(manifest.auditoria.ultimoId, store.auditTail().id);

    const copy = new DatabaseSync(path.join(env.dir, backup.archivo), { readOnly: true });
    assert.equal(copy.prepare("SELECT username FROM users WHERE username = 'ana'").get().username, 'ana');
    copy.close();
    assert.deepEqual(backups.list().map((item) => [item.archivo, item.firmaValida]), [[backup.archivo, true]]);
    db.close();
  });

  test('rechaza backups alterados, inexistentes o con nombres peligrosos', () => {
    const env = fileEnv();
    const { db, backups } = env.open();
    const { archivo } = backups.create('manual');
    const file = path.join(env.dir, archivo);

    assert.throws(() => validateBackup(env.settings, '../data/mateplay.sqlite'), (error) => error.status === 400);
    assert.throws(() => validateBackup(env.settings, 'mateplay-20200101-000000-000-manual.sqlite'), (error) => error.status === 404);

    const manifest = JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'));
    fs.writeFileSync(`${file}.json`, JSON.stringify({ ...manifest, bytes: 1 }));
    assert.throws(() => validateBackup(env.settings, archivo), /manifiesto/);
    fs.writeFileSync(`${file}.json`, JSON.stringify(manifest));

    fs.appendFileSync(file, 'basura');
    assert.throws(() => validateBackup(env.settings, archivo), /modificado o está dañado/);
    assert.equal(backups.list()[0].firmaValida, true);
    db.close();
  });

  test('la retención borra los más viejos junto con su manifiesto', () => {
    const env = fileEnv();
    const { db, backups } = env.open();
    const created = [1, 2, 3, 4, 5].map(() => backups.create('manual').archivo);
    const remaining = backups.list().map((item) => item.archivo);
    assert.deepEqual(remaining.sort(), created.slice(2).sort());
    assert.equal(fs.existsSync(path.join(env.dir, `${created[0]}.json`)), false);
    db.close();
  });

  test('restaurar: se programa, deja una copia previa y se aplica al arrancar', () => {
    const env = fileEnv();
    let { db, store, backups } = env.open();
    addUser(store, 'ana');
    const { archivo } = backups.create('manual');
    addUser(store, 'beto');

    const pending = backups.scheduleRestore(archivo, { id: 1, username: 'root' });
    assert.match(pending.backupPrevio, /-pre-restauracion\.sqlite$/);
    assert.equal(backups.pendingRestore().archivo, archivo);
    db.close();

    const applied = applyPendingRestore({ databaseFile: env.databaseFile, ...env.settings });
    assert.deepEqual(applied.solicitadoPor, { id: 1, username: 'root' });
    assert.equal(applyPendingRestore({ databaseFile: env.databaseFile, ...env.settings }), null);

    ({ db, store, backups } = env.open());
    assert.ok(store.findUserByLogin('ana'));
    assert.equal(store.findUserByLogin('beto'), undefined);
    assert.equal(backups.pendingRestore(), null);

    // Lo que había justo antes de restaurar quedó en la copia previa.
    const previous = new DatabaseSync(path.join(env.dir, pending.backupPrevio), { readOnly: true });
    assert.ok(previous.prepare("SELECT 1 AS x FROM users WHERE username = 'beto'").get());
    previous.close();
    db.close();
  });

  test('un pedido de restauración sin firma válida se rechaza y no toca la base', () => {
    const env = fileEnv();
    const { db, store, backups } = env.open();
    addUser(store, 'ana');
    const { archivo } = backups.create('manual');
    db.close();

    fs.writeFileSync(path.join(env.dir, 'restauracion-pendiente.json'), JSON.stringify({ archivo, firma: '0'.repeat(64) }));
    assert.throws(() => applyPendingRestore({ databaseFile: env.databaseFile, ...env.settings }), /firma válida/);
    assert.ok(fs.existsSync(path.join(env.dir, 'restauracion-pendiente.json.rechazado')));
    assert.equal(applyPendingRestore({ databaseFile: env.databaseFile, ...env.settings }), null);
  });

  test('el ancla detecta que se borró el final de la auditoría', () => {
    const env = fileEnv();
    const { db, store, backups } = env.open();
    store.recordAudit({ action: 'uno' });
    store.recordAudit({ action: 'dos' });
    backups.create('manual');
    assert.equal(store.verifyAudit().ok && backups.verifyAnchor().ok, true);

    db.exec('DROP TRIGGER audit_log_no_delete');
    db.exec('DELETE FROM audit_log WHERE id = (SELECT MAX(id) FROM audit_log)');
    assert.equal(store.verifyAudit().ok, true, 'la cadena sola no lo ve');
    assert.deepEqual(backups.verifyAnchor(), { ok: false, anclaId: 2 });
    db.close();
  });
});

describe('API de backups', () => {
  let env;
  beforeEach(async () => {
    env?.ctx.close();
    const ctx = await startTestServer();
    await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
    const ana = await register(ctx.baseUrl, { email: 'ana@example.com', username: 'ana' });
    const admin = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } });
    const as = (session) => (method, pathName, body) => api(ctx.baseUrl, method, `/api${pathName}`, { body, token: session.data.accessToken });
    env = { ctx, asAna: as(ana), asAdmin: as(admin) };
  });
  after(() => env.ctx.close());

  test('exige gestionar_backups', async () => {
    assert.equal((await env.asAna('GET', '/admin/backups')).status, 403);
    assert.equal((await env.asAna('POST', '/admin/backups')).status, 403);
  });

  test('crear, listar, programar y cancelar una restauración; todo queda auditado', async () => {
    const created = await env.asAdmin('POST', '/admin/backups');
    assert.equal(created.status, 201);
    const { archivo } = created.data.backup;

    const listed = await env.asAdmin('GET', '/admin/backups');
    assert.equal(listed.data.backups[0].archivo, archivo);
    assert.equal(listed.data.pendiente, null);
    assert.deepEqual(listed.data.config, { intervaloHoras: 0, retencion: 14 });

    const unconfirmed = await env.asAdmin('POST', `/admin/backups/${archivo}/restaurar`, { confirmacion: 'si' });
    assert.equal(unconfirmed.status, 400);

    const scheduled = await env.asAdmin('POST', `/admin/backups/${archivo}/restaurar`, { confirmacion: archivo });
    assert.equal(scheduled.status, 200);
    assert.match(scheduled.data.aviso, /reiniciar el servidor/);
    assert.equal((await env.asAdmin('GET', '/admin/backups')).data.pendiente.solicitadoPor.username, 'root');
    assert.equal((await env.asAdmin('POST', `/admin/backups/${archivo}/restaurar`, { confirmacion: archivo })).status, 409);

    assert.equal((await env.asAdmin('DELETE', '/admin/backups/restauracion-pendiente')).status, 200);
    assert.equal((await env.asAdmin('DELETE', '/admin/backups/restauracion-pendiente')).status, 404);

    const audit = env.ctx.store.searchAudit({}, { page: 1, pageSize: 100 }).items.map((item) => `${item.accion}:${item.resultado}`);
    assert.ok(audit.includes('backup_crear:ok'));
    assert.ok(audit.includes('backup_restaurar:ok'));
    assert.ok(audit.includes('backup_restaurar:fallo'));
    assert.ok(audit.includes('backup_restaurar_cancelar:ok'));
  });

  test('un nombre con ruta no sale de la carpeta de backups', async () => {
    const res = await env.asAdmin('POST', `/admin/backups/${encodeURIComponent('../mateplay.sqlite')}/restaurar`, { confirmacion: '../mateplay.sqlite' });
    assert.equal(res.status, 400);
  });

  test('la verificación de auditoría incluye el ancla del último backup', async () => {
    await env.asAdmin('POST', '/admin/backups');
    const ok = await env.asAdmin('GET', '/admin/audit/verify');
    assert.equal(ok.data.ok, true);
    assert.equal(ok.data.truncado, false);

    // Tras una verificación correcta el ancla es ese mismo evento: borrar los últimos dos lo deja en evidencia.
    env.ctx.db.exec('DROP TRIGGER audit_log_no_delete');
    env.ctx.db.exec('DELETE FROM audit_log WHERE id >= (SELECT MAX(id) - 1 FROM audit_log)');
    const broken = await env.asAdmin('GET', '/admin/audit/verify');
    assert.equal(broken.data.ok, false);
    assert.equal(broken.data.truncado, true);
  });
});
