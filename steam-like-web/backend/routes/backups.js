import { Router } from 'express';
import { z } from 'zod';
import { audited } from '../audit.js';
import { HttpError } from '../httpError.js';
import { createRequireAuth, requirePermission } from '../middleware/auth.js';

const restoreSchema = z.object({ confirmacion: z.string().max(100) });

export function createBackupsRouter({ store, config, backups }) {
  const router = Router();
  router.use('/backups', createRequireAuth({ store, config }), requirePermission('gestionar_backups'));

  // Los archivos no se descargan desde el panel: tienen hashes de contraseñas y emails de todos los usuarios.
  router.get('/backups', (_req, res) => {
    res.json({
      backups: backups.list(),
      pendiente: backups.pendingRestore(),
      config: { intervaloHoras: config.backup.intervalHours, retencion: config.backup.retention }
    });
  });

  router.post('/backups', audited('backup_crear', (req, res) => {
    const backup = backups.create('manual');
    req.audit.target = { type: 'backup', id: backup.archivo };
    req.audit.details = { bytes: backup.bytes, borrados: backup.borrados };
    res.status(201).json({ backup });
  }));

  router.post('/backups/:archivo/restaurar', audited('backup_restaurar', (req, res) => {
    const { archivo } = req.params;
    req.audit.target = { type: 'backup', id: archivo };
    const parsed = restoreSchema.safeParse(req.body);
    // Hay que escribir el nombre del archivo: un clic equivocado no puede pisar la base.
    if (!parsed.success || parsed.data.confirmacion !== archivo) {
      throw new HttpError(400, 'Para confirmar, escribe el nombre exacto del backup');
    }
    if (backups.pendingRestore()) {
      throw new HttpError(409, 'Ya hay una restauración programada: cancélala antes de programar otra');
    }
    const pendiente = backups.scheduleRestore(archivo, req.user);
    req.audit.details = { backupPrevio: pendiente.backupPrevio };
    res.json({
      pendiente,
      aviso: 'La restauración se aplica al reiniciar el servidor. Hasta entonces todo sigue igual.'
    });
  }));

  router.delete('/backups/restauracion-pendiente', audited('backup_restaurar_cancelar', (req, res) => {
    const pendiente = backups.cancelRestore();
    if (!pendiente) {
      throw new HttpError(404, 'No hay ninguna restauración programada');
    }
    req.audit.target = { type: 'backup', id: pendiente.archivo };
    res.json({ ok: true });
  }));

  return router;
}
