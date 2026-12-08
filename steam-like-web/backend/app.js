import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { HttpError } from './httpError.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuditRouter } from './routes/audit.js';
import { createAuthRouter } from './routes/auth.js';
import { createBackupsRouter } from './routes/backups.js';
import { createStoreRouter } from './routes/store.js';
import { createStoreAdminRouter } from './routes/storeAdmin.js';
import { loadModCatalog } from './catalog.js';

export function createApp({ config, store, backups }) {
  const app = express();
  const mods = loadModCatalog(config.frontendDir);
  // Lo usan los middlewares que auditan sin recibir el store por parámetro.
  app.locals.store = store;
  app.set('trust proxy', config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // El frontend usa atributos style en el HTML que arma por JS.
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Las portadas de juegos agregadas desde el panel pueden ser URLs externas o imágenes subidas (data:).
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'https:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.production ? [] : null
      }
    },
    strictTransportSecurity: config.production ? undefined : false
  }));

  app.use('/api', cors({
    origin: (origin, callback) => callback(null, !origin || config.allowedOrigins.includes(origin)),
    credentials: true
  }));
  app.use('/api', (_req, res, next) => {
    // Las respuestas de la API llevan datos de cuentas: que ningún navegador ni proxy las guarde.
    res.set('Cache-Control', 'no-store');
    next();
  });
  // Sólo el alta y edición de juegos acepta cuerpos grandes: pueden traer la portada como imagen.
  app.use('/api/admin/games', express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.use('/api/auth', createAuthRouter({ store, config }));
  app.use('/api/admin', createAdminRouter({ store, config }));
  app.use('/api/admin', createStoreAdminRouter({ store, config, mods }));
  app.use('/api/admin', createAuditRouter({ store, config, backups }));
  app.use('/api/admin', createBackupsRouter({ store, config, backups }));
  app.use('/api', createStoreRouter({ store, config, mods }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Recurso no encontrado' }));

  app.use(express.static(config.frontendDir, { dotfiles: 'ignore', index: 'index.html' }));

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'JSON inválido' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'El pedido es demasiado grande' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Error interno del servidor' });
  });

  return app;
}
