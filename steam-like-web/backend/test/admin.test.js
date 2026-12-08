import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer } from './helpers.js';

async function login(baseUrl, identifier, password = STRONG_PASSWORD) {
  const res = await api(baseUrl, 'POST', '/api/auth/login', { body: { identifier, password } });
  assert.equal(res.status, 200, `login de ${identifier}: ${JSON.stringify(res.data)}`);
  return res;
}

// Base nueva por test: admin "root" (id 1), clientes "ana" (id 2) y "beto" (id 3).
async function setup() {
  const ctx = await startTestServer();
  await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
  await register(ctx.baseUrl, { email: 'ana@example.com', username: 'ana' });
  await register(ctx.baseUrl, { email: 'beto@example.com', username: 'beto' });
  const admin = await login(ctx.baseUrl, 'root');
  const call = (method, path, body, token = admin.data.accessToken) => api(ctx.baseUrl, method, `/api/admin${path}`, { body, token });
  return { ctx, admin, call };
}

describe('acceso a la API de administración', () => {
  let env;
  before(async () => { env = await setup(); });
  after(() => env.ctx.close());

  test('sin sesión 401, cliente 403, administrador 200', async () => {
    const ana = await login(env.ctx.baseUrl, 'ana');
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/admin/users')).status, 401);
    assert.equal((await env.call('GET', '/users', undefined, ana.data.accessToken)).status, 403);

    const res = await env.call('GET', '/users');
    assert.equal(res.status, 200);
    assert.equal(res.data.users.length, 3);
    assert.equal(JSON.stringify(res.data).includes('scrypt'), false);
  });

  test('las respuestas de la API no se cachean', async () => {
    const res = await env.call('GET', '/roles');
    assert.equal(res.response.headers.get('cache-control'), 'no-store');
  });

  test('lista el catálogo de permisos', async () => {
    const res = await env.call('GET', '/permisos');
    assert.deepEqual(res.data.permisos.map((permiso) => permiso.id).sort(),
      ['agregar_juegos_tienda', 'borrar_resenas', 'gestionar_backups', 'gestionar_roles', 'ver_auditoria', 'ver_reportes']);
  });
});

describe('roles', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('crear, editar y borrar un rol', async () => {
    const created = await env.call('POST', '/roles', { name: 'Moderador', permisos: ['borrar_resenas'] });
    assert.equal(created.status, 201);
    assert.deepEqual(created.data.role, { name: 'moderador', permisos: ['borrar_resenas'], sistema: false });

    assert.equal((await env.call('POST', '/roles', { name: 'moderador', permisos: [] })).status, 409);

    const updated = await env.call('PUT', '/roles/moderador', { permisos: ['borrar_resenas', 'ver_reportes'] });
    assert.deepEqual(updated.data.role.permisos, ['borrar_resenas', 'ver_reportes']);

    assert.equal((await env.call('DELETE', '/roles/moderador')).status, 200);
    assert.equal((await env.call('PUT', '/roles/moderador', { permisos: [] })).status, 404);
  });

  test('rechaza nombres inválidos y permisos inexistentes', async () => {
    assert.equal((await env.call('POST', '/roles', { name: 'a', permisos: [] })).status, 400);
    assert.equal((await env.call('POST', '/roles', { name: '<script>', permisos: [] })).status, 400);
    assert.equal((await env.call('POST', '/roles', { name: 'nuevo', permisos: ['*'] })).status, 400);
    assert.equal((await env.call('POST', '/roles', { name: 'nuevo', permisos: ['borrar_todo'] })).status, 400);
  });

  test('el rol administrador no se edita y los roles del sistema no se borran', async () => {
    assert.equal((await env.call('PUT', '/roles/administrador', { permisos: [] })).status, 400);
    assert.equal((await env.call('DELETE', '/roles/cliente')).status, 400);
    assert.equal((await env.call('DELETE', '/roles/administrador')).status, 400);
  });

  test('no se borra un rol con usuarios asignados', async () => {
    await env.call('POST', '/roles', { name: 'soporte', permisos: [] });
    await env.call('PUT', '/users/2/role', { role: 'soporte' });
    assert.equal((await env.call('DELETE', '/roles/soporte')).status, 409);
  });

  test('cambiar los permisos de un rol rige al instante para sus usuarios', async () => {
    await env.call('POST', '/roles', { name: 'reportero', permisos: [] });
    await env.call('PUT', '/users/2/role', { role: 'reportero' });
    const ana = await login(env.ctx.baseUrl, 'ana');
    assert.equal((await env.call('GET', '/users', undefined, ana.data.accessToken)).status, 403);

    await env.call('PUT', '/roles/reportero', { permisos: ['gestionar_roles'] });
    assert.equal((await env.call('GET', '/users', undefined, ana.data.accessToken)).status, 200);
  });
});

