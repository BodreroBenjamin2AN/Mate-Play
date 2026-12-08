import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { combinedRating, fromCents, hasAtMostTwoDecimals, toCents } from '../money.js';
import { ensureAdmin } from '../seed.js';
import { STRONG_PASSWORD, api, register, startTestServer } from './helpers.js';

describe('cálculos de plata', () => {
  test('convierte pesos a centavos sin errores de punto flotante', () => {
    assert.equal(toCents(0.1 + 0.2), 30);
    assert.equal(toCents(25), 2500);
    assert.equal(toCents('19.99'), 1999);
    assert.equal(fromCents(1999), 19.99);
    assert.throws(() => toCents('abc'), RangeError);
  });

  test('detecta más de dos decimales', () => {
    assert.equal(hasAtMostTwoDecimals(10.5), true);
    assert.equal(hasAtMostTwoDecimals(10.55), true);
    assert.equal(hasAtMostTwoDecimals(10.555), false);
    assert.equal(hasAtMostTwoDecimals(Number.NaN), false);
  });

  test('combina reseñas de ejemplo con reseñas reales', () => {
    assert.deepEqual(combinedRating({ baseAverage: 4, baseCount: 3, sum: 2, count: 1 }), { average: 3.5, totalRatings: 4 });
    assert.deepEqual(combinedRating({}), { average: 0, totalRatings: 0 });
  });
});

async function setup() {
  const ctx = await startTestServer();
  await ensureAdmin(ctx.store, { email: 'root@example.com', username: 'root', password: STRONG_PASSWORD });
  const ana = await register(ctx.baseUrl, { email: 'ana@example.com', username: 'ana' });
  const beto = await register(ctx.baseUrl, { email: 'beto@example.com', username: 'beto' });
  const admin = await api(ctx.baseUrl, 'POST', '/api/auth/login', { body: { identifier: 'root', password: STRONG_PASSWORD } });
  const as = (session) => (method, path, body) => api(ctx.baseUrl, method, `/api${path}`, { body, token: session.data.accessToken });
  return { ctx, asAna: as(ana), asBeto: as(beto), asAdmin: as(admin) };
}

describe('tienda pública', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('el catálogo inicial sale de games.json conservando ids y precios', async () => {
    const res = await api(env.ctx.baseUrl, 'GET', '/api/games');
    assert.equal(res.status, 200);
    assert.equal(res.data.games.length, 15);
    const first = res.data.games[0];
    assert.equal(first.id, 1);
    assert.equal(first.title, 'Ready Or Not');
    assert.equal(first.price, 25);
    assert.equal(first.ratings.totalRatings, 150);
  });

  test('detalle de juego y mods sin sesión', async () => {
    const detail = await api(env.ctx.baseUrl, 'GET', '/api/games/1');
    assert.equal(detail.data.loTengo, false);
    assert.equal(detail.data.resenas.miPuntaje, 0);

    const mods = await api(env.ctx.baseUrl, 'GET', '/api/games/1/mods');
    assert.ok(mods.data.mods.length > 0);
    assert.equal(mods.data.mods[0].gameId, 1);

    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/games/999')).status, 404);
  });
});

