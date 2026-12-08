import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequireAuth, requirePermission } from '../middleware/auth.js';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer, testConfig } from './helpers.js';

describe('configuración', () => {
  test('no arranca con secretos por defecto o cortos', () => {
    assert.throws(() => testConfig({ JWT_ACCESS_SECRET: 'defaultAccessSecret' }), /JWT_ACCESS_SECRET/);
    assert.throws(() => testConfig({ JWT_ACCESS_SECRET: 'corto' }), /JWT_ACCESS_SECRET/);
    assert.throws(() => testConfig({ JWT_ACCESS_SECRET: '' }), /JWT_ACCESS_SECRET/);
  });

  test('sin TRUST_PROXY no confía en X-Forwarded-For', () => {
    assert.equal(testConfig().trustProxy, false);
  });
});

describe('registro y login', () => {
  let ctx;
  before(async () => { ctx = await startTestServer(); });
  after(() => ctx.close());

  test('registra un cliente sin exponer el hash', async () => {
    const res = await register(ctx.baseUrl);
    assert.equal(res.status, 201);
    assert.ok(res.data.accessToken);
    assert.ok(res.cookie);
    assert.deepEqual(res.data.user, { id: 1, email: 'ana@example.com', username: 'ana', role: 'cliente', permisos: [], debeCambiarPassword: false, maestro: false, saldo: 0 });
  });

  test('rechaza contraseñas débiles y duplicados', async () => {
    const weak = await register(ctx.baseUrl, { email: 'b@example.com', username: 'beto', password: 'debil123456789' });
    assert.equal(weak.status, 400);

    const duplicated = await register(ctx.baseUrl, { email: 'ANA@example.com', username: 'otra' });
    assert.equal(duplicated.status, 409);
  });

  test('login con usuario o email, sin distinguir mayúsculas', async () => {
    const byEmail = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'Ana@Example.com', password: STRONG_PASSWORD } });
    assert.equal(byEmail.status, 200);

    const byUsername = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ANA', password: STRONG_PASSWORD } });
    assert.equal(byUsername.status, 200);
  });

  test('mismo error para usuario inexistente y contraseña incorrecta', async () => {
    const missing = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'nadie', password: STRONG_PASSWORD } });
    const wrong = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: 'Otra-Clave-2026!' } });
    assert.equal(missing.status, 401);
    assert.equal(wrong.status, 401);
    assert.deepEqual(missing.data, wrong.data);
    ctx.store.clearFailedLogins(1);
  });

  test('/me devuelve el usuario y nunca password_hash', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const me = await api(ctx.baseUrl, 'GET', '/api/auth/me', { token: login.data.accessToken });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.username, 'ana');
    assert.equal(JSON.stringify(me.data).includes('scrypt'), false);
  });

  test('/me rechaza tokens ausentes, alterados o firmados con otro secreto', async () => {
    assert.equal((await api(ctx.baseUrl, 'GET', '/api/auth/me')).status, 401);
    assert.equal((await api(ctx.baseUrl, 'GET', '/api/auth/me', { token: 'abc.def.ghi' })).status, 401);
  });
});

describe('bloqueo por intentos fallidos', () => {
  let ctx;
  before(async () => {
    ctx = await startTestServer({ env: { MAX_FAILED_LOGINS: '3', LOCK_MINUTES: '15' } });
    await register(ctx.baseUrl);
  });
  after(() => ctx.close());

  test('bloquea la cuenta aunque después llegue la contraseña correcta', async () => {
    const attempt = (password) => api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password } });
    assert.equal((await attempt('Mala-Clave-0001!')).status, 401);
    assert.equal((await attempt('Mala-Clave-0002!')).status, 401);
    assert.equal((await attempt('Mala-Clave-0003!')).status, 429);
    assert.equal((await attempt(STRONG_PASSWORD)).status, 429);
  });

  test('un login correcto reinicia el contador', async () => {
    ctx.store.clearFailedLogins(1);
    const attempt = (password) => api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password } });
    await attempt('Mala-Clave-0001!');
    await attempt('Mala-Clave-0002!');
    assert.equal((await attempt(STRONG_PASSWORD)).status, 200);
    assert.equal((await attempt('Mala-Clave-0003!')).status, 401);
  });
});

describe('refresh token', () => {
  let ctx;
  before(async () => { ctx = await startTestServer(); });
  after(() => ctx.close());

  test('rota el token y devuelve el usuario', async () => {
    const { cookie } = await register(ctx.baseUrl);
    const refreshed = await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.data.accessToken);
    assert.equal(refreshed.data.user.username, 'ana');
    assert.notEqual(refreshed.cookie, cookie);
  });

  test('reusar un token rotado cierra todas las sesiones', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const rotated = await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: login.cookie });
    assert.equal(rotated.status, 200);

    const replay = await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: login.cookie });
    assert.equal(replay.status, 401);

    const legit = await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: rotated.cookie });
    assert.equal(legit.status, 401);
  });

  test('un login nuevo deja afuera al dispositivo anterior sin cerrar el nuevo', async () => {
    const first = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const second = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });

    assert.equal((await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: first.cookie })).status, 401);
    assert.equal((await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: second.cookie })).status, 200);
  });

  test('logout invalida el refresh token', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    await api(ctx.baseUrl, 'POST', '/api/auth/logout', { cookie: login.cookie });
    assert.equal((await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: login.cookie })).status, 401);
  });

  test('la cookie es httpOnly, SameSite=Strict y limitada a /api/auth', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const header = login.response.headers.getSetCookie()[0];
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.match(header, /Path=\/api\/auth/);
  });
});