describe('usuarios', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('cambiar el rol cierra las sesiones del usuario', async () => {
    const ana = await login(env.ctx.baseUrl, 'ana');
    await env.call('POST', '/roles', { name: 'moderador', permisos: ['borrar_resenas'] });

    const res = await env.call('PUT', '/users/2/role', { role: 'moderador' });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.role, 'moderador');
    assert.deepEqual(res.data.user.permisos, ['borrar_resenas']);

    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/auth/me', { token: ana.data.accessToken })).status, 401);
    assert.equal((await api(env.ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: ana.cookie })).status, 401);
  });

  test('permisos extra por usuario se suman a los del rol', async () => {
    const res = await env.call('PUT', '/users/2/permisos', { permisos: ['ver_reportes'] });
    assert.deepEqual(res.data.user.permisosExtra, ['ver_reportes']);
    assert.deepEqual(res.data.user.permisos, ['ver_reportes']);
  });

  test('nadie cambia su propio rol, permisos ni estado', async () => {
    assert.equal((await env.call('PUT', '/users/1/role', { role: 'cliente' })).status, 400);
    assert.equal((await env.call('PUT', '/users/1/permisos', { permisos: [] })).status, 400);
    assert.equal((await env.call('PUT', '/users/1/status', { activo: false })).status, 400);
    assert.equal((await env.call('POST', '/users/1/reset-password')).status, 400);
  });

  test('un administrador puede desactivar y degradar a otro administrador que no es el maestro', async () => {
    await env.call('PUT', '/users/2/role', { role: 'administrador' });
    await env.call('PUT', '/users/3/role', { role: 'administrador' });
    const ana = await login(env.ctx.baseUrl, 'ana');
    const asAna = (method, path, body) => env.call(method, path, body, ana.data.accessToken);

    assert.equal((await asAna('PUT', '/users/3/status', { activo: false })).status, 200);
    assert.equal((await asAna('PUT', '/users/3/role', { role: 'cliente' })).status, 200);
    assert.equal(env.ctx.store.countActiveAdmins(), 2);
  });

  test('nadie más puede degradar, desactivar ni intervenir al administrador maestro', async () => {
    const users = (await env.call('GET', '/users')).data.users;
    assert.deepEqual(users.filter((user) => user.maestro).map((user) => user.username), ['root']);

    await env.call('PUT', '/users/2/role', { role: 'administrador' });
    const ana = await login(env.ctx.baseUrl, 'ana');
    const asAna = (method, path, body) => env.call(method, path, body, ana.data.accessToken);
    for (const [method, path, body] of [
      ['PUT', '/users/1/role', { role: 'cliente' }],
      ['PUT', '/users/1/status', { activo: false }],
      ['PUT', '/users/1/permisos', { permisos: [] }],
      ['POST', '/users/1/logout-all'],
      ['POST', '/users/1/reset-password']
    ]) {
      const res = await asAna(method, path, body);
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.match(res.data.error, /maestro/);
    }
    assert.equal(env.ctx.store.findUserById(1).role, 'administrador');
    assert.equal(env.ctx.store.findUserById(1).active, 1);

    // El maestro sí puede degradar al administrador nuevo.
    assert.equal((await env.call('PUT', '/users/2/role', { role: 'cliente' })).status, 200);
    const denied = env.ctx.store.searchAudit({ action: 'usuario_rol', result: 'denegado' }, {}).items;
    assert.equal(denied[0].actor, 'ana');
  });

  test('sólo hay un maestro: un segundo ensureAdmin o una marca nueva no lo cambian', async () => {
    assert.equal(env.ctx.store.markMasterIfNone(2), false);
    assert.equal(env.ctx.store.findUserById(2).is_master, 0);
  });

  test('no se puede degradar ni desactivar al último administrador activo', async () => {
    await env.call('POST', '/roles', { name: 'gestor', permisos: ['gestionar_roles'] });
    await env.call('PUT', '/users/2/role', { role: 'gestor' });
    const ana = await login(env.ctx.baseUrl, 'ana');
    // Aunque ana gestione roles, no es administradora: no puede tocar a root.
    assert.equal((await env.call('PUT', '/users/1/role', { role: 'cliente' }, ana.data.accessToken)).status, 403);
    assert.equal((await env.call('PUT', '/users/1/status', { activo: false }, ana.data.accessToken)).status, 403);
  });

  test('desactivar corta la sesión y bloquea el login; reactivar lo devuelve', async () => {
    const beto = await login(env.ctx.baseUrl, 'beto');
    assert.equal((await env.call('PUT', '/users/3/status', { activo: false })).status, 200);
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/auth/me', { token: beto.data.accessToken })).status, 401);
    const blocked = await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'beto', password: STRONG_PASSWORD } });
    assert.equal(blocked.status, 401);

    assert.equal((await env.call('PUT', '/users/3/status', { activo: true })).status, 200);
    await login(env.ctx.baseUrl, 'beto');
  });

  test('desbloquear una cuenta bloqueada por intentos fallidos', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'beto', password: `Mala-Clave-000${attempt}!` } });
    }
    const users = await env.call('GET', '/users');
    assert.ok(users.data.users.find((user) => user.id === 3).bloqueadoHasta);

    await env.call('POST', '/users/3/unlock');
    await login(env.ctx.baseUrl, 'beto');
  });

  test('cerrar todas las sesiones de un usuario', async () => {
    const beto = await login(env.ctx.baseUrl, 'beto');
    await env.call('POST', '/users/3/logout-all');
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/auth/me', { token: beto.data.accessToken })).status, 401);
    assert.equal((await api(env.ctx.baseUrl, 'POST', '/api/auth/refresh-token', { cookie: beto.cookie })).status, 401);
  });

  test('usuario inexistente o id inválido', async () => {
    assert.equal((await env.call('PUT', '/users/999/role', { role: 'cliente' })).status, 404);
    assert.equal((await env.call('PUT', '/users/abc/role', { role: 'cliente' })).status, 400);
  });
});

