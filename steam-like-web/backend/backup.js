import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyAuditChain } from './audit.js';
import { HttpError } from './httpError.js';

export const BACKUP_REASONS = Object.freeze(['manual', 'automatico', 'pre-restauracion', 'cli']);
// El nombre se valida siempre contra este patrón: así un parámetro de la URL nunca puede salir de la carpeta.
const BACKUP_NAME = /^mateplay-(\d{8}-\d{6}-\d{3})-(manual|automatico|pre-restauracion|cli)\.sqlite$/;
const PENDING_FILE = 'restauracion-pendiente.json';
const ANCHOR_FILE = 'ancla-auditoria.json';
const HOUR_MS = 60 * 60 * 1000;

export function backupFileName(date, reason) {
  if (!BACKUP_REASONS.includes(reason)) {
    throw new Error(`Motivo de backup inválido: ${reason}`);
  }
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
  return `mateplay-${stamp}-${reason}.sqlite`;
}

export function parseBackupFileName(name) {
  const match = typeof name === 'string' ? BACKUP_NAME.exec(name) : null;
  return match ? { stamp: match[1], motivo: match[2] } : null;
}

// Firma HMAC de un objeto JSON (sin su campo "firma"): quien edite el manifiesto o el pedido de
// restauración a mano sin conocer el secreto queda en evidencia.
export function signRecord(secret, record) {
  const { firma: _ignored, ...data } = record;
  const canonical = JSON.stringify(Object.keys(data).sort().map((key) => [key, data[key]]));
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export function hasValidSignature(secret, record) {
  if (!record || typeof record.firma !== 'string' || record.firma.length !== 64) return false;
  return crypto.timingSafeEqual(Buffer.from(record.firma, 'hex'), Buffer.from(signRecord(secret, record), 'hex'));
}

// Qué backups borrar para quedarse con los `keep` más nuevos. Los protegidos (por ejemplo, el que
// está programado para restaurarse) no se borran nunca ni ocupan lugar en la cuenta.
export function selectForRetention(backups, keep, protectedNames = []) {
  const candidates = backups
    .filter((backup) => !protectedNames.includes(backup.archivo))
    .sort((a, b) => b.fecha - a.fecha);
  return candidates.slice(keep).map((backup) => backup.archivo);
}

export function isBackupDue(lastBackupAt, now, intervalHours) {
  if (!intervalHours) return false;
  return lastBackupAt === null || now - lastBackupAt >= intervalHours * HOUR_MS;
}

// El ancla es el último evento de auditoría conocido en el momento del backup. Si después ese evento
// ya no está (o cambió), alguien borró el final del registro, cosa que la cadena sola no detecta.
export function checkAuditAnchor(anchor, hashAt) {
  if (!anchor) return { ok: true, anclaId: null };
  const current = hashAt(anchor.ultimoId);
  return { ok: current === anchor.ultimoHash, anclaId: anchor.ultimoId };
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, data) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

// Revisa un backup sin depender de la base abierta: sirve tanto para la API como para el arranque.
export function validateBackup({ dir, secret, schemaVersion }, name) {
  if (!parseBackupFileName(name)) {
    throw new HttpError(400, 'Nombre de backup inválido');
  }
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    throw new HttpError(404, 'El backup no existe');
  }
  const manifest = readJson(`${file}.json`);
  if (!hasValidSignature(secret, manifest) || manifest.archivo !== name) {
    throw new HttpError(422, 'El manifiesto del backup falta o fue modificado');
  }
  if (sha256File(file) !== manifest.sha256) {
    throw new HttpError(422, 'El archivo del backup fue modificado o está dañado');
  }

  const backupDb = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = backupDb.prepare('PRAGMA integrity_check').get();
    if (Object.values(integrity)[0] !== 'ok') {
      throw new HttpError(422, 'El backup no pasa el chequeo de integridad de SQLite');
    }
    const version = backupDb.prepare('PRAGMA user_version').get().user_version;
    if (version > schemaVersion) {
      throw new HttpError(422, 'El backup es de una versión más nueva de la aplicación');
    }
    const hasAudit = backupDb.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'").get();
    if (hasAudit && !verifyAuditChain(secret, backupDb.prepare('SELECT * FROM audit_log ORDER BY id').all()).ok) {
      throw new HttpError(422, 'La auditoría dentro del backup no verifica');
    }
  } finally {
    backupDb.close();
  }
  return manifest;
}

