import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GENESIS_HASH, computeAuditHash, csvCell, dayRange, verifyAuditChain } from '../audit.js';
import { createStore, openDatabase } from '../db.js';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer } from './helpers.js';

const SECRET = 'a'.repeat(48);

describe('funciones de auditoría', () => {
  function chain(count) {
    const rows = [];
    let prev = GENESIS_HASH;
    for (let id = 1; id <= count; id += 1) {
      const row = { id, created_at: id, actor_id: 1, actor_username: 'ana', action: 'login', target_type: null,
        target_id: null, result: 'ok', ip: '127.0.0.1', user_agent: 'test', details: '{}' };
      row.prev_hash = prev;
      row.hash = computeAuditHash(SECRET, prev, row);
      prev = row.hash;
      rows.push(row);
    }
    return rows;
  }

  test('una cadena intacta verifica', () => {
    assert.deepEqual(verifyAuditChain(SECRET, chain(5)), { ok: true, total: 5, rotoEn: null });
    assert.deepEqual(verifyAuditChain(SECRET, []), { ok: true, total: 0, rotoEn: null });
  });

  test('detecta una fila editada, borrada o firmada con otro secreto', () => {
    const edited = chain(5);
    edited[2].result = 'fallo';
    assert.equal(verifyAuditChain(SECRET, edited).rotoEn, 3);

    const removed = chain(5);
    removed.splice(1, 1);
    assert.equal(verifyAuditChain(SECRET, removed).rotoEn, 3);

    assert.equal(verifyAuditChain('b'.repeat(48), chain(3)).rotoEn, 1);
  });

  test('csvCell escapa comillas, separadores y fórmulas', () => {
    assert.equal(csvCell('hola'), 'hola');
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('dijo "hola"'), '"dijo ""hola"""');
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(csvCell('+54 11'), "'+54 11");
    assert.equal(csvCell('-1'), "'-1");
    assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(csvCell(null), '');
  });

  test('dayRange interpreta días completos en hora local y rechaza formatos raros', () => {
    const { from, to } = dayRange('2026-03-01', '2026-03-01');
    assert.equal(new Date(from).getHours(), 0);
    assert.equal(to - from, 24 * 60 * 60 * 1000 - 1);
    assert.deepEqual(dayRange(undefined, undefined), { from: null, to: null });
    assert.throws(() => dayRange('01/03/2026'), /Fecha inválida/);
  });
});

async function setup() {
  const ctx = await startTestServer();
  await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
  const ana = await register(ctx.baseUrl, { email: 'ana@example.com', username: 'ana' });
  const admin = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } });
  const as = (session) => (method, pathName, body) => api(ctx.baseUrl, method, `/api${pathName}`, { body, token: session.data.accessToken });
  const search = async (query = '') => (await as(admin)('GET', `/admin/audit${query}`)).data;
  return { ctx, asAna: as(ana), asAdmin: as(admin), search };
}

describe('registro de eventos', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('registro y login correcto quedan auditados con IP', async () => {
    const { items } = await env.search('?accion=login&resultado=ok');
    assert.equal(items[0].actor, 'root');
    assert.equal(items[0].ip, '127.0.0.1');
    const registro = (await env.search('?accion=registro')).items[0];
    assert.equal(registro.actor, 'ana');
    assert.equal(registro.objetivoTipo, 'usuario');
  });

  test('login fallido, bloqueo y usuario inexistente', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: `Mala-Clave-000${attempt}!` } });
    }
    await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'fantasma', password: 'x' } });

    const fallos = (await env.search('?accion=login&resultado=fallo')).items;
    assert.equal(fallos.filter((item) => item.actor === 'ana').length, 5);
    assert.equal(fallos.find((item) => item.actor === null).detalles.identificador, 'fantasma');
    assert.equal((await env.search('?accion=cuenta_bloqueada')).total, 1);
  });

  test('si parece una contraseña tipeada como usuario, no se guarda', async () => {
    await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'MiClave!Secreta1', password: 'x' } });
    const item = (await env.search('?accion=login&resultado=fallo')).items[0];
    assert.equal(item.detalles.identificador, '(oculto)');
  });

  test('acceso denegado por falta de permiso', async () => {
    await env.asAna('GET', '/admin/users');
    const item = (await env.search('?accion=acceso_denegado')).items[0];
    assert.equal(item.actor, 'ana');
    assert.equal(item.resultado, 'denegado');
    assert.equal(item.detalles.permiso, 'gestionar_roles');
  });

  test('acciones de administración con antes y después', async () => {
    await env.asAdmin('POST', '/admin/roles', { name: 'soporte', permisos: ['ver_reportes'] });
    await env.asAdmin('PUT', '/admin/users/2/role', { role: 'soporte' });
    await env.asAdmin('PUT', '/admin/users/2/role', { role: 'no-existe' });

    const rol = (await env.search('?accion=rol_crear')).items[0];
    assert.deepEqual(rol.detalles.permisos, ['ver_reportes']);
    const cambios = (await env.search('?accion=usuario_rol')).items;
    assert.equal(cambios.length, 2);
    assert.deepEqual([cambios[1].resultado, cambios[1].detalles.antes, cambios[1].detalles.despues], ['ok', 'cliente', 'soporte']);
    assert.equal(cambios[0].resultado, 'fallo');
    assert.equal(cambios[0].objetivoId, '2');
  });

  test('la contraseña temporal, las contraseñas y los tokens nunca quedan en la auditoría', async () => {
    const reset = await env.asAdmin('POST', '/admin/users/2/reset-password');
    await env.asAdmin('POST', '/admin/games', { title: 'Con imagen', price: 1, image: 'data:image/png;base64,iVBORw0KGgo=' });
    const all = JSON.stringify(env.ctx.store.exportAudit({}, 10_000));
    assert.equal(all.includes(reset.data.passwordTemporal), false);
    assert.equal(all.includes(STRONG_PASSWORD), false);
    assert.equal(all.includes('iVBORw0KGgo'), false);
    assert.equal(all.includes('scrypt$'), false);
  });

  test('compras, recargas y moderación de reseñas', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 100 });
    await env.asAna('POST', '/purchases', { gameId: 1 });
    await env.asAna('PUT', '/ratings/juego/1', { puntaje: 2 });
    await env.asAdmin('DELETE', '/ratings/juego/1/2');

    assert.equal((await env.search('?accion=saldo_recarga')).items[0].detalles.monto, 100);
    const compra = (await env.search('?accion=compra')).items[0];
    assert.equal(compra.detalles.precio, 25);
    assert.match(compra.detalles.comprobante, /^CMP-/);
    const borrado = (await env.search('?accion=resena_borrar')).items[0];
    assert.equal(borrado.actor, 'root');
    assert.deepEqual([borrado.detalles.autor, borrado.detalles.puntaje], ['ana', 2]);
  });
});

