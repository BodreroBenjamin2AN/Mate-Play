import fs from 'node:fs';
import path from 'node:path';

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Los mods siguen siendo un catálogo estático (assets/mods.json, agrupado por id de juego).
// El servidor lo lee para validar reseñas y descargas contra mods que existen de verdad.
export function loadModCatalog(frontendDir) {
  const raw = readJson(path.join(frontendDir, 'assets', 'mods.json'), {});
  const byId = new Map();
  const byGame = new Map();

  for (const [gameId, mods] of Object.entries(raw)) {
    const list = (Array.isArray(mods) ? mods : []).map((mod) => ({ ...mod, id: String(mod.id), gameId: Number(gameId) }));
    byGame.set(Number(gameId), list);
    list.forEach((mod) => byId.set(mod.id, mod));
  }

  return {
    findMod: (modId) => byId.get(String(modId)) ?? null,
    modsForGame: (gameId) => byGame.get(Number(gameId)) ?? []
  };
}

export function seedCatalog(store, frontendDir) {
  const games = readJson(path.join(frontendDir, 'assets', 'games.json'), []);
  return store.seedGamesIfEmpty(Array.isArray(games) ? games : []);
}
