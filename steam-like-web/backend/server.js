import path from 'node:path';
import dotenv from 'dotenv';
import { backendDir, loadConfig } from './config.js';
import { SCHEMA_VERSION, createStore, openDatabase } from './db.js';
import { applyPendingRestore, createBackupManager, startBackupScheduler } from './backup.js';
import { createApp } from './app.js';
import { ensureAdmin } from './seed.js';
import { seedCatalog } from './catalog.js';

dotenv.config({ path: path.join(backendDir, '.env') });

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`No se puede iniciar: ${error.message}`);
  process.exit(1);
}

const backupSettings = { dir: config.backup.dir, secret: config.auditSecret, schemaVersion: SCHEMA_VERSION };
let restored = null;
if (config.databaseFile !== ':memory:') {
  try {
    restored = applyPendingRestore({ databaseFile: config.databaseFile, ...backupSettings });
  } catch (error) {
    console.error(`No se pudo restaurar el backup: ${error.message}`);
    process.exit(1);
  }
}

const db = openDatabase(config.databaseFile);
const store = createStore(db, { auditSecret: config.auditSecret });
const backups = createBackupManager({ db, store, ...backupSettings, retention: config.backup.retention });

if (restored) {
  store.recordAudit({
    actor: restored.solicitadoPor,
    action: 'backup_restaurado',
    target: { type: 'backup', id: restored.archivo },
    details: { backupPrevio: restored.backupPrevio }
  });
  // La base volvió atrás: el ancla pasa a ser el final del registro restaurado.
  backups.writeAnchor();
  console.log(`Base restaurada desde ${restored.archivo}. Copia previa: ${restored.backupPrevio}`);
}

const seededGames = seedCatalog(store, config.frontendDir);
if (seededGames > 0) {
  console.log(`Catálogo inicial cargado: ${seededGames} juegos desde assets/games.json`);
}

const seed = await ensureAdmin(store, config.admin);
if (seed.created) {
  console.log(`Administrador inicial creado: ${seed.email}`);
} else if (seed.reason === 'sin-configuracion') {
  console.warn('No hay ningún administrador. Define ADMIN_EMAIL, ADMIN_USERNAME y ADMIN_PASSWORD en backend/.env y reinicia.');
}

startBackupScheduler(backups, store, config.backup.intervalHours, (error) => {
  console.error(`Falló el backup automático: ${error.message}`);
});

createApp({ config, store, backups }).listen(config.port, () => {
  console.log(`Mate-Play escuchando en http://localhost:${config.port}`);
});
