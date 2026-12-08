import { fromCents } from './money.js';

export const DASHBOARD_PERIODS = Object.freeze([7, 30, 90]);

function localDayKey(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Período de N días que termina hoy (incluido), más el período anterior de igual largo para comparar.
// Los cortes son a medianoche en la hora local del servidor, igual que los agrupamientos por día en SQL.
export function periodBounds(now, days) {
  const end = new Date(now);
  const startOfToday = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const from = new Date(startOfToday);
  from.setDate(from.getDate() - (days - 1));
  const previousFrom = new Date(from);
  previousFrom.setDate(previousFrom.getDate() - days);
  return { from: from.getTime(), to: end.getTime(), previousFrom: previousFrom.getTime(), previousTo: from.getTime() - 1 };
}

// Una entrada por día del período, con 0 en los días sin datos: el gráfico no debe saltear días.
export function fillDailySeries(rows, from, days) {
  const byDay = new Map(rows.map((row) => [row.dia, row.valor]));
  const series = [];
  const cursor = new Date(from);
  for (let index = 0; index < days; index += 1) {
    const key = localDayKey(cursor);
    series.push({ dia: key, valor: byDay.get(key) ?? 0 });
    cursor.setDate(cursor.getDate() + 1);
  }
  return series;
}

// Con muchos días, sumar de a semanas (bloques de 7 desde el inicio del período) mantiene el gráfico legible.
export function groupByWeek(series) {
  const weeks = [];
  for (let index = 0; index < series.length; index += 7) {
    const chunk = series.slice(index, index + 7);
    weeks.push({ desde: chunk[0].dia, hasta: chunk[chunk.length - 1].dia, valor: chunk.reduce((sum, item) => sum + item.valor, 0) });
  }
  return weeks;
}

// Variación porcentual contra el período anterior; null si antes no hubo nada (no hay base para comparar).
export function percentChange(current, previous) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function averageTicket(totalCents, transactions) {
  return transactions ? Math.round(totalCents / transactions) : 0;
}

export function createDashboardStore(db) {
  const DAY = "date(created_at / 1000, 'unixepoch', 'localtime')";
  const sql = {
    users: db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(active), 0) AS activos,
        COALESCE(SUM(CASE WHEN locked_until > ? THEN 1 ELSE 0 END), 0) AS bloqueados,
        COALESCE(SUM(CASE WHEN created_at BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS nuevos,
        COALESCE(SUM(CASE WHEN created_at BETWEEN ? AND ? THEN 1 ELSE 0 END), 0) AS nuevosAntes
      FROM users`),
    usersByRole: db.prepare('SELECT role, COUNT(*) AS total FROM users GROUP BY role ORDER BY total DESC, role'),
    sales: db.prepare('SELECT COUNT(*) AS transacciones, COALESCE(SUM(price_cents), 0) AS total FROM purchases WHERE created_at BETWEEN ? AND ?'),
    salesAllTime: db.prepare('SELECT COUNT(*) AS transacciones, COALESCE(SUM(price_cents), 0) AS total FROM purchases'),
    salesByDay: db.prepare(`SELECT ${DAY} AS dia, SUM(price_cents) AS valor FROM purchases
      WHERE created_at BETWEEN ? AND ? GROUP BY dia`),
    deposits: db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS total FROM wallet_movements
      WHERE kind = 'recarga' AND created_at BETWEEN ? AND ?`),
    topGames: db.prepare(`SELECT g.id AS gameId, g.title, COUNT(*) AS ventas, SUM(p.price_cents) AS total
      FROM purchases p JOIN games g ON g.id = p.game_id
      WHERE p.created_at BETWEEN ? AND ? GROUP BY g.id ORDER BY ventas DESC, total DESC, g.title LIMIT 5`),
    topMods: db.prepare(`SELECT mod_id AS modId, COUNT(*) AS descargas FROM mod_downloads
      WHERE created_at BETWEEN ? AND ? GROUP BY mod_id ORDER BY descargas DESC, mod_id LIMIT 5`),
    catalog: db.prepare(`SELECT COUNT(*) AS activos,
        (SELECT COUNT(DISTINCT game_id) FROM purchases WHERE created_at BETWEEN ? AND ?) AS conVentas
      FROM games WHERE active = 1`),
    auditCount: db.prepare('SELECT COUNT(*) AS total FROM audit_log WHERE action = ? AND result = ? AND created_at BETWEEN ? AND ?'),
    failedLoginsByDay: db.prepare(`SELECT ${DAY} AS dia, COUNT(*) AS valor FROM audit_log
      WHERE action = 'login' AND result = 'fallo' AND created_at BETWEEN ? AND ? GROUP BY dia`)
  };

  return {
    dashboard({ days, now = Date.now() }) {
      const { from, to, previousFrom, previousTo } = periodBounds(now, days);
      const users = sql.users.get(now, from, to, previousFrom, previousTo);
      const sales = sql.sales.get(from, to);
      const previousSales = sql.sales.get(previousFrom, previousTo);
      const allTime = sql.salesAllTime.get();
      const deposits = sql.deposits.get(from, to).total;
      const previousDeposits = sql.deposits.get(previousFrom, previousTo).total;
      const catalog = sql.catalog.get(from, to);
      const countAudit = (action, result, start, end) => sql.auditCount.get(action, result, start, end).total;
      const failedLogins = countAudit('login', 'fallo', from, to);

      const salesSeries = fillDailySeries(sql.salesByDay.all(from, to), from, days)
        .map((item) => ({ ...item, valor: fromCents(item.valor) }));
      const failedSeries = fillDailySeries(sql.failedLoginsByDay.all(from, to), from, days);

      return {
        periodo: { dias: days, desde: from, hasta: to, agrupacion: days > 14 ? 'semana' : 'dia' },
        usuarios: {
          total: users.total,
          activos: users.activos,
          inactivos: users.total - users.activos,
          bloqueadosAhora: users.bloqueados,
          nuevos: users.nuevos,
          variacionNuevos: percentChange(users.nuevos, users.nuevosAntes),
          porRol: sql.usersByRole.all().map((row) => ({ role: row.role, total: row.total }))
        },
        ventas: {
          recaudacion: fromCents(sales.total),
          transacciones: sales.transacciones,
          ticketPromedio: fromCents(averageTicket(sales.total, sales.transacciones)),
          variacionRecaudacion: percentChange(sales.total, previousSales.total),
          variacionTransacciones: percentChange(sales.transacciones, previousSales.transacciones),
          recaudacionHistorica: fromCents(allTime.total),
          transaccionesHistoricas: allTime.transacciones,
          recargas: fromCents(deposits),
          variacionRecargas: percentChange(deposits, previousDeposits),
          serie: days > 14 ? groupByWeek(salesSeries) : salesSeries
        },
        catalogo: { juegosActivos: catalog.activos, juegosConVentas: catalog.conVentas },
        topJuegos: sql.topGames.all(from, to).map((row) => ({ ...row, total: fromCents(row.total) })),
        topMods: sql.topMods.all(from, to),
        seguridad: {
          loginsFallidos: failedLogins,
          variacionLoginsFallidos: percentChange(failedLogins, countAudit('login', 'fallo', previousFrom, previousTo)),
          accesosDenegados: countAudit('acceso_denegado', 'denegado', from, to),
          cuentasBloqueadas: countAudit('cuenta_bloqueada', 'ok', from, to),
          sesionesReutilizadas: countAudit('sesion_reutilizada', 'denegado', from, to),
          serieLoginsFallidos: days > 14 ? groupByWeek(failedSeries) : failedSeries
        }
      };
    }
  };
}