describe('saldo y compras', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('recargar saldo valida el monto y registra el movimiento', async () => {
    assert.equal((await env.asAna('POST', '/me/wallet/deposit', { monto: 0 })).status, 400);
    assert.equal((await env.asAna('POST', '/me/wallet/deposit', { monto: -5 })).status, 400);
    assert.equal((await env.asAna('POST', '/me/wallet/deposit', { monto: 10.555 })).status, 400);
    assert.equal((await env.asAna('POST', '/me/wallet/deposit', { monto: '100' })).status, 400);
    assert.equal((await env.asAna('POST', '/me/wallet/deposit', { monto: 2_000_000 })).status, 400);

    const res = await env.asAna('POST', '/me/wallet/deposit', { monto: 100.5 });
    assert.equal(res.status, 200);
    assert.equal(res.data.saldo, 100.5);

    const wallet = await env.asAna('GET', '/me/wallet');
    assert.equal(wallet.data.saldo, 100.5);
    assert.equal(wallet.data.movimientos[0].tipo, 'recarga');
  });

  test('sin sesión no hay billetera ni compras', async () => {
    assert.equal((await api(env.ctx.baseUrl, 'POST', '/api/me/wallet/deposit', { body: { monto: 10 } })).status, 401);
    assert.equal((await api(env.ctx.baseUrl, 'POST', '/api/purchases', { body: { gameId: 1 } })).status, 401);
  });

  test('comprar descuenta el precio del servidor y emite comprobante', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 30 });
    const res = await env.asAna('POST', '/purchases', { gameId: 1, price: 0 });
    assert.equal(res.status, 201);
    assert.equal(res.data.saldo, 5);
    assert.equal(res.data.comprobante.price, 25);
    assert.equal(res.data.comprobante.gameTitle, 'Ready Or Not');
    assert.match(res.data.comprobante.receiptId, /^CMP-/);

    const library = await env.asAna('GET', '/me/library');
    assert.deepEqual(library.data.games.map((game) => game.id), [1]);

    const me = await env.asAna('GET', '/auth/me');
    assert.equal(me.data.user.saldo, 5);
  });

  test('saldo insuficiente no cobra ni agrega el juego', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 10 });
    const res = await env.asAna('POST', '/purchases', { gameId: 1 });
    assert.equal(res.status, 409);
    assert.equal((await env.asAna('GET', '/me/wallet')).data.saldo, 10);
    assert.equal((await env.asAna('GET', '/me/library')).data.games.length, 0);
  });

  test('no se compra dos veces; quitar de la biblioteca y volver a comprar lo restaura sin cobrar', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 100 });
    await env.asAna('POST', '/purchases', { gameId: 1 });
    assert.equal((await env.asAna('POST', '/purchases', { gameId: 1 })).status, 409);

    await env.asAna('DELETE', '/me/library/1');
    assert.equal((await env.asAna('GET', '/me/library')).data.games.length, 0);

    const restored = await env.asAna('POST', '/purchases', { gameId: 1 });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.restaurado, true);
    assert.equal(restored.data.saldo, 75);
  });

  test('compras concurrentes no dejan el saldo negativo', async () => {
    await env.asAna('POST', '/me/wallet/deposit', { monto: 30 });
    const results = await Promise.all([1, 2, 3, 4].map((gameId) => env.asAna('POST', '/purchases', { gameId })));
    const ok = results.filter((res) => res.status === 201).length;
    const wallet = await env.asAna('GET', '/me/wallet');
    assert.ok(wallet.data.saldo >= 0);
    assert.equal(wallet.data.movimientos.filter((m) => m.tipo === 'compra').length, ok);
  });
});