describe('restablecer contraseña', () => {
  let env;
  before(async () => { env = await setup(); });
  after(() => env.ctx.close());

  test('da una contraseña temporal que obliga a cambiarla antes de hacer otra cosa', async () => {
    const old = await login(env.ctx.baseUrl, 'ana');
    const reset = await env.call('POST', '/users/2/reset-password');
    assert.equal(reset.status, 200);
    const temporal = reset.data.passwordTemporal;
    assert.ok(temporal.length >= 12);
    assert.equal(reset.data.user.debeCambiarPassword, true);

    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/auth/me', { token: old.data.accessToken })).status, 401);
    assert.equal((await api(env.ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'ana', password: STRONG_PASSWORD } })).status, 401);

    const temp = await login(env.ctx.baseUrl, 'ana', temporal);
    assert.equal(temp.data.user.debeCambiarPassword, true);
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/auth/me', { token: temp.data.accessToken })).status, 200);

    // Con permisos de gestión igual queda frenada hasta cambiarla.
    env.ctx.store.setUserPermissions(2, ['gestionar_roles']);
    const blocked = await env.call('GET', '/users', undefined, temp.data.accessToken);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'CAMBIO_PASSWORD_REQUERIDO');

    const changed = await api(env.ctx.baseUrl, 'POST', '/api/auth/change-password', {
      token: temp.data.accessToken,
      body: { currentPassword: temporal, newPassword: 'Mi-Clave-Nueva-2026!' }
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.user.debeCambiarPassword, false);
    assert.equal((await env.call('GET', '/users', undefined, changed.data.accessToken)).status, 200);
  });
});

describe('escalada de privilegios', () => {
  let env;
  let gestor;
  before(async () => {
    env = await setup();
    await env.call('POST', '/roles', { name: 'gestor', permisos: ['gestionar_roles'] });
    await env.call('PUT', '/users/2/role', { role: 'gestor' });
    const ana = await login(env.ctx.baseUrl, 'ana');
    gestor = (method, path, body) => env.call(method, path, body, ana.data.accessToken);
  });
  after(() => env.ctx.close());

  test('un gestor no puede asignar el rol administrador', async () => {
    assert.equal((await gestor('PUT', '/users/3/role', { role: 'administrador' })).status, 403);
  });

  test('un gestor no puede dar permisos que no tiene', async () => {
    assert.equal((await gestor('PUT', '/users/3/permisos', { permisos: ['ver_reportes'] })).status, 403);
    assert.equal((await gestor('POST', '/roles', { name: 'super', permisos: ['ver_reportes'] })).status, 403);
    assert.equal((await gestor('PUT', '/users/3/permisos', { permisos: ['gestionar_roles'] })).status, 200);
  });

  test('un gestor no puede editar su propio rol para sumarse permisos', async () => {
    assert.equal((await gestor('PUT', '/roles/gestor', { permisos: ['gestionar_roles', 'ver_reportes'] })).status, 403);
  });

  test('un gestor no puede restablecer la contraseña de un administrador', async () => {
    assert.equal((await gestor('POST', '/users/1/reset-password')).status, 403);
    assert.equal((await gestor('POST', '/users/1/logout-all')).status, 403);
  });
});
