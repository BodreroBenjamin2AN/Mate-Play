import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { audited } from '../audit.js';
import { HttpError } from '../httpError.js';
import { createOptionalAuth, createRequireAuth, requirePermission } from '../middleware/auth.js';
import { hasAtMostTwoDecimals, toCents } from '../money.js';

const MAX_DEPOSIT = 1_000_000;
const CONTENT_TYPES = ['juego', 'mod'];

const idSchema = z.coerce.number().int().positive();
const depositSchema = z.object({
  monto: z.number()
    .positive('El monto debe ser mayor a cero')
    .max(MAX_DEPOSIT, `El monto máximo por recarga es ${MAX_DEPOSIT}`)
    .refine(hasAtMostTwoDecimals, 'El monto admite como máximo dos decimales')
});
const purchaseSchema = z.object({ gameId: idSchema });
const MAX_COMMENT = 1000;
const ratingSchema = z.object({
  puntaje: z.number().int().min(1).max(5),
  comentario: z.string().trim().max(MAX_COMMENT, `La reseña admite hasta ${MAX_COMMENT} caracteres`).optional()
});

function parse(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues.map((issue) => issue.message).join(' '));
  }
  return parsed.data;
}

export function createStoreRouter({ store, config, mods }) {
  const router = Router();
  const requireAuth = createRequireAuth({ store, config });
  const optionalAuth = createOptionalAuth({ store, config });
  const walletLimiter = rateLimit({
    windowMs: 15 * 60_000,
    max: config.rateLimit.walletPer15Min,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Demasiadas operaciones. Intenta nuevamente más tarde.' })
  });

  // Resuelve el contenido reseñable y quién puede reseñarlo: sólo quien tiene el juego (o el juego del mod).
  function resolveContent(type, rawId) {
    if (!CONTENT_TYPES.includes(type)) {
      throw new HttpError(404, 'Tipo de contenido inválido');
    }
    if (type === 'juego') {
      const gameId = parse(idSchema, rawId);
      if (!store.gameExists(gameId)) throw new HttpError(404, 'Juego no encontrado');
      return { contentId: String(gameId), gameId };
    }
    const mod = mods.findMod(rawId);
    if (!mod) throw new HttpError(404, 'Mod no encontrado');
    return { contentId: mod.id, gameId: mod.gameId };
  }

  router.get('/games', (_req, res) => {
    res.json({ games: store.listGames() });
  });

  router.get('/games/:id', optionalAuth, (req, res) => {
    const gameId = parse(idSchema, req.params.id);
    const game = store.getGame(gameId);
    res.json({
      game,
      resenas: store.gameRatingDetail(gameId, req.user?.id),
      loTengo: req.user ? store.ownsGame(req.user.id, gameId) : false,
      cantidadMods: mods.modsForGame(gameId).length
    });
  });

  router.get('/games/:id/mods', optionalAuth, (req, res) => {
    const gameId = parse(idSchema, req.params.id);
    const game = store.getGame(gameId);
    const downloads = store.modDownloadCountsForGame(gameId);
    const subscribers = store.modSubscriberCountsForGame(gameId);
    const added = new Set(req.user ? store.addedModsByGame(req.user.id).get(gameId) ?? [] : []);
    res.json({
      juego: { id: game.id, title: game.title, image: game.image },
      loTengo: req.user ? store.ownsGame(req.user.id, gameId) : false,
      mods: mods.modsForGame(gameId).map((mod) => ({
        ...mod,
        ratings: store.ratingSummary('mod', mod.id),
        descargas: downloads.get(mod.id) ?? 0,
        suscriptores: subscribers.get(mod.id) ?? 0,
        agregado: added.has(mod.id),
        miPuntaje: req.user ? store.myRating('mod', mod.id, req.user.id) : 0
      }))
    });
  });

  // Página de un mod: datos, descargas y reseñas. Se puede ver sin cuenta; reseñar y descargar exige tener el juego.
  router.get('/mods/:modId', optionalAuth, (req, res) => {
    const mod = mods.findMod(req.params.modId);
    if (!mod) throw new HttpError(404, 'Mod no encontrado');
    const game = store.getGame(mod.gameId);
    res.json({
      mod: {
        ...mod,
        descargas: store.modDownloadCount(mod.id),
        suscriptores: store.modSubscriberCount(mod.id),
        agregado: req.user ? store.hasMod(req.user.id, mod.id) : false
      },
      juego: { id: game.id, title: game.title, image: game.image },
      resenas: store.modRatingDetail(mod.id, req.user?.id),
      loTengo: req.user ? store.ownsGame(req.user.id, mod.gameId) : false
    });
  });

  // Cada juego trae sus mods agregados. Un mod que ya no está en el catálogo se omite.
  router.get('/me/library', requireAuth, (req, res) => {
    const added = store.addedModsByGame(req.user.id);
    res.json({
      games: store.getLibrary(req.user.id).map((game) => ({
        ...game,
        modsAgregados: (added.get(game.id) ?? [])
          .map((modId) => mods.findMod(modId))
          .filter(Boolean)
          .map(({ id, title, image, version, size }) => ({ id, title, image, version, size }))
      }))
    });
  });

  router.put('/me/mods/:modId', requireAuth, audited('mod_agregar', (req, res) => {
    const mod = mods.findMod(req.params.modId);
    if (!mod) throw new HttpError(404, 'Mod no encontrado');
    req.audit.target = { type: 'mod', id: mod.id };
    if (!store.ownsGame(req.user.id, mod.gameId)) {
      throw new HttpError(403, 'Necesitas el juego en tu biblioteca para agregarle mods');
    }
    const nuevo = store.addMod(req.user.id, mod.id, mod.gameId);
    res.status(nuevo ? 201 : 200).json({
      agregado: true,
      descargas: store.modDownloadCount(mod.id),
      suscriptores: store.modSubscriberCount(mod.id)
    });
  }));

  router.delete('/me/mods/:modId', requireAuth, audited('mod_quitar', (req, res) => {
    const mod = mods.findMod(req.params.modId);
    if (!mod) throw new HttpError(404, 'Mod no encontrado');
    req.audit.target = { type: 'mod', id: mod.id };
    if (!store.removeMod(req.user.id, mod.id)) {
      throw new HttpError(404, 'Ese mod no está agregado a tu juego');
    }
    res.json({ agregado: false, suscriptores: store.modSubscriberCount(mod.id) });
  }));

  router.delete('/me/library/:gameId', requireAuth, audited('biblioteca_quitar', (req, res) => {
    const gameId = parse(idSchema, req.params.gameId);
    req.audit.target = { type: 'juego', id: gameId };
    store.hideFromLibrary(req.user.id, gameId);
    res.json({ ok: true });
  }));

  router.get('/me/wallet', requireAuth, (req, res) => {
    res.json(store.getWallet(req.user.id));
  });

  // Recarga simulada: todavía no hay pasarela de pago real.
  router.post('/me/wallet/deposit', walletLimiter, requireAuth, audited('saldo_recarga', (req, res) => {
    const { monto } = parse(depositSchema, req.body);
    req.audit.details = { monto };
    const saldo = store.deposit(req.user.id, toCents(monto));
    req.audit.details.saldoPosterior = saldo;
    res.json({ saldo });
  }));

  router.post('/purchases', walletLimiter, requireAuth, audited('compra', (req, res) => {
    const { gameId } = parse(purchaseSchema, req.body);
    req.audit.target = { type: 'juego', id: gameId };
    const result = store.purchase(req.user.id, gameId);
    req.audit.details = result.restaurado
      ? { restaurado: true }
      : { precio: result.comprobante.price, comprobante: result.comprobante.receiptId, saldoPosterior: result.saldo };
    res.status(result.restaurado ? 200 : 201).json(result);
  }));

  router.put('/ratings/:type/:contentId', requireAuth, audited('resena_valorar', (req, res) => {
    const { contentId, gameId } = resolveContent(req.params.type, req.params.contentId);
    req.audit.target = { type: req.params.type, id: contentId };
    const { puntaje, comentario } = parse(ratingSchema, req.body);
    // Del texto sólo se audita el largo: es contenido del usuario, no hace falta copiarlo.
    req.audit.details = { puntaje, largoComentario: comentario?.length ?? 0 };
    if (!store.ownsGame(req.user.id, gameId)) {
      throw new HttpError(403, 'Sólo puedes valorar contenido de juegos que tienes');
    }
    store.rate(req.params.type, contentId, req.user.id, puntaje, comentario);
    res.json({ ratings: store.ratingSummary(req.params.type, contentId), miPuntaje: puntaje, miComentario: comentario ?? '' });
  }));

  router.delete('/ratings/:type/:contentId/:userId', requireAuth, requirePermission('borrar_resenas'),
    audited('resena_borrar', (req, res) => {
      const { contentId } = resolveContent(req.params.type, req.params.contentId);
      const authorId = parse(idSchema, req.params.userId);
      req.audit.target = { type: req.params.type, id: contentId };
      req.audit.details = {
        autorId: authorId,
        autor: store.findUserById(authorId)?.username ?? null,
        puntaje: store.myRating(req.params.type, contentId, authorId) || null
      };
      store.deleteRating(req.params.type, contentId, authorId);
      res.json({ ok: true });
    }));

  router.post('/mods/:modId/downloads', requireAuth, (req, res) => {
    const mod = mods.findMod(req.params.modId);
    if (!mod) throw new HttpError(404, 'Mod no encontrado');
    if (!store.ownsGame(req.user.id, mod.gameId)) {
      throw new HttpError(403, 'Necesitas el juego para descargar sus mods');
    }
    store.recordModDownload(mod.id, mod.gameId, req.user.id);
    res.status(201).json({ ok: true, descargas: store.modDownloadCount(mod.id) });
  });

  return router;
}