describe('consulta, exportación y verificación', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('exige el permiso ver_auditoria', async () => {
    assert.equal((await env.asAna('GET', '/admin/audit')).status, 403);
    assert.equal((await env.asAna('GET', '/admin/audit/export.csv')).status, 403);
    await env.asAdmin('PUT', '/admin/users/2/permisos', { permisos: ['ver_auditoria'] });
    const ana = await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/admin/audit', { token: ana.data.accessToken })).status, 200);
  });

  test('paginación y filtros', async () => {
    for (let index = 0; index < 4; index += 1) {
      await env.asAdmin('POST', '/admin/roles', { name: `rol${index}x`, permisos: [] });
    }
    const page = await env.search('?accion=rol_crear&porPagina=3&pagina=2');
    assert.deepEqual([page.total, page.items.length, page.pagina], [4, 1, 2]);
    assert.equal((await env.search('?usuario=ROOT&accion=rol_crear')).total, 4);
    assert.equal((await env.search('?usuario=ana&accion=rol_crear')).total, 0);
    assert.equal((await env.asAdmin('GET', '/admin/audit?resultado=raro')).status, 400);
    assert.equal((await env.asAdmin('GET', '/admin/audit?porPagina=1000')).status, 400);

    const today = new Date().toLocaleDateString('sv');
    assert.equal((await env.search(`?desde=${today}&hasta=${today}&accion=rol_crear`)).total, 4);
    assert.equal((await env.search('?hasta=2000-01-01')).total, 0);

    const acciones = (await env.asAdmin('GET', '/admin/audit/acciones')).data.acciones;
    assert.ok(acciones.includes('rol_crear') && acciones.includes('login'));
  });

  test('exporta CSV y deja constancia de la exportación', async () => {
    const res = await fetch(`${env.ctx.baseUrl}/api/admin/audit/export.csv?accion=login`, {
      headers: { Authorization: `Bearer ${(await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } })).data.accessToken}` }
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="auditoria-/);
    const text = await res.text();
    const lines = text.replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(lines[0], 'id,fecha,actorId,actor,accion,objetivoTipo,objetivoId,resultado,ip,userAgent,detalles');
    assert.ok(lines.slice(1).every((line) => line.includes(',login,')));
    assert.equal((await env.search('?accion=auditoria_exportar')).total, 1);
  });

  test('verificación íntegra', async () => {
    const res = await env.asAdmin('GET', '/admin/audit/verify');
    assert.equal(res.data.ok, true);
    assert.ok(res.data.total > 0);
  });
});

describe('protección de la tabla', () => {
  test('la base rechaza UPDATE y DELETE; si alguien quita los triggers, la verificación lo detecta', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-audit-'));
    const file = path.join(dir, 'audit.sqlite');
    const store = createStore(openDatabase(file), { auditSecret: SECRET });
    store.recordAudit({ action: 'prueba', details: { n: 1 } });
    store.recordAudit({ action: 'prueba', details: { n: 2 } });
    store.recordAudit({ action: 'prueba', details: { n: 3 } });
    assert.equal(store.verifyAudit().ok, true);

    const raw = new DatabaseSync(file);
    assert.throws(() => raw.exec("UPDATE audit_log SET result = 'fallo' WHERE id = 2"), /sólo escritura/);
    assert.throws(() => raw.exec('DELETE FROM audit_log WHERE id = 2'), /sólo escritura/);

    raw.exec('DROP TRIGGER audit_log_no_update');
    raw.exec(`UPDATE audit_log SET details = '{"n":99}' WHERE id = 2`);
    raw.close();
    assert.deepEqual(store.verifyAudit(), { ok: false, total: 3, rotoEn: 2 });
  });
});
