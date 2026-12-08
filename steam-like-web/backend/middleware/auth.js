import { grants } from '../security/permissions.js';
import { verifyAccessToken } from '../security/tokens.js';

// allowPendingPasswordChange: sólo para /me y /change-password. Con una contraseña temporal
// el usuario no puede hacer nada más hasta elegir la suya.
export function createRequireAuth({ store, config }, { allowPendingPasswordChange = false } = {}) {
  return function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No autorizado' });
    }

    let payload;
    try {
      payload = verifyAccessToken(header.slice('Bearer '.length), config.jwt);
    } catch {
      return res.status(401).json({ error: 'No autorizado' });
    }

    // Se relee el usuario en cada pedido: un cambio de rol o de contraseña rige al instante.
    const user = store.findUserById(payload.sub);
    if (!user || !user.active || user.token_version !== payload.tv) {
      return res.status(401).json({ error: 'No autorizado' });
    }
    if (user.must_change_password && !allowPendingPasswordChange) {
      return res.status(403).json({
        error: 'Debes cambiar tu contraseña temporal antes de continuar',
        code: 'CAMBIO_PASSWORD_REQUERIDO'
      });
    }

    req.user = store.toSessionUser(user);
    return next();
  };
}

// Para rutas públicas que muestran algo extra si hay sesión (por ejemplo, el puntaje propio).
export function createOptionalAuth({ store, config }) {
  return function optionalAuth(req, _res, next) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      try {
        const payload = verifyAccessToken(header.slice('Bearer '.length), config.jwt);
        const user = store.findUserById(payload.sub);
        if (user && user.active && user.token_version === payload.tv && !user.must_change_password) {
          req.user = store.toSessionUser(user);
        }
      } catch {
        // Un token vencido en una ruta pública no es un error: se responde como visitante.
      }
    }
    next();
  };
}

export function requirePermission(permission) {
  return function checkPermission(req, res, next) {
    if (!req.user || !grants(req.user.permisos, permission)) {
      req.app.locals.store?.recordAudit({
        req,
        action: 'acceso_denegado',
        result: 'denegado',
        details: { permiso: permission, metodo: req.method, ruta: req.originalUrl.split('?')[0] }
      });
      return res.status(403).json({ error: 'No tienes permiso para esta acción' });
    }
    return next();
  };
}
