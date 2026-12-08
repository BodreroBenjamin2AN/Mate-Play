import crypto from 'node:crypto';
import { parseList, transaction } from './db.js';
import { HttpError } from './httpError.js';
import { combinedRating, fromCents } from './money.js';

const GAME_WITH_RATINGS = `
  SELECT g.*,
    COALESCE(r.total, 0) AS rating_count,
    COALESCE(r.suma, 0) AS rating_sum
  FROM games g
  LEFT JOIN (
    SELECT content_id, COUNT(*) AS total, SUM(score) AS suma
    FROM ratings WHERE content_type = 'juego' GROUP BY content_id
  ) r ON r.content_id = CAST(g.id AS TEXT)
`;

function toGame(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    image: row.image,
    screenshots: parseList(row.screenshots),
    price: fromCents(row.price_cents),
    discount: row.discount,
    oldPrice: row.old_price,
    ratings: combinedRating({
      baseAverage: row.base_rating_avg,
      baseCount: row.base_rating_count,
      sum: row.rating_sum ?? 0,
      count: row.rating_count ?? 0
    }),
    activo: Boolean(row.active)
  };
}

function randomCode(bytes) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

export function createShopStore(db) {
  const sql = {
    countGames: db.prepare('SELECT COUNT(*) AS total FROM games'),
    insertGame: db.prepare(`INSERT INTO games (title, description, image, screenshots, price_cents, discount, old_price,
        base_rating_avg, base_rating_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    insertGameWithId: db.prepare(`INSERT INTO games (id, title, description, image, screenshots, price_cents, discount, old_price,
        base_rating_avg, base_rating_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    activeGames: db.prepare(`${GAME_WITH_RATINGS} WHERE g.active = 1 ORDER BY g.id`),
    gameById: db.prepare(`${GAME_WITH_RATINGS} WHERE g.id = ?`),
    updateGame: db.prepare(`UPDATE games SET title = ?, description = ?, image = ?, price_cents = ?, discount = ?,
        old_price = ?, updated_at = ? WHERE id = ?`),
    deactivateGame: db.prepare('UPDATE games SET active = 0, updated_at = ? WHERE id = ? AND active = 1'),

    balance: db.prepare('SELECT balance_cents FROM users WHERE id = ?'),
    setBalance: db.prepare('UPDATE users SET balance_cents = ?, updated_at = ? WHERE id = ?'),
    insertMovement: db.prepare(`INSERT INTO wallet_movements (user_id, kind, amount_cents, balance_after_cents, purchase_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    movements: db.prepare(`SELECT kind, amount_cents, balance_after_cents, created_at FROM wallet_movements
      WHERE user_id = ? ORDER BY id DESC LIMIT ?`),

    purchase: db.prepare('SELECT * FROM purchases WHERE user_id = ? AND game_id = ?'),
    insertPurchase: db.prepare(`INSERT INTO purchases (user_id, game_id, price_cents, receipt_id, reference, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`),
    setPurchaseHidden: db.prepare('UPDATE purchases SET hidden = ? WHERE user_id = ? AND game_id = ?'),
    library: db.prepare(`${GAME_WITH_RATINGS} JOIN purchases p ON p.game_id = g.id
      WHERE p.user_id = ? AND p.hidden = 0 ORDER BY p.created_at DESC`),

    upsertRating: db.prepare(`INSERT INTO ratings (content_type, content_id, user_id, score, comment, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (content_type, content_id, user_id)
      DO UPDATE SET score = excluded.score, comment = excluded.comment, updated_at = excluded.updated_at`),
    ratingStats: db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(score), 0) AS suma FROM ratings
      WHERE content_type = ? AND content_id = ?`),
    recentRatings: db.prepare(`SELECT r.user_id, u.username, r.score, r.comment, r.updated_at FROM ratings r
      JOIN users u ON u.id = r.user_id
      WHERE r.content_type = ? AND r.content_id = ? ORDER BY r.updated_at DESC LIMIT ?`),
    myRating: db.prepare('SELECT score, comment FROM ratings WHERE content_type = ? AND content_id = ? AND user_id = ?'),
    modDownloads: db.prepare('SELECT COUNT(*) AS total FROM mod_downloads WHERE mod_id = ?'),
    modDownloadsByGame: db.prepare('SELECT mod_id, COUNT(*) AS total FROM mod_downloads WHERE game_id = ? GROUP BY mod_id'),
    deleteRating: db.prepare('DELETE FROM ratings WHERE content_type = ? AND content_id = ? AND user_id = ?'),

    insertDownload: db.prepare('INSERT INTO mod_downloads (mod_id, game_id, user_id, created_at) VALUES (?, ?, ?, ?)'),
    insertSubscription: db.prepare(`INSERT OR IGNORE INTO mod_subscriptions (user_id, mod_id, game_id, created_at)
      VALUES (?, ?, ?, ?)`),
    deleteSubscription: db.prepare('DELETE FROM mod_subscriptions WHERE user_id = ? AND mod_id = ?'),
    subscription: db.prepare('SELECT 1 FROM mod_subscriptions WHERE user_id = ? AND mod_id = ?'),
    userSubscriptions: db.prepare('SELECT mod_id, game_id FROM mod_subscriptions WHERE user_id = ? ORDER BY created_at, rowid'),
    subscribers: db.prepare('SELECT COUNT(*) AS total FROM mod_subscriptions WHERE mod_id = ?'),
    subscribersByGame: db.prepare('SELECT mod_id, COUNT(*) AS total FROM mod_subscriptions WHERE game_id = ? GROUP BY mod_id')
  };

  function requireGame(gameId, { activeOnly = true } = {}) {
    const row = sql.gameById.get(gameId);
    if (!row || (activeOnly && !row.active)) {
      throw new HttpError(404, 'Juego no encontrado');
    }
    return row;
  }

  function moveBalance(userId, kind, amountCents, purchaseId = null) {
    const current = sql.balance.get(userId).balance_cents;
    const next = current + amountCents;
    if (next < 0) {
      throw new HttpError(409, 'Saldo insuficiente');
    }
    const now = Date.now();
    sql.setBalance.run(next, now, userId);
    sql.insertMovement.run(userId, kind, amountCents, next, purchaseId, now);
    return next;
  }

  function ratingDetail(type, contentId, userId, base, limit) {
    const mine = userId ? sql.myRating.get(type, String(contentId), userId) : null;
    return {
      resumen: ratingSummary(type, contentId, base),
      recientes: sql.recentRatings.all(type, String(contentId), limit).map((row) => ({
        userId: row.user_id,
        username: row.username,
        puntaje: row.score,
        comentario: row.comment ?? '',
        fecha: row.updated_at
      })),
      miPuntaje: mine?.score ?? 0,
      miComentario: mine?.comment ?? ''
    };
  }

  function ratingSummary(type, contentId, base = {}) {
    const stats = sql.ratingStats.get(type, String(contentId));
    return combinedRating({ baseAverage: base.average, baseCount: base.count, sum: stats.suma, count: stats.total });
  }

  return {
    // Carga el catálogo de ejemplo sólo si la tabla está vacía, conservando los ids de games.json
    // porque mods.json referencia los juegos por id.
    seedGamesIfEmpty(games) {
      if (sql.countGames.get().total > 0) return 0;
      const now = Date.now();
      transaction(db, () => {
        for (const game of games) {
          sql.insertGameWithId.run(
            Number(game.id), String(game.title), String(game.description || ''), String(game.image || ''),
            JSON.stringify(Array.isArray(game.screenshots) ? game.screenshots : []),
            Math.round(Number(game.price || 0) * 100), String(game.discount || ''), String(game.oldPrice || ''),
            Number(game.ratings?.average || 0), Number(game.ratings?.totalRatings || 0), now, now
          );
        }
      });
      return games.length;
    },

    listGames: () => sql.activeGames.all().map(toGame),

    getGame: (gameId) => toGame(requireGame(gameId)),

    gameExists: (gameId) => Boolean(sql.gameById.get(gameId)?.active),

    createGame({ title, description, image, priceCents, discount, oldPrice }) {
      const now = Date.now();
      const { lastInsertRowid } = sql.insertGame.run(title, description, image, '[]', priceCents, discount, oldPrice, 0, 0, now, now);
      return toGame(sql.gameById.get(Number(lastInsertRowid)));
    },

    updateGame(gameId, changes) {
      const current = requireGame(gameId);
      sql.updateGame.run(
        changes.title ?? current.title,
        changes.description ?? current.description,
        changes.image || current.image,
        changes.priceCents ?? current.price_cents,
        changes.discount ?? current.discount,
        changes.oldPrice ?? current.old_price,
        Date.now(),
        gameId
      );
      return toGame(sql.gameById.get(gameId));
    },

    // Baja lógica: el juego sale de la tienda, pero quien lo compró lo conserva y las ventas siguen en los reportes.
    removeGame(gameId) {
      requireGame(gameId);
      sql.deactivateGame.run(Date.now(), gameId);
    },

    getWallet(userId, limit = 20) {
      return {
        saldo: fromCents(sql.balance.get(userId).balance_cents),
        movimientos: sql.movements.all(userId, limit).map((row) => ({
          tipo: row.kind,
          monto: fromCents(row.amount_cents),
          saldoPosterior: fromCents(row.balance_after_cents),
          fecha: row.created_at
        }))
      };
    },

    deposit(userId, amountCents) {
      return fromCents(transaction(db, () => moveBalance(userId, 'recarga', amountCents)));
    },

    purchase(userId, gameId) {
      return transaction(db, () => {
        const game = requireGame(gameId);
        const existing = sql.purchase.get(userId, gameId);
        if (existing && !existing.hidden) {
          throw new HttpError(409, 'Ya tienes este juego en tu biblioteca');
        }
        if (existing) {
          // Ya lo había pagado y lo quitó de la biblioteca: vuelve sin cobrarse de nuevo.
          sql.setPurchaseHidden.run(0, userId, gameId);
          return { restaurado: true, saldo: fromCents(sql.balance.get(userId).balance_cents) };
        }

        const now = Date.now();
        const reference = `REF-${randomCode(4)}`;
        const receiptId = `CMP-${now}-${randomCode(3)}`;
        const { lastInsertRowid } = sql.insertPurchase.run(userId, gameId, game.price_cents, receiptId, reference, now);
        const balance = moveBalance(userId, 'compra', -game.price_cents, Number(lastInsertRowid));

        return {
          restaurado: false,
          saldo: fromCents(balance),
          comprobante: {
            receiptId,
            referenceNumber: reference,
            issueDate: now,
            gameId: game.id,
            gameTitle: game.title,
            price: fromCents(game.price_cents),
            paymentMethod: 'Saldo MatePlay'
          }
        };
      });
    },

    getLibrary: (userId) => sql.library.all(userId).map(toGame),

    ownsGame(userId, gameId) {
      const row = sql.purchase.get(userId, gameId);
      return Boolean(row && !row.hidden);
    },

    hideFromLibrary(userId, gameId) {
      if (!sql.purchase.get(userId, gameId)) {
        throw new HttpError(404, 'Ese juego no está en tu biblioteca');
      }
      sql.setPurchaseHidden.run(1, userId, gameId);
    },

    rate(type, contentId, userId, score, comment = null) {
      const now = Date.now();
      sql.upsertRating.run(type, String(contentId), userId, score, comment || null, now, now);
    },

    ratingSummary,

    gameRatingDetail(gameId, userId, limit = 10) {
      const game = requireGame(gameId);
      return ratingDetail('juego', game.id, userId, { average: game.base_rating_avg, count: game.base_rating_count }, limit);
    },

    modRatingDetail: (modId, userId, limit = 10) => ratingDetail('mod', modId, userId, {}, limit),

    modDownloadCount: (modId) => sql.modDownloads.get(String(modId)).total,

    modDownloadCountsForGame(gameId) {
      return new Map(sql.modDownloadsByGame.all(gameId).map((row) => [row.mod_id, row.total]));
    },

    myRating: (type, contentId, userId) => sql.myRating.get(type, String(contentId), userId)?.score ?? 0,

    myReview: (type, contentId, userId) => {
      const row = sql.myRating.get(type, String(contentId), userId);
      return row ? { puntaje: row.score, comentario: row.comment ?? '' } : null;
    },

    deleteRating(type, contentId, userId) {
      if (sql.deleteRating.run(type, String(contentId), userId).changes === 0) {
        throw new HttpError(404, 'Reseña no encontrada');
      }
    },

    recordModDownload: (modId, gameId, userId) => sql.insertDownload.run(modId, gameId, userId, Date.now()),

    // Agregar un mod cuenta como descarga sólo la primera vez, igual que suscribirse en Steam.
    addMod(userId, modId, gameId) {
      const now = Date.now();
      return transaction(db, () => {
        const added = sql.insertSubscription.run(userId, modId, gameId, now).changes === 1;
        if (added) sql.insertDownload.run(modId, gameId, userId, now);
        return added;
      });
    },

    removeMod: (userId, modId) => sql.deleteSubscription.run(userId, modId).changes === 1,

    hasMod: (userId, modId) => Boolean(sql.subscription.get(userId, modId)),

    // Mapa juego -> ids de mods agregados, en el orden en que se agregaron.
    addedModsByGame(userId) {
      const byGame = new Map();
      for (const row of sql.userSubscriptions.all(userId)) {
        if (!byGame.has(row.game_id)) byGame.set(row.game_id, []);
        byGame.get(row.game_id).push(row.mod_id);
      }
      return byGame;
    },

    modSubscriberCount: (modId) => sql.subscribers.get(String(modId)).total,

    modSubscriberCountsForGame(gameId) {
      return new Map(sql.subscribersByGame.all(gameId).map((row) => [row.mod_id, row.total]));
    }
  };
}
