import crypto from 'node:crypto';
import { HttpError } from './httpError.js';

export const GENESIS_HASH = '0'.repeat(64);
export const AUDIT_RESULTS = Object.freeze(['ok', 'fallo', 'denegado']);
const MAX_DETAIL_CHARS = 2000;

// Orden fijo de campos: el hash tiene que dar igual al registrar y al verificar.
function canonical(entry) {
  return JSON.stringify([
    entry.id,
    entry.created_at,
    entry.actor_id ?? null,
    entry.actor_username ?? null,
    entry.action,
    entry.target_type ?? null,
    entry.target_id ?? null,
    entry.result,
    entry.ip ?? null,
    entry.user_agent ?? null,
    entry.details
  ]);
}

// HMAC encadenado: cada fila firma su contenido junto con el hash de la anterior. Quien edite, borre o
// intercale una fila sin conocer el secreto rompe la cadena desde ese punto.
export function computeAuditHash(secret, prevHash, entry) {
  return crypto.createHmac('sha256', secret).update(prevHash).update(canonical(entry)).digest('hex');
}

export function verifyAuditChain(secret, rows) {
  let prevHash = GENESIS_HASH;
  let expectedId = rows[0]?.id ?? 1;
  for (const row of rows) {
    if (row.id !== expectedId || row.prev_hash !== prevHash || computeAuditHash(secret, prevHash, row) !== row.hash) {
      return { ok: false, total: rows.length, rotoEn: row.id };
    }
    prevHash = row.hash;
    expectedId += 1;
  }
  return { ok: true, total: rows.length, rotoEn: null };
}

// Planillas como Excel ejecutan celdas que empiezan con = + - @: se neutralizan con una comilla.
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Fechas del filtro en formato AAAA-MM-DD, interpretadas en la hora local del servidor.
export function dayRange(desde, hasta) {
  const parse = (value, endOfDay) => {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, 'Fecha inválida: usa el formato AAAA-MM-DD');
    const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}`);
    if (Number.isNaN(date.getTime())) throw new HttpError(400, 'Fecha inválida');
    return date.getTime();
  };
  return { from: parse(desde, false), to: parse(hasta, true) };
}

function clientIp(req) {
  return String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/, '') || null;
}

function serializeDetails(details) {
  const text = JSON.stringify(details ?? {});
  return text.length > MAX_DETAIL_CHARS ? JSON.stringify({ truncado: text.slice(0, MAX_DETAIL_CHARS) }) : text;
}

export function createAuditStore(db, secret) {
  const sql = {
    last: db.prepare('SELECT id, hash FROM audit_log ORDER BY id DESC LIMIT 1'),
    insert: db.prepare(`INSERT INTO audit_log (id, created_at, actor_id, actor_username, action, target_type, target_id,
        result, ip, user_agent, details, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    all: db.prepare('SELECT * FROM audit_log ORDER BY id'),
    actions: db.prepare('SELECT DISTINCT action FROM audit_log ORDER BY action'),
    hashAt: db.prepare('SELECT hash FROM audit_log WHERE id = ?')
  };

  function buildFilter({ from, to, actor, action, result }) {
    const clauses = [];
    const params = [];
    if (from !== null && from !== undefined) { clauses.push('created_at >= ?'); params.push(from); }
    if (to !== null && to !== undefined) { clauses.push('created_at <= ?'); params.push(to); }
    if (actor) { clauses.push('actor_username = ? COLLATE NOCASE'); params.push(actor); }
    if (action) { clauses.push('action = ?'); params.push(action); }
    if (result) { clauses.push('result = ?'); params.push(result); }
    return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
  }

  function toEntry(row) {
    let details = {};
    try {
      details = JSON.parse(row.details);
    } catch {
      details = { invalido: row.details };
    }
    return {
      id: row.id,
      fecha: row.created_at,
      actorId: row.actor_id,
      actor: row.actor_username,
      accion: row.action,
      objetivoTipo: row.target_type,
      objetivoId: row.target_id,
      resultado: row.result,
      ip: row.ip,
      userAgent: row.user_agent,
      detalles: details
    };
  }

  function recordAudit({ req, actor, action, target, result = 'ok', details }) {
    const who = actor ?? req?.user ?? null;
    const entry = {
      created_at: Date.now(),
      actor_id: who?.id ?? null,
      actor_username: who?.username ?? null,
      action,
      target_type: target?.type ?? null,
      target_id: target?.id === undefined || target?.id === null ? null : String(target.id),
      result,
      ip: clientIp(req),
      user_agent: req?.get?.('user-agent')?.slice(0, 300) ?? null,
      details: serializeDetails(details)
    };

    // Node atiende un pedido a la vez y node:sqlite es síncrono: leer el último hash e insertar no se intercala.
    const last = sql.last.get();
    entry.id = (last?.id ?? 0) + 1;
    const prevHash = last?.hash ?? GENESIS_HASH;
    const hash = computeAuditHash(secret, prevHash, entry);
    sql.insert.run(entry.id, entry.created_at, entry.actor_id, entry.actor_username, entry.action, entry.target_type,
      entry.target_id, entry.result, entry.ip, entry.user_agent, entry.details, prevHash, hash);
  }

  return {
    recordAudit,

    searchAudit(filters, { page = 1, pageSize = 50 } = {}) {
      const { where, params } = buildFilter(filters);
      const total = db.prepare(`SELECT COUNT(*) AS total FROM audit_log ${where}`).get(...params).total;
      const rows = db.prepare(`SELECT * FROM audit_log ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...params, pageSize, (page - 1) * pageSize);
      return { items: rows.map(toEntry), total, pagina: page, porPagina: pageSize };
    },

    exportAudit(filters, limit) {
      const { where, params } = buildFilter(filters);
      return db.prepare(`SELECT * FROM audit_log ${where} ORDER BY id LIMIT ?`).all(...params, limit).map(toEntry);
    },

    auditActions: () => sql.actions.all().map((row) => row.action),

    verifyAudit: () => verifyAuditChain(secret, sql.all.all()),

    auditTail: () => sql.last.get() ?? null,

    auditHashAt: (id) => sql.hashAt.get(id)?.hash ?? null
  };
}

// Envuelve un handler: registra la acción como ok, fallo o denegado según cómo termine.
// El handler completa req.audit.target y req.audit.details con lo que corresponda auditar.
export function audited(action, handler) {
  return async (req, res, next) => {
    req.audit = { target: null, details: {} };
    const store = req.app.locals.store;
    try {
      await handler(req, res);
      store.recordAudit({ req, action, target: req.audit.target, details: req.audit.details });
    } catch (error) {
      if (error instanceof HttpError) {
        store.recordAudit({
          req,
          action,
          target: req.audit.target,
          result: error.status === 403 ? 'denegado' : 'fallo',
          details: { ...req.audit.details, error: error.message }
        });
      }
      next(error);
    }
  };
}
