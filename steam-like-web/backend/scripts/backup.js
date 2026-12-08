// Uso:
//   npm run backup                          crea un backup
//   npm run backup -- listar                lista los backups
//   npm run backup -- restaurar <archivo>   programa la restauración (se aplica al reiniciar el servidor)
//   npm run backup -- cancelar              cancela la restauración programada
import path from 'node:path';
import dotenv from 'dotenv';
import { createBackupManager } from '../backup.js';
import { backendDir, loadConfig } from '../config.js';
import { SCHEMA_VERSION, createStore, openDatabase } from '../db.js';

dotenv.config({ path: path.join(backendDir, '.env') });

const CLI_ACTOR = { id: null, username: 'cli' };

function run([command = 'crear', archivo]) {
  const config = loadConfig();
  if (config.databaseFile === ':memory:') {
    throw new Error('Con DATABASE_FILE=:memory: no hay nada que respaldar');
  }
  const db = openDatabase(config.databaseFile);
  const store = createStore(db, { auditSecret: config.auditSecret });
  const backups = createBackupManager({
    db, store, dir: config.backup.dir, secret: config.auditSecret, schemaVersion: SCHEMA_VERSION, retention: config.backup.retention
  });

  try {
    if (command === 'crear') {
      const backup = backups.create('cli');
      store.recordAudit({ actor: CLI_ACTOR, action: 'backup_crear', target: { type: 'backup', id: backup.archivo }, details: { origen: 'cli', borrados: backup.borrados } });
      console.log(`Backup creado: ${path.join(config.backup.dir, backup.archivo)} (${backup.bytes} bytes)`);
      if (backup.borrados.length) console.log(`Borrados por retención: ${backup.borrados.join(', ')}`);
    } else if (command === 'listar') {
      const pending = backups.pendingRestore();
      for (const backup of backups.list()) {
        const flags = [backup.firmaValida ? '' : 'FIRMA INVÁLIDA', pending?.archivo === backup.archivo ? 'RESTAURACIÓN PROGRAMADA' : '']
          .filter(Boolean).join(' ');
        console.log(`${backup.archivo}  ${new Date(backup.fecha).toLocaleString('es-AR')}  ${backup.bytes} bytes ${flags}`);
      }
    } else if (command === 'restaurar') {
      if (!archivo) throw new Error('Falta el nombre del backup: npm run backup -- restaurar <archivo>');
      if (backups.pendingRestore()) throw new Error('Ya hay una restauración programada: cancélala primero');
      const pending = backups.scheduleRestore(archivo, CLI_ACTOR);
      store.recordAudit({ actor: CLI_ACTOR, action: 'backup_restaurar', target: { type: 'backup', id: archivo }, details: { origen: 'cli', backupPrevio: pending.backupPrevio } });
      console.log(`Restauración programada. Copia de seguridad previa: ${pending.backupPrevio}`);
      console.log('Se aplica la próxima vez que arranque el servidor.');
    } else if (command === 'cancelar') {
      const pending = backups.cancelRestore();
      if (pending) {
        store.recordAudit({ actor: CLI_ACTOR, action: 'backup_restaurar_cancelar', target: { type: 'backup', id: pending.archivo }, details: { origen: 'cli' } });
      }
      console.log(pending ? `Restauración de ${pending.archivo} cancelada.` : 'No había ninguna restauración programada.');
    } else {
      throw new Error(`Comando desconocido: ${command}. Usa crear, listar, restaurar o cancelar.`);
    }
  } finally {
    db.close();
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}
