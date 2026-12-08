import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { averageTicket, fillDailySeries, groupByWeek, percentChange, periodBounds } from '../dashboard.js';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer } from './helpers.js';

describe('cálculos del dashboard', () => {
  test('el período incluye hoy y arranca a medianoche; el anterior es contiguo y del mismo largo', () => {
    const now = new Date(2026, 2, 10, 15, 30).getTime();
    const { from, to, previousFrom, previousTo } = periodBounds(now, 7);
    assert.equal(from, new Date(2026, 2, 4).getTime());
    assert.equal(to, now);
    assert.equal(previousFrom, new Date(2026, 1, 25).getTime());
    assert.equal(previousTo, from - 1);
  });

  test('completa los días sin datos con cero y respeta el orden', () => {
    const from = new Date(2026, 1, 27).getTime();
    const series = fillDailySeries([{ dia: '2026-03-01', valor: 5 }], from, 4);
    assert.deepEqual(series, [
      { dia: '2026-02-27', valor: 0 },
      { dia: '2026-02-28', valor: 0 },
      { dia: '2026-03-01', valor: 5 },
      { dia: '2026-03-02', valor: 0 }
    ]);
  });

  test('agrupa por semanas, con una última semana parcial', () => {
    const daily = Array.from({ length: 9 }, (_, index) => ({ dia: `d${index}`, valor: index }));
    assert.deepEqual(groupByWeek(daily), [
      { desde: 'd0', hasta: 'd6', valor: 21 },
      { desde: 'd7', hasta: 'd8', valor: 15 }
    ]);
  });

  test('variación porcentual con un decimal; sin base devuelve null', () => {
    assert.equal(percentChange(150, 100), 50);
    assert.equal(percentChange(50, 100), -50);
    assert.equal(percentChange(1, 3), -66.7);
    assert.equal(percentChange(10, 0), null);
    assert.equal(percentChange(0, 0), null);
  });

  test('ticket promedio en centavos, sin dividir por cero', () => {
    assert.equal(averageTicket(5000, 2), 2500);
    assert.equal(averageTicket(1000, 3), 333);
    assert.equal(averageTicket(0, 0), 0);
  });
});

describe('endpoint del dashboard', () => {
  let env;
  beforeEach(async () => {
    env?.ctx.close();
    const ctx = await startTestServer();
    await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
    const ana = await register(ctx.baseUrl, { email: 'ana@example.com', username: 'ana' });
    const beto = await register(ctx.baseUrl, { email: 'beto@example.com', username: 'beto' });
    const admin = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } });
    const as = (session) => (method, pathName, body) => api(ctx.baseUrl, method, `/api${pathName}`, { body, token: session.data.accessToken });
    env = { ctx, asAna: as(ana), asBeto: as(beto), asAdmin: as(admin) };
  });
  after(() => env.ctx.close());

  test('exige ver_reportes y valida el período', async () => {
    assert.equal((await env.asAna('GET', '/admin/dashboard')).status, 403);
    assert.equal((await env.asAdmin('GET', '/admin/dashboard?dias=5')).status, 400);
    assert.equal((await env.asAdmin('GET', '/admin/dashboard?dias=30')).status, 200);
  });

  test('ventas, recargas, usuarios y tops con datos reales', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 100 });
    await env.asAna('POST', '/purchases', { gameId: 1 });
    await env.asBeto('POST', '/me/wallet/deposit', { monto: 50 });
    await env.asBeto('POST', '/purchases', { gameId: 1 });
    await env.asBeto('POST', '/purchases', { gameId: 6 });
    const mods = (await api(env.ctx.baseUrl, 'GET', '/api/games/1/mods')).data.mods;
    await env.asAna('POST', `/mods/${mods[0].id}/downloads`);

    const { data } = await env.asAdmin('GET', '/admin/dashboard?dias=7');
    assert.equal(data.periodo.agrupacion, 'dia');
    assert.equal(data.ventas.recaudacion, 64.99);
    assert.equal(data.ventas.transacciones, 3);
    assert.equal(data.ventas.ticketPromedio, 21.66);
    assert.equal(data.ventas.recargas, 150);
    assert.equal(data.ventas.variacionRecaudacion, null);
    assert.equal(data.ventas.serie.length, 7);
    assert.equal(data.ventas.serie.at(-1).valor, 64.99);
    assert.equal(data.ventas.serie.slice(0, -1).every((day) => day.valor === 0), true);

    assert.deepEqual([data.usuarios.total, data.usuarios.activos, data.usuarios.nuevos], [3, 3, 3]);
    assert.deepEqual(data.usuarios.porRol, [{ role: 'cliente', total: 2 }, { role: 'administrador', total: 1 }]);
    assert.deepEqual(data.topJuegos[0], { gameId: 1, title: 'Ready Or Not', ventas: 2, total: 50 });
    assert.equal(data.topMods[0].title, mods[0].title);
    assert.deepEqual(data.catalogo, { juegosActivos: 15, juegosConVentas: 2 });
  });

  test('a 30 días agrupa por semana', async () => {
    const { data } = await env.asAdmin('GET', '/admin/dashboard?dias=30');
    assert.equal(data.periodo.agrupacion, 'semana');
    assert.equal(data.ventas.serie.length, 5);
    assert.equal(data.seguridad.serieLoginsFallidos.length, 5);
  });

  test('indicadores de seguridad desde la auditoría', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'beto', password: `Mala-Clave-000${attempt}!` } });
    }
    await env.asAna('GET', '/admin/users');

    const { data } = await env.asAdmin('GET', '/admin/dashboard');
    assert.equal(data.seguridad.loginsFallidos, 5);
    assert.equal(data.seguridad.cuentasBloqueadas, 1);
    assert.equal(data.seguridad.accesosDenegados, 1);
    assert.equal(data.usuarios.bloqueadosAhora, 1);
    assert.equal(data.seguridad.serieLoginsFallidos.at(-1).valor, 5);
  });

  test('la actividad reciente sólo aparece con ver_auditoria', async () => {
    const full = await env.asAdmin('GET', '/admin/dashboard');
    assert.ok(full.data.actividadReciente.length > 0);

    await env.asAdmin('PUT', '/admin/users/2/permisos', { permisos: ['ver_reportes'] });
    const ana = await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const limited = await api(env.ctx.baseUrl, 'GET', '/api/admin/dashboard', { token: ana.data.accessToken });
    assert.equal(limited.status, 200);
    assert.equal(limited.data.actividadReciente, null);
  });
});
