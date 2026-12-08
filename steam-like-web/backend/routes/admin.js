import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { audited } from '../audit.js';
import { HttpError } from '../httpError.js';
import { createRequireAuth, requirePermission } from '../middleware/auth.js';
import { hashPassword } from '../security/passwords.js';
import { ACCESO_BASE, PERMISOS, PERMISO_DETALLES, PERMISO_LABELS, ROLES_SISTEMA, TODOS } from '../security/permissions.js';

const permisosSchema = z.array(z.enum(PERMISOS)).max(PERMISOS.length).transform((list) => [...new Set(list)].sort());
const roleNameSchema = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9_-]{3,30}$/, 'El nombre del rol debe tener 3-30 caracteres: letras minúsculas, números, guiones o guiones bajos');

const createRoleSchema = z.object({ name: roleNameSchema, permisos: permisosSchema });
const updateRoleSchema = z.object({ permisos: permisosSchema });
const userRoleSchema = z.object({ role: roleNameSchema });
const userPermsSchema = z.object({ permisos: permisosSchema });
const userStatusSchema = z.object({ activo: z.boolean() });
const userIdSchema = z.coerce.number().int().positive();

function parse(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues.map((issue) => issue.message).join(' '));
  }
  return parsed.data;
}

// Cumple la política de contraseñas: mayúscula, minúscula, dígito y símbolo fijos más 16 bytes aleatorios.
function temporaryPassword() {
  return `Tmp-${crypto.randomBytes(16).toString('base64url')}-7a!`;
}