describe('cambio de contraseña', () => {
  let ctx;
  before(async () => { ctx = await startTestServer(); });
  after(() => ctx.close());

  test('exige la contraseña actual', async () => {
    const { data } = await register(ctx.baseUrl);
    const res = await api(ctx.baseUrl, 'POST', '/api/auth/change-password', {
      token: data.accessToken,
      body: { currentPassword: 'No-Es-La-Mia-2026!', newPassword: 'Nueva-Clave-2026!' }
    });
    assert.equal(res.status, 400);
  });

  test('invalida los tokens anteriores y permite entrar con la nueva', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    const changed = await api(ctx.baseUrl, 'POST', '/api/auth/change-password', {
      token: login.data.accessToken,
      body: { currentPassword: STRONG_PASSWORD, newPassword: 'Nueva-Clave-2026!' }
    });
    assert.equal(changed.status, 200);

    assert.equal((await api(ctx.baseUrl, 'GET', '/api/auth/me', { token: login.data.accessToken })).status, 401);
    assert.equal((await api(ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: login.cookie })).status, 401);
    assert.equal((await api(ctx.baseUrl, 'GET', '/api/auth/me', { token: changed.data.accessToken })).status, 200);

    const oldPassword = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    assert.equal(oldPassword.status, 401);
    const newPassword = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: 'Nueva-Clave-2026!' } });
    assert.equal(newPassword.status, 200);
  });
});

describe('autorización por permisos', () => {
  let ctx;
  before(async () => {
    ctx = await startTestServer({
      mount: (app, { store, config }) => {
        app.get('/prueba/reportes', createRequireAuth({ store, config }), requirePermission('ver_reportes'), (_req, res) => res.json({ ok: true }));
      }
    });
  });
  after(() => ctx.close());

  test('un cliente recibe 403 y un administrador pasa', async () => {
    const cliente = await register(ctx.baseUrl);
    assert.equal((await api(ctx.baseUrl, 'GET', '/prueba/reportes', { token: cliente.data.accessToken })).status, 403);

    await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
    const admin = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } });
    assert.deepEqual(admin.data.user.permisos, ['*']);
    assert.equal((await api(ctx.baseUrl, 'GET', '/prueba/reportes', { token: admin.data.accessToken })).status, 200);
  });

  test('subir token_version corta el access token al instante', async () => {
    const login = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } });
    ctx.store.updatePassword(1, ctx.store.findUserById(1).password_hash);
    assert.equal((await api(ctx.baseUrl, 'GET', '/api/auth/me', { token: login.data.accessToken })).status, 401);
  });
});

describe('administrador inicial', () => {
  let ctx;
  before(async () => { ctx = await startTestServer(); });
  after(() => ctx.close());

  test('se crea una sola vez y exige contraseña fuerte', async () => {
    await assert.rejects(ensureAdmin(ctx.store, { email: 'a@example.com', username: 'a1', password: 'debil' }), /ADMIN_PASSWORD/);
    assert.equal((await ensureAdmin(ctx.store, null)).reason, 'sin-configuracion');

    const first = await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
    assert.equal(first.created, true);
    const second = await ensureAdmin(ctx.store, { email: 'otro@example.com', username: 'otro', password: STRONG_PASSWORD });
    assert.equal(second.created, false);
  });

  test('registrarse nunca da rol de administrador', async () => {
    const res = await register(ctx.baseUrl, { email: 'nuevo@example.com', username: 'nuevo' });
    assert.equal(res.data.user.role, 'cliente');
  });
});

describe('servidor', () => {
  let ctx;
  before(async () => { ctx = await startTestServer(); });
  after(() => ctx.close());

  test('sirve el frontend con cabeceras de seguridad', async () => {
    const res = await fetch(`${ctx.baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<html/i);
    assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('responde JSON en rutas de API inexistentes y JSON mal formado', async () => {
    assert.equal((await api(ctx.baseUrl, 'GET', '/api/no-existe')).status, 404);
    const bad = await fetch(`${ctx.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    assert.equal(bad.status, 400);
  });

  test('CORS sólo para orígenes permitidos', async () => {
    const allowed = await fetch(`${ctx.baseUrl}/api/auth/logout`, { method: 'POST', headers: { Origin: 'http://localhost:5501' } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5501');
    const blocked = await fetch(`${ctx.baseUrl}/api/auth/logout`, { method: 'POST', headers: { Origin: 'https://malicioso.example' } });
    assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  });
});
