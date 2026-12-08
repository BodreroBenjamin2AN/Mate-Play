import { Router } from 'express';
import { z } from 'zod';
import { AUDIT_RESULTS, csvCell, dayRange } from '../audit.js';
import { HttpError } from '../httpError.js';
import { createRequireAuth, requirePermission } from '../middleware/auth.js';

const MAX_EXPORT_ROWS = 50_000;

const filterSchema = z.object({
  desde: z.string().optional(),
  hasta: z.string().optional(),
  usuario: z.string().trim().max(254).optional(),
  accion: z.string().trim().regex(/^[a-z_]{1,50}$/, 'Acción inválida').optional(),
  resultado: z.enum(AUDIT_RESULTS).optional(),
  pagina: z.coerce.number().int().min(1).max(100_000).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(50)
});

const CSV_COLUMNS = ['id', 'fecha', 'actorId', 'actor', 'accion', 'objetivoTipo', 'objetivoId', 'resultado', 'ip', 'userAgent', 'detalles'];

function readFilters(query) {
  // Un parámetro vacío en la URL equivale a no filtrar por él.
  const cleaned = Object.fromEntries(Object.entries(query).filter(([, value]) => value !== ''));
  const parsed = filterSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues.map((issue) => issue.message).join(' '));
  }
  const { desde, hasta, usuario, accion, resultado, pagina, porPagina } = parsed.data;
  const { from, to } = dayRange(desde, hasta);
  return { filters: { from, to, actor: usuario, action: accion, result: resultado }, page: pagina, pageSize: porPagina };
}

export function createAuditRouter({ store, config, backups }) {
  const router = Router();
  router.use('/audit', createRequireAuth({ store, config }), requirePermission('ver_auditoria'));

  router.get('/audit', (req, res) => {
    const { filters, page, pageSize } = readFilters(req.query);
    res.json(store.searchAudit(filters, { page, pageSize }));
  });

  router.get('/audit/acciones', (_req, res) => {
    res.json({ acciones: store.auditActions() });
  });

  router.get('/audit/verify', (req, res) => {
    const chain = store.verifyAudit();
    const anchor = backups.verifyAnchor();
    // Si falta el último evento conocido al hacer el backup, se borró el final del registro.
    const result = { ...chain, ok: chain.ok && anchor.ok, truncado: !anchor.ok, anclaId: anchor.anclaId };
    store.recordAudit({ req, action: 'auditoria_verificar', result: result.ok ? 'ok' : 'fallo', details: result });
    // Con la cadena verificada, el ancla avanza hasta acá: achica la ventana en la que un borrado al final pasa inadvertido.
    if (result.ok) backups.writeAnchor();
    res.json(result);
  });

  router.get('/audit/export.csv', (req, res) => {
    const { filters } = readFilters(req.query);
    const entries = store.exportAudit(filters, MAX_EXPORT_ROWS);
    store.recordAudit({ req, action: 'auditoria_exportar', details: { filas: entries.length, filtros: req.query } });

    const lines = [CSV_COLUMNS.join(',')];
    for (const entry of entries) {
      lines.push(CSV_COLUMNS.map((column) => {
        if (column === 'fecha') return csvCell(new Date(entry.fecha).toISOString());
        if (column === 'detalles') return csvCell(JSON.stringify(entry.detalles));
        return csvCell(entry[column]);
      }).join(','));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="auditoria-${stamp}.csv"`);
    // BOM para que Excel abra bien los acentos.
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  return router;
}