export function createAdminRouter({ store, config }) {
  const router = Router();
  const requireAuth = createRequireAuth({ store, config });
  const resetLimiter = rateLimit({
    windowMs: 15 * 60_000,
    max: config.rateLimit.sensitivePer15Min,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Demasiados intentos. Intenta nuevamente más tarde.' })
  });

  router.use(['/permisos', '/roles', '/users'], requireAuth, requirePermission('gestionar_roles'));

  const isAdmin = (user) => user.role === ROLES_SISTEMA.ADMINISTRADOR;
  const actorIsAdmin = (req) => req.user.permisos.includes(TODOS);

  // Quien no es administrador sólo puede dar o quitar permisos que él mismo tiene: si no, podría escalar.
  function assertCanHandle(req, permisos) {
    if (actorIsAdmin(req)) return;
    const missing = permisos.filter((permiso) => !req.user.permisos.includes(permiso));
    if (missing.length > 0) {
      throw new HttpError(403, `No puedes otorgar ni quitar permisos que no tienes: ${missing.join(', ')}`);
    }
  }

  function loadTarget(req) {
    const id = parse(userIdSchema, req.params.id);
    req.audit.target = { type: 'usuario', id };
    const target = store.findUserById(id);
    if (!target) {
      throw new HttpError(404, 'Usuario no encontrado');
    }
    req.audit.details.usuario = target.username;
    return target;
  }

  function assertNotSelf(req, target, message) {
    if (target.id === req.user.id) {
      throw new HttpError(400, message);
    }
  }

  function assertCanManageAdmin(req, target) {
    if (isAdmin(target) && !actorIsAdmin(req)) {
      throw new HttpError(403, 'Sólo un administrador puede modificar a otro administrador');
    }
  }

  // El administrador maestro sólo lo modifica él mismo (y lo propio ya se bloquea por assertNotSelf).
  function assertNotMaster(req, target) {
    if (target.is_master && target.id !== req.user.id) {
      throw new HttpError(403, 'La cuenta del administrador maestro no se puede modificar');
    }
  }

  function assertKeepsAnAdmin(target) {
    if (isAdmin(target) && target.active && store.countActiveAdmins() <= 1) {
      throw new HttpError(409, 'Debe quedar al menos un administrador activo');
    }
  }

  function signOutEverywhere(userId) {
    store.invalidateAccessTokens(userId);
    store.deleteUserRefreshTokens(userId);
  }

  const respondUser = (res, userId) => res.json({ user: store.toAdminUser(store.findUserById(userId)) });

  router.get('/permisos', (_req, res) => {
    res.json({
      permisos: PERMISOS.map((id) => ({ id, nombre: PERMISO_LABELS[id], ...PERMISO_DETALLES[id] })),
      accesoBase: ACCESO_BASE
    });
  });

  router.get('/roles', (_req, res) => {
    res.json({ roles: store.listRoles() });
  });

  router.post('/roles', audited('rol_crear', (req, res) => {
    const { name, permisos } = parse(createRoleSchema, req.body);
    req.audit.target = { type: 'rol', id: name };
    req.audit.details = { permisos };
    if (store.findRole(name)) {
      throw new HttpError(409, 'Ese rol ya existe');
    }
    assertCanHandle(req, permisos);
    store.createRole(name, permisos);
    res.status(201).json({ role: store.findRole(name) });
  }));

  router.put('/roles/:name', audited('rol_editar', (req, res) => {
    const name = parse(roleNameSchema, req.params.name);
    req.audit.target = { type: 'rol', id: name };
    const { permisos } = parse(updateRoleSchema, req.body);
    const role = store.findRole(name);
    req.audit.details = { antes: role?.permisos ?? null, despues: permisos };
    if (!role) {
      throw new HttpError(404, 'El rol no existe');
    }
    if (name === ROLES_SISTEMA.ADMINISTRADOR) {
      throw new HttpError(400, 'El rol administrador no se puede modificar');
    }
    assertCanHandle(req, [...new Set([...role.permisos, ...permisos])]);
    store.updateRolePermissions(name, permisos);
    res.json({ role: store.findRole(name) });
  }));

  router.delete('/roles/:name', audited('rol_borrar', (req, res) => {
    const name = parse(roleNameSchema, req.params.name);
    req.audit.target = { type: 'rol', id: name };
    const role = store.listRoles().find((item) => item.name === name);
    if (!role) {
      throw new HttpError(404, 'El rol no existe');
    }
    if (role.sistema) {
      throw new HttpError(400, 'Los roles del sistema no se pueden borrar');
    }
    if (role.usuarios > 0) {
      throw new HttpError(409, `El rol tiene ${role.usuarios} usuario(s) asignado(s): cámbiales el rol antes de borrarlo`);
    }
    assertCanHandle(req, role.permisos);
    store.deleteRole(name);
    req.audit.details = { permisos: role.permisos };
    res.json({ ok: true });
  }));

  router.get('/users', (_req, res) => {
    res.json({ users: store.listUsers().map((user) => store.toAdminUser(user)) });
  });

  router.put('/users/:id/role', audited('usuario_rol', (req, res) => {
    const target = loadTarget(req);
    assertNotMaster(req, target);
    const { role } = parse(userRoleSchema, req.body);
    Object.assign(req.audit.details, { antes: target.role, despues: role });
    assertNotSelf(req, target, 'No puedes cambiar tu propio rol');

    const newRole = store.findRole(role);
    if (!newRole) {
      throw new HttpError(404, 'El rol no existe');
    }
    if (role === ROLES_SISTEMA.ADMINISTRADOR && !actorIsAdmin(req)) {
      throw new HttpError(403, 'Sólo un administrador puede asignar el rol administrador');
    }
    assertCanManageAdmin(req, target);
    assertCanHandle(req, [...new Set([...store.findRole(target.role).permisos, ...newRole.permisos])]);
    if (role !== ROLES_SISTEMA.ADMINISTRADOR) {
      assertKeepsAnAdmin(target);
    }

    store.transaction(() => {
      store.setUserRole(target.id, role);
      store.deleteUserRefreshTokens(target.id);
    });
    respondUser(res, target.id);
  }));

  router.put('/users/:id/permisos', audited('usuario_permisos', (req, res) => {
    const target = loadTarget(req);
    assertNotMaster(req, target);
    const { permisos } = parse(userPermsSchema, req.body);
    Object.assign(req.audit.details, { antes: store.toAdminUser(target).permisosExtra, despues: permisos });
    assertNotSelf(req, target, 'No puedes cambiar tus propios permisos');
    assertCanManageAdmin(req, target);
    assertCanHandle(req, [...new Set([...store.toAdminUser(target).permisosExtra, ...permisos])]);

    store.setUserPermissions(target.id, permisos);
    respondUser(res, target.id);
  }));

  router.put('/users/:id/status', audited('usuario_estado', (req, res) => {
    const target = loadTarget(req);
    assertNotMaster(req, target);
    const { activo } = parse(userStatusSchema, req.body);
    req.audit.details.activo = activo;
    assertNotSelf(req, target, 'No puedes desactivar tu propia cuenta');
    assertCanManageAdmin(req, target);

    if (activo) {
      store.activateUser(target.id);
    } else {
      assertKeepsAnAdmin(target);
      store.transaction(() => {
        store.deactivateUser(target.id);
        store.deleteUserRefreshTokens(target.id);
      });
    }
    respondUser(res, target.id);
  }));

  router.post('/users/:id/unlock', audited('usuario_desbloquear', (req, res) => {
    const target = loadTarget(req);
    store.clearFailedLogins(target.id);
    respondUser(res, target.id);
  }));

  router.post('/users/:id/logout-all', audited('usuario_cerrar_sesiones', (req, res) => {
    const target = loadTarget(req);
    assertNotMaster(req, target);
    assertCanManageAdmin(req, target);
    signOutEverywhere(target.id);
    respondUser(res, target.id);
  }));

  // La contraseña temporal nunca se audita: sólo que se restableció.
  router.post('/users/:id/reset-password', resetLimiter, audited('usuario_reset_password', async (req, res) => {
    const target = loadTarget(req);
    assertNotMaster(req, target);
    assertNotSelf(req, target, 'Para tu propia cuenta usa "Cambiar contraseña"');
    assertCanManageAdmin(req, target);

    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);
    store.transaction(() => {
      store.resetPassword(target.id, passwordHash);
      store.deleteUserRefreshTokens(target.id);
    });
    res.json({ user: store.toAdminUser(store.findUserById(target.id)), passwordTemporal: password });
  }));

  return router;
}
