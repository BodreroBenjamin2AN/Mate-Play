import { Router } from 'express';
import { z } from 'zod';
import { audited } from '../audit.js';
import { HttpError } from '../httpError.js';
import { createRequireAuth, requirePermission } from '../middleware/auth.js';
import { DASHBOARD_PERIODS } from '../dashboard.js';
import { hasAtMostTwoDecimals, toCents } from '../money.js';
import { grants } from '../security/permissions.js';

// Una portada puede ser: un archivo de assets/, una URL http(s) o una imagen subida como data URL.
// SVG queda afuera: puede llevar scripts.
const MAX_IMAGE_CHARS = 1_500_000;
const ASSET_NAME = /^(assets\/)?[A-Za-z0-9 _.-]+\.(png|jpe?g|gif|webp)$/i;
const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/;

function isValidImage(value) {
  if (value === '') return true;
  if (DATA_IMAGE.test(value)) return true;
  if (ASSET_NAME.test(value) && !value.includes('..')) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && value.length <= 2048;
  } catch {
    return false;
  }
}

const priceSchema = z.number()
  .min(0, 'El precio no puede ser negativo')
  .max(10_000_000, 'Precio demasiado alto')
  .refine(hasAtMostTwoDecimals, 'El precio admite como máximo dos decimales');

const gameFields = {
  title: z.string().trim().min(1, 'El título es obligatorio').max(120),
  description: z.string().trim().max(4000),
  image: z.string().trim().max(MAX_IMAGE_CHARS, 'La imagen es demasiado grande (máximo ~1 MB)')
    .refine(isValidImage, 'Imagen inválida: usa una URL http(s), un archivo de assets o una imagen PNG, JPG, GIF o WEBP'),
  price: priceSchema,
  discount: z.string().trim().max(20),
  oldPrice: z.string().trim().max(40)
};

const createGameSchema = z.object({
  ...gameFields,
  description: gameFields.description.default(''),
  image: gameFields.image.default(''),
  discount: gameFields.discount.default(''),
  oldPrice: gameFields.oldPrice.default('')
});
const updateGameSchema = z.object(gameFields).partial();
const idSchema = z.coerce.number().int().positive();
const dashboardQuerySchema = z.object({
  dias: z.coerce.number().int()
    .refine((value) => DASHBOARD_PERIODS.includes(value), `El período debe ser ${DASHBOARD_PERIODS.join(', ')} días`)
    .default(7)
});

function parse(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues.map((issue) => issue.message).join(' '));
  }
  return parsed.data;
}

// Lo que se audita de un juego: nunca el contenido de una imagen subida, sólo si cambió.
function describeGameChange(data) {
  const { image, ...rest } = data;
  if (image === undefined) return rest;
  return { ...rest, image: image.startsWith('data:') ? '(imagen subida)' : image };
}

function toStoreFields({ price, ...rest }) {
  return { ...rest, ...(price === undefined ? {} : { priceCents: toCents(price) }) };
}

export function createStoreAdminRouter({ store, config, mods }) {
  const router = Router();
  const requireAuth = createRequireAuth({ store, config });

  router.use(['/games', '/dashboard'], requireAuth);

  router.post('/games', requirePermission('agregar_juegos_tienda'), audited('juego_crear', (req, res) => {
    const data = parse(createGameSchema, req.body);
    const game = store.createGame(toStoreFields({ ...data, description: data.description || 'Sin descripción' }));
    req.audit.target = { type: 'juego', id: game.id };
    req.audit.details = describeGameChange({ title: data.title, price: data.price, image: data.image });
    res.status(201).json({ game });
  }));

  router.put('/games/:id', requirePermission('agregar_juegos_tienda'), audited('juego_editar', (req, res) => {
    const gameId = parse(idSchema, req.params.id);
    req.audit.target = { type: 'juego', id: gameId };
    const data = parse(updateGameSchema, req.body);
    const before = store.getGame(gameId);
    const game = store.updateGame(gameId, toStoreFields(data));
    req.audit.details = {
      titulo: before.title,
      antes: { title: before.title, price: before.price },
      cambios: describeGameChange({ ...data, description: data.description === undefined ? undefined : '(editada)' })
    };
    res.json({ game });
  }));

  router.delete('/games/:id', requirePermission('agregar_juegos_tienda'), audited('juego_quitar', (req, res) => {
    const gameId = parse(idSchema, req.params.id);
    req.audit.target = { type: 'juego', id: gameId };
    req.audit.details = { titulo: store.getGame(gameId).title };
    store.removeGame(gameId);
    res.json({ ok: true });
  }));

  router.get('/dashboard', requirePermission('ver_reportes'), (req, res) => {
    const days = parse(dashboardQuerySchema, req.query).dias;
    const data = store.dashboard({ days });
    data.topMods = data.topMods.map((entry) => ({ ...entry, title: mods.findMod(entry.modId)?.title ?? entry.modId }));
    // La actividad reciente sale de la auditoría: sólo la ve quien tiene permiso para verla.
    data.actividadReciente = grants(req.user.permisos, 'ver_auditoria')
      ? store.searchAudit({}, { page: 1, pageSize: 10 }).items
      : null;
    res.json(data);
  });

  return router;
}