export function createBackupManager({ db, store, dir, secret, schemaVersion, retention }) {
  const settings = { dir, secret, schemaVersion };
  fs.mkdirSync(dir, { recursive: true });

  function list() {
    return fs.readdirSync(dir)
      .filter((name) => parseBackupFileName(name))
      .map((name) => {
        const manifest = readJson(path.join(dir, `${name}.json`));
        const valid = hasValidSignature(secret, manifest) && manifest.archivo === name;
        const { motivo } = parseBackupFileName(name);
        return {
          archivo: name,
          fecha: valid ? manifest.fecha : fs.statSync(path.join(dir, name)).mtimeMs,
          motivo,
          bytes: fs.statSync(path.join(dir, name)).size,
          firmaValida: valid
        };
      })
      .sort((a, b) => b.fecha - a.fecha);
  }

  function pendingRestore() {
    const pending = readJson(path.join(dir, PENDING_FILE));
    return hasValidSignature(secret, pending) ? pending : null;
  }

  function writeAnchor() {
    const tail = store.auditTail();
    if (!tail) return null;
    const anchor = { ultimoId: tail.id, ultimoHash: tail.hash, fecha: Date.now() };
    writeJsonAtomic(path.join(dir, ANCHOR_FILE), { ...anchor, firma: signRecord(secret, anchor) });
    return anchor;
  }

  function readAnchor() {
    const anchor = readJson(path.join(dir, ANCHOR_FILE));
    return hasValidSignature(secret, anchor) ? anchor : null;
  }

  function applyRetention() {
    const pending = pendingRestore();
    const remove = selectForRetention(list(), retention, pending ? [pending.archivo] : []);
    for (const name of remove) {
      fs.rmSync(path.join(dir, name), { force: true });
      fs.rmSync(path.join(dir, `${name}.json`), { force: true });
    }
    return remove;
  }

  function create(reason) {
    let date = new Date();
    while (fs.existsSync(path.join(dir, backupFileName(date, reason)))) {
      date = new Date(date.getTime() + 1);
    }
    const name = backupFileName(date, reason);
    const file = path.join(dir, name);
    const temp = `${file}.tmp`;
    fs.rmSync(temp, { force: true });

    // VACUUM INTO arma una copia consistente aunque la base esté en uso (incluye lo que está en el WAL).
    db.prepare('VACUUM INTO ?').run(temp);
    fs.renameSync(temp, file);

    const tail = store.auditTail();
    const manifest = {
      archivo: name,
      fecha: date.getTime(),
      motivo: reason,
      bytes: fs.statSync(file).size,
      sha256: sha256File(file),
      versionEsquema: db.prepare('PRAGMA user_version').get().user_version,
      auditoria: tail ? { ultimoId: tail.id, ultimoHash: tail.hash } : null
    };
    writeJsonAtomic(`${file}.json`, { ...manifest, firma: signRecord(secret, manifest) });
    writeAnchor();
    const borrados = applyRetention();
    return { archivo: name, fecha: manifest.fecha, motivo: reason, bytes: manifest.bytes, borrados };
  }

  return {
    settings,
    list,
    create,
    pendingRestore,
    readAnchor,
    writeAnchor,

    lastBackupAt(reason) {
      const found = list().find((backup) => backup.motivo === reason && backup.firmaValida);
      return found ? found.fecha : null;
    },

    verifyAnchor: () => checkAuditAnchor(readAnchor(), (id) => store.auditHashAt(id)),

    // La base está abierta mientras el servidor corre, así que no se pisa en caliente: se deja el pedido
    // firmado y se aplica en el próximo arranque, antes de abrir la base.
    scheduleRestore(name, actor) {
      validateBackup(settings, name);
      const seguridad = create('pre-restauracion');
      const pending = {
        archivo: name,
        backupPrevio: seguridad.archivo,
        solicitadoPor: actor ? { id: actor.id, username: actor.username } : null,
        fecha: Date.now()
      };
      writeJsonAtomic(path.join(dir, PENDING_FILE), { ...pending, firma: signRecord(secret, pending) });
      return pending;
    },

    cancelRestore() {
      const pending = pendingRestore();
      fs.rmSync(path.join(dir, PENDING_FILE), { force: true });
      return pending;
    }
  };
}

// Se llama al arrancar, con la base todavía cerrada. Devuelve el pedido aplicado (o null) para auditarlo
// después de abrir la base.
export function applyPendingRestore({ databaseFile, dir, secret, schemaVersion }) {
  const pendingFile = path.join(dir, PENDING_FILE);
  if (!fs.existsSync(pendingFile)) return null;

  const pending = readJson(pendingFile);
  if (!hasValidSignature(secret, pending)) {
    fs.renameSync(pendingFile, `${pendingFile}.rechazado`);
    throw new Error('El pedido de restauración no tiene una firma válida: se ignoró y quedó como .rechazado');
  }
  validateBackup({ dir, secret, schemaVersion }, pending.archivo);

  // Un WAL viejo aplicado sobre la base restaurada la corrompería: se descarta junto con el archivo anterior.
  const staging = `${databaseFile}.restaurando`;
  fs.copyFileSync(path.join(dir, pending.archivo), staging);
  fs.rmSync(`${databaseFile}-wal`, { force: true });
  fs.rmSync(`${databaseFile}-shm`, { force: true });
  fs.renameSync(staging, databaseFile);
  fs.rmSync(pendingFile, { force: true });
  return pending;
}

export function startBackupScheduler(manager, store, intervalHours, onError) {
  if (!intervalHours) {
    // Aun sin backups automáticos, el ancla de auditoría se renueva cada hora.
    const timer = setInterval(() => manager.writeAnchor(), HOUR_MS);
    timer.unref();
    return timer;
  }
  const tick = () => {
    if (!isBackupDue(manager.lastBackupAt('automatico'), Date.now(), intervalHours)) {
      manager.writeAnchor();
      return;
    }
    try {
      const backup = manager.create('automatico');
      store.recordAudit({ action: 'backup_automatico', target: { type: 'backup', id: backup.archivo }, details: { borrados: backup.borrados } });
    } catch (error) {
      store.recordAudit({ action: 'backup_automatico', result: 'fallo', details: { error: error.message } });
      onError?.(error);
    }
  };
  tick();
  // Revisa cada hora (o antes, si el intervalo es menor); unref para no impedir que el proceso termine.
  const timer = setInterval(tick, Math.min(intervalHours, 1) * HOUR_MS);
  timer.unref();
  return timer;
}