describe('reseñas y mods', () => {
  let env;
  beforeEach(async () => {
    env?.ctx.close();
    env = await setup();
    await env.asAna('POST', '/me/wallet/deposit', { monto: 100 });
    await env.asAna('POST', '/purchases', { gameId: 1 });
  });
  after(() => env.ctx.close());

  test('sólo quien tiene el juego puede valorarlo', async () => {
    assert.equal((await env.asBeto('PUT', '/ratings/juego/1', { puntaje: 5 })).status, 403);
    const res = await env.asAna('PUT', '/ratings/juego/1', { puntaje: 5 });
    assert.equal(res.status, 200);
    assert.equal(res.data.miPuntaje, 5);

    const detail = await env.asAna('GET', '/games/1');
    assert.equal(detail.data.resenas.miPuntaje, 5);
    assert.equal(detail.data.resenas.recientes[0].username, 'ana');
    assert.equal(detail.data.resenas.resumen.totalRatings, 151);
  });

  test('valida puntaje y contenido', async () => {
    assert.equal((await env.asAna('PUT', '/ratings/juego/1', { puntaje: 6 })).status, 400);
    assert.equal((await env.asAna('PUT', '/ratings/juego/1', { puntaje: 3.5 })).status, 400);
    assert.equal((await env.asAna('PUT', '/ratings/pelicula/1', { puntaje: 3 })).status, 404);
    assert.equal((await env.asAna('PUT', '/ratings/mod/no-existe', { puntaje: 3 })).status, 404);
  });

  test('valorar un mod exige tener su juego', async () => {
    const mods = (await api(env.ctx.baseUrl, 'GET', '/api/games/1/mods')).data.mods;
    assert.equal((await env.asAna('PUT', `/ratings/mod/${mods[0].id}`, { puntaje: 4 })).status, 200);
    assert.equal((await env.asBeto('PUT', `/ratings/mod/${mods[0].id}`, { puntaje: 4 })).status, 403);
  });

  test('borrar reseñas exige el permiso borrar_resenas', async () => {
    await env.asAna('PUT', '/ratings/juego/1', { puntaje: 1 });
    assert.equal((await env.asBeto('DELETE', '/ratings/juego/1/2')).status, 403);
    assert.equal((await env.asAdmin('DELETE', '/ratings/juego/1/2')).status, 200);
    assert.equal((await env.asAdmin('DELETE', '/ratings/juego/1/2')).status, 404);
  });

  test('descargar un mod queda registrado para quien tiene el juego', async () => {
    const mods = (await api(env.ctx.baseUrl, 'GET', '/api/games/1/mods')).data.mods;
    assert.equal((await env.asAna('POST', `/mods/${mods[0].id}/downloads`)).status, 201);
    assert.equal((await env.asBeto('POST', `/mods/${mods[0].id}/downloads`)).status, 403);
    assert.equal((await env.asAna('POST', '/mods/no-existe/downloads')).status, 404);
  });

  test('las reseñas llevan comentario opcional, se editan y se muestran en el detalle', async () => {
    const first = await env.asAna('PUT', '/ratings/juego/1', { puntaje: 4, comentario: '  Muy bueno, pero le falta contenido.  ' });
    assert.equal(first.data.miComentario, 'Muy bueno, pero le falta contenido.');
    let detail = (await env.asAna('GET', '/games/1')).data;
    assert.equal(detail.resenas.miComentario, 'Muy bueno, pero le falta contenido.');
    assert.equal(detail.resenas.recientes[0].comentario, 'Muy bueno, pero le falta contenido.');

    // Volver a reseñar sin texto reemplaza la reseña completa.
    await env.asAna('PUT', '/ratings/juego/1', { puntaje: 5 });
    detail = (await env.asAna('GET', '/games/1')).data;
    assert.deepEqual([detail.resenas.miPuntaje, detail.resenas.miComentario], [5, '']);

    assert.equal((await env.asAna('PUT', '/ratings/juego/1', { puntaje: 5, comentario: 'x'.repeat(1001) })).status, 400);
    assert.equal((await env.asAna('PUT', '/ratings/juego/1', { puntaje: 5, comentario: 42 })).status, 400);

    const audit = env.ctx.store.searchAudit({ action: 'resena_valorar' }, {}).items;
    assert.equal(audit.at(-1).detalles.largoComentario, 35);
    assert.equal(JSON.stringify(audit).includes('le falta contenido'), false);
  });

  test('cada juego del catálogo tiene al menos dos mods con datos completos', async () => {
    const { games } = (await api(env.ctx.baseUrl, 'GET', '/api/games')).data;
    for (const game of games) {
      const { mods } = (await api(env.ctx.baseUrl, 'GET', `/api/games/${game.id}/mods`)).data;
      assert.ok(mods.length >= 2, `${game.title} tiene ${mods.length} mods`);
      for (const mod of mods) {
        assert.ok(mod.title && mod.description && mod.author && mod.version && mod.updated && mod.image, mod.id);
      }
    }
  });

  test('página de un mod: datos, descargas, reseñas con comentario y estado de propiedad', async () => {
    const anon = await api(env.ctx.baseUrl, 'GET', '/api/mods/mod1');
    assert.equal(anon.status, 200);
    assert.equal(anon.data.juego.title, 'Ready Or Not');
    assert.equal(anon.data.loTengo, false);
    assert.equal(anon.data.mod.descargas, 0);

    await env.asAna('POST', '/mods/mod1/downloads');
    const download = await env.asAna('POST', '/mods/mod1/downloads');
    assert.equal(download.data.descargas, 2);
    await env.asAna('PUT', '/ratings/mod/mod1', { puntaje: 5, comentario: 'Imprescindible.' });

    const mine = (await env.asAna('GET', '/mods/mod1')).data;
    assert.equal(mine.loTengo, true);
    assert.equal(mine.mod.descargas, 2);
    assert.deepEqual([mine.resenas.miPuntaje, mine.resenas.miComentario], [5, 'Imprescindible.']);
    assert.equal(mine.resenas.recientes[0].comentario, 'Imprescindible.');
    assert.equal(mine.resenas.resumen.totalRatings, 1);

    const list = (await env.asAna('GET', '/games/1/mods')).data;
    assert.equal(list.loTengo, true);
    assert.equal(list.mods.find((mod) => mod.id === 'mod1').descargas, 2);
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/mods/no-existe')).status, 404);
    assert.equal((await api(env.ctx.baseUrl, 'GET', '/api/games/1')).data.cantidadMods, 2);
  });

  test('agregar mods a un juego de la biblioteca, como en el workshop de Steam', async () => {
    assert.equal((await env.asBeto('PUT', '/me/mods/mod1')).status, 403);
    assert.equal((await env.asAna('PUT', '/me/mods/no-existe')).status, 404);
    assert.equal((await api(env.ctx.baseUrl, 'PUT', '/api/me/mods/mod1')).status, 401);

    const first = await env.asAna('PUT', '/me/mods/mod2');
    assert.equal(first.status, 201);
    assert.deepEqual([first.data.descargas, first.data.suscriptores], [1, 1]);
    // Repetir no duplica la suscripción ni la descarga.
    const again = await env.asAna('PUT', '/me/mods/mod2');
    assert.deepEqual([again.status, again.data.descargas, again.data.suscriptores], [200, 1, 1]);
    await env.asAna('PUT', '/me/mods/mod1');

    const library = (await env.asAna('GET', '/me/library')).data.games;
    assert.deepEqual(library[0].modsAgregados.map((mod) => mod.id), ['mod2', 'mod1']);
    assert.equal(library[0].modsAgregados[0].title, 'Night Ops');

    assert.equal((await env.asAna('GET', '/mods/mod1')).data.mod.agregado, true);
    assert.equal((await env.asBeto('GET', '/mods/mod1')).data.mod.agregado, false);
    const list = (await env.asAna('GET', '/games/1/mods')).data.mods;
    assert.ok(list.every((mod) => mod.agregado && mod.suscriptores === 1));

    assert.equal((await env.asAna('DELETE', '/me/mods/mod1')).status, 200);
    assert.equal((await env.asAna('DELETE', '/me/mods/mod1')).status, 404);
    assert.deepEqual((await env.asAna('GET', '/me/library')).data.games[0].modsAgregados.map((mod) => mod.id), ['mod2']);

    const actions = env.ctx.store.searchAudit({}, {}).items.map((item) => item.accion);
    assert.ok(actions.includes('mod_agregar') && actions.includes('mod_quitar'));
  });

  test('un moderador puede borrar la reseña de un mod', async () => {
    await env.asAna('PUT', '/ratings/mod/mod2', { puntaje: 1, comentario: 'spam' });
    assert.equal((await env.asAdmin('DELETE', '/ratings/mod/mod2/2')).status, 200);
    assert.equal((await env.asAna('GET', '/mods/mod2')).data.resenas.recientes.length, 0);
  });
});

