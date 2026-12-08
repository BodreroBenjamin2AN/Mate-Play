export const ROLES_SISTEMA = Object.freeze({
  CLIENTE: 'cliente',
  ADMINISTRADOR: 'administrador'
});

export const PERMISOS = Object.freeze([
  'ver_reportes',
  'gestionar_roles',
  'borrar_resenas',
  'agregar_juegos_tienda',
  'ver_auditoria',
  'gestionar_backups'
]);

export const PERMISO_LABELS = Object.freeze({
  ver_reportes: 'Ver reportes',
  gestionar_roles: 'Gestionar roles y usuarios',
  borrar_resenas: 'Borrar reseñas',
  agregar_juegos_tienda: 'Gestionar juegos de la tienda',
  ver_auditoria: 'Ver auditoría',
  gestionar_backups: 'Gestionar backups'
});

// Qué habilita cada permiso, para mostrarlo en el panel. Las rutas tienen que coincidir con las de routes/.
export const PERMISO_DETALLES = Object.freeze({
  ver_reportes: {
    descripcion: 'Ver el dashboard de ventas, usuarios y seguridad.',
    endpoints: ['GET /api/admin/dashboard']
  },
  gestionar_roles: {
    descripcion: 'Crear y editar roles, cambiar el rol y los permisos de las cuentas, activarlas, desbloquearlas, cerrar sus sesiones y restablecer su contraseña.',
    endpoints: [
      'GET /api/admin/permisos',
      'GET /api/admin/roles', 'POST /api/admin/roles', 'PUT /api/admin/roles/:nombre', 'DELETE /api/admin/roles/:nombre',
      'GET /api/admin/users', 'PUT /api/admin/users/:id/role', 'PUT /api/admin/users/:id/permisos',
      'PUT /api/admin/users/:id/status', 'POST /api/admin/users/:id/unlock', 'POST /api/admin/users/:id/logout-all',
      'POST /api/admin/users/:id/reset-password'
    ]
  },
  borrar_resenas: {
    descripcion: 'Borrar la valoración de cualquier usuario en juegos y mods.',
    endpoints: ['DELETE /api/ratings/:tipo/:id/:usuario']
  },
  agregar_juegos_tienda: {
    descripcion: 'Agregar, editar y quitar juegos de la tienda.',
    endpoints: ['POST /api/admin/games', 'PUT /api/admin/games/:id', 'DELETE /api/admin/games/:id']
  },
  ver_auditoria: {
    descripcion: 'Consultar, exportar y verificar el registro de auditoría.',
    endpoints: ['GET /api/admin/audit', 'GET /api/admin/audit/acciones', 'GET /api/admin/audit/export.csv', 'GET /api/admin/audit/verify']
  },
  gestionar_backups: {
    descripcion: 'Crear backups y programar o cancelar una restauración.',
    endpoints: ['GET /api/admin/backups', 'POST /api/admin/backups', 'POST /api/admin/backups/:archivo/restaurar', 'DELETE /api/admin/backups/restauracion-pendiente']
  }
});

// Lo que puede hacer cualquier cuenta con sesión, tenga el rol que tenga.
export const ACCESO_BASE = Object.freeze([
  'Ver la tienda, el detalle de los juegos y el workshop',
  'Recargar saldo y comprar juegos',
  'Ver y ordenar su biblioteca',
  'Valorar juegos y mods',
  'Cambiar su propia contraseña'
]);

export const TODOS = '*';

export function normalizePermissions(values) {
  const valid = new Set([...PERMISOS, TODOS]);
  const list = Array.isArray(values) ? values : [];
  return [...new Set(list.map((value) => String(value).trim()).filter((value) => valid.has(value)))].sort();
}

export function effectivePermissions(rolePermissions, userPermissions) {
  const merged = normalizePermissions([...rolePermissions, ...userPermissions]);
  return merged.includes(TODOS) ? [TODOS] : merged;
}

export function grants(permissions, required) {
  return permissions.includes(TODOS) || permissions.includes(required);
}