describe('administración de juegos y reportes', () => {
  let env;
  beforeEach(async () => { env?.ctx.close(); env = await setup(); });
  after(() => env.ctx.close());

  test('un cliente no administra juegos ni ve reportes', async () => {
    assert.equal((await env.asAna('POST', '/admin/games', { title: 'X', price: 1 })).status, 403);
    assert.equal((await env.asAna('GET', '/admin/dashboard')).status, 403);
  });

  test('alta, edición y baja lógica de un juego', async () => {
    const created = await env.asAdmin('POST', '/admin/games', { title: 'Mate Quest', price: 1500.5, image: 'https://example.com/a.png' });
    assert.equal(created.status, 201);
    assert.equal(created.data.game.price, 1500.5);
    assert.equal(created.data.game.description, 'Sin descripción');
    const id = created.data.game.id;

    const updated = await env.asAdmin('PUT', `/admin/games/${id}`, { price: 999 });
    assert.equal(updated.data.game.price, 999);
    assert.equal(updated.data.game.title, 'Mate Quest');

    await env.asAna('POST', '/me/wallet/deposit', { monto: 1000 });
    await env.asAna('POST', '/purchases', { gameId: id });

    assert.equal((await env.asAdmin('DELETE', `/admin/games/${id}`)).status, 200);
    const games = (await api(env.ctx.baseUrl, 'GET', '/api/games')).data.games;
    assert.equal(games.some((game) => game.id === id), false);
    // Quien lo compró lo conserva.
    assert.deepEqual((await env.asAna('GET', '/me/library')).data.games.map((game) => game.id), [id]);
    assert.equal((await env.asBeto('POST', '/purchases', { gameId: id })).status, 404);
  });

  test('rechaza imágenes peligrosas y datos inválidos', async () => {
    const bad = (body) => env.asAdmin('POST', '/admin/games', { title: 'X', price: 1, ...body });
    assert.equal((await bad({ image: 'javascript:alert(1)' })).status, 400);
    assert.equal((await bad({ image: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
    assert.equal((await bad({ image: '../../backend/.env' })).status, 400);
    assert.equal((await bad({ price: -1 })).status, 400);
    assert.equal((await bad({ title: '' })).status, 400);
    assert.equal((await bad({ image: 'data:image/png;base64,iVBORw0KGgo=' })).status, 201);
    assert.equal((await bad({ image: 'cyberpunk.jpg' })).status, 201);
  });

  test('acepta portadas subidas de hasta ~1 MB', async () => {
    const image = `data:image/png;base64,${'A'.repeat(1_000_000)}`;
    assert.equal((await env.asAdmin('POST', '/admin/games', { title: 'Grande', price: 1, image })).status, 201);
  });
});
