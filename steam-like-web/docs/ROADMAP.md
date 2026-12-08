# Hoja de ruta: módulos de administración de Mate-Play

## Punto de partida

- El backend (`backend/`) sólo tenía autenticación, con usuarios **en memoria**: al reiniciar se perdía todo.
- El frontend guarda usuarios, roles, saldo, compras, juegos y reseñas en `localStorage`. Cualquiera puede editarlos desde la consola del navegador, así que hoy ningún permiso es real.
- Había atajos inseguros: contraseña de admin escrita en el JS del navegador, login "local" con contraseñas en texto plano, recuperación de contraseña sin verificar identidad y ascenso automático a admin del primer usuario.

Por eso el orden importa: primero una base segura en el servidor; después, cada módulo sobre esa base.

## Orden de trabajo

Cada etapa se cierra con el backend arrancando, `npm test` en verde y la app usable de punta a punta.

### Etapa 1: Módulo de seguridad (base) ✅

- Base SQLite persistente (`node:sqlite`, incluido en Node ≥ 22.13: sin dependencias nuevas) con migraciones versionadas.
- Usuarios, roles y permisos guardados en el servidor. Los permisos efectivos los calcula el servidor.
- Login endurecido: scrypt, tiempo constante aunque el usuario no exista, bloqueo de cuenta tras 5 intentos fallidos, rate limit por IP.
- Sesión: access token JWT corto (HS256, issuer/audience, versión de token) más refresh token opaco, guardado como hash, rotado en cada uso y con detección de reutilización.
- Middleware `requireAuth` / `requirePermission` para proteger las rutas de los próximos módulos.
- Cambio de contraseña: invalida todas las sesiones anteriores.
- Configuración que se niega a arrancar con secretos por defecto. El admin inicial se crea desde `.env`, no desde el código.
- El backend sirve el frontend (mismo origen) y aplica CSP y helmet.
- Frontend sin atajos: sin admin hardcodeado, sin login local, sin recuperación insegura. Además, se escapan los textos que se insertan como HTML.

### Etapa 2: Gestión de roles ✅

- API `/api/admin` (requiere `gestionar_roles`):
  - `GET /permisos`, `GET|POST /roles`, `PUT|DELETE /roles/:name`
  - `GET /users`, `PUT /users/:id/role`, `PUT /users/:id/permisos`, `PUT /users/:id/status`
  - `POST /users/:id/unlock`, `POST /users/:id/logout-all`, `POST /users/:id/reset-password`
- Reglas:
  - El rol `administrador` no se edita y los roles del sistema no se borran.
  - No se borra un rol que tiene usuarios.
  - Nadie modifica su propia cuenta desde el panel.
  - Sólo un administrador asigna ese rol o toca a otro administrador.
  - Quien no es administrador sólo da o quita permisos que él mismo tiene (evita la escalada de privilegios).
  - Siempre queda al menos un administrador activo.
- Cambiar el rol, desactivar o restablecer la contraseña cierra las sesiones del usuario. Los cambios de permisos rigen en el siguiente pedido.
- Restablecer contraseña: genera una temporal que se muestra una sola vez. Con ella el usuario sólo puede cambiarla; el servidor rechaza todo lo demás.
- El panel tiene tres pestañas (Usuarios y Roles, Tienda, Reportes), y cada una aparece sólo con su permiso. Los roles ya no se guardan en el navegador.

### Etapa 3: Tienda, saldo, compras y reseñas al servidor ✅

No estaba en la lista, pero sin esta etapa la auditoría, el dashboard y el backup sólo cubrirían usuarios: las ventas seguirían en cada navegador.

- Tablas `games`, `purchases`, `wallet_movements`, `ratings` y `mod_downloads`. La plata se guarda en centavos enteros (`money.js`, con tests).
- El catálogo inicial se carga una sola vez desde `assets/games.json`, conservando los ids. Los mods siguen en `assets/mods.json`, pero el servidor los valida.
- API pública: `GET /api/games`, `GET /api/games/:id` y `GET /api/games/:id/mods`.
- API con sesión:
  - `GET /api/me/library`, `DELETE /api/me/library/:gameId`
  - `GET /api/me/wallet`, `POST /api/me/wallet/deposit`
  - `POST /api/purchases`
  - `PUT /api/ratings/:tipo/:id` y `DELETE /api/ratings/:tipo/:id/:userId` (este último con `borrar_resenas`)
  - `POST /api/mods/:id/downloads`
- API de administración:
  - `POST|PUT|DELETE /api/admin/games` (`agregar_juegos_tienda`)
  - `GET /api/admin/reports` (`ver_reportes`), reemplazado por `/api/admin/dashboard` en la etapa 5
- El servidor decide el precio y descuenta el saldo y registra la compra en una sola transacción. El saldo nunca queda negativo.
- Sólo se valora o descarga contenido de juegos que uno tiene.
- Quitar un juego de la tienda es una baja lógica: quien lo compró lo conserva y la venta sigue en los reportes.
- Quitar un juego de la biblioteca lo oculta; volver a comprarlo lo restaura sin cobrar.
- Las portadas subidas se validan: PNG, JPG, GIF o WEBP, hasta ~1 MB, sin SVG.
- El frontend ya no guarda datos en `localStorage` salvo la copia de la sesión. Los datos viejos del navegador se borran al cargar.

### Etapa 4: Auditoría completa ✅

- Tabla `audit_log` (migración v4) con triggers que rechazan `UPDATE` y `DELETE`.
- **Integridad:** cada fila guarda el HMAC-SHA256 de su contenido junto con el hash de la anterior, firmado con `AUDIT_HMAC_SECRET`. Una edición o un borrado hecho fuera de la aplicación rompe la cadena desde ese punto, y `GET /api/admin/audit/verify` indica en qué evento.
- **Límite:** si alguien borra las *últimas* filas, la cadena no lo detecta. Para cubrirlo hay que guardar el último hash afuera; queda para el backup (etapa 6).
- **Qué se registra** (con usuario, IP, user agent y resultado `ok`, `fallo` o `denegado`):
  - **Sesión y seguridad:** registro, login correcto y fallido, cuenta bloqueada, límite de intentos, reutilización de refresh token, logout, cambio de contraseña, accesos denegados por permiso.
  - **Roles:** alta, edición y borrado de roles, y cambios de rol, permisos o estado de usuarios (con antes y después), desbloqueo, cierre de sesiones, restablecimiento de contraseña.
  - **Tienda:** recargas, compras, reseñas y su moderación, quitar de la biblioteca, alta, edición y baja de juegos.
  - **La auditoría misma:** exportaciones y verificaciones.
- **Qué nunca se guarda:** contraseñas, contraseñas temporales, tokens ni imágenes subidas. Si en el login el campo de usuario no parece un usuario ni un email (por ejemplo, una contraseña tipeada en el lugar equivocado), se guarda como `(oculto)`.
- **API** (permiso nuevo `ver_auditoria`): `GET /api/admin/audit` (filtros `desde`, `hasta`, `usuario`, `accion`, `resultado`, paginación), `GET /api/admin/audit/acciones`, `GET /api/admin/audit/export.csv` y `GET /api/admin/audit/verify`.
- **CSV:** con BOM para Excel y protegido contra inyección de fórmulas.
- **Panel:** pestaña "Auditoría" con filtros, tabla paginada, detalle de cada evento, exportar y verificar.

### Etapa 5: Dashboard ✅

- **API:** `GET /api/admin/dashboard?dias=7|30|90`, con permiso `ver_reportes`. Reemplaza a `/api/admin/reports`.
- **Período:** termina hoy, incluye el día de hoy y se corta a medianoche en la hora local del servidor. Cada indicador se compara con el período anterior del mismo largo; si antes no hubo nada, la variación es `null` y no se inventa un porcentaje.
- **Indicadores:**
  - **Ventas:** recaudación, transacciones, ticket promedio, recargas de saldo, totales históricos y juegos con ventas sobre juegos activos.
  - **Usuarios:** total, activos y desactivados, nuevos del período, bloqueados ahora y reparto por rol.
  - **Seguridad (tomada de la auditoría):** logins fallidos, cuentas bloqueadas, accesos denegados y refresh tokens reutilizados.
  - **Series:** recaudación y logins fallidos, por día en 7 días y por semana en 30 y 90, sin saltear días sin datos.
  - **Tops del período:** 5 juegos más vendidos y 5 mods más descargados.
  - **Actividad reciente:** últimos 10 eventos de la auditoría, sólo si el usuario además tiene `ver_auditoria`; si no, llega `null`.
- **Cálculos puros con tests:** `periodBounds`, `fillDailySeries`, `groupByWeek`, `percentChange` y `averageTicket`, en `backend/dashboard.js`.
- **Panel:** la pestaña "Reportes" pasa a llamarse "Dashboard", con selector de período y variaciones en verde o rojo según convenga. Para los logins fallidos, subir es malo.

### Etapa 6: Backup ✅

- **Copia:** `VACUUM INTO` arma una copia consistente aunque el servidor esté en uso, en `backend/backups/` (`BACKUP_DIR`).
- **Manifiesto firmado:** cada backup lleva un `.json` con fecha, motivo, tamaño, SHA-256, versión de esquema y último evento de auditoría, firmado con HMAC (`AUDIT_HMAC_SECRET`).
- **Validación antes de restaurar:**
  - firma del manifiesto y SHA-256 del archivo;
  - `PRAGMA integrity_check`;
  - versión de esquema que no sea más nueva que la de la app;
  - cadena de auditoría del backup.
- **Automáticos y retención:** backup automático cada `BACKUP_INTERVAL_HOURS` (24 por defecto; 0 lo apaga). Se conservan los `BACKUP_RETENTION` más recientes (14 por defecto) y nunca se borra el que está programado para restaurarse.
- **Restaurar:** no se pisa la base en caliente.
  - Se pide desde el panel escribiendo el nombre exacto del backup, o con `npm run backup -- restaurar <archivo>`.
  - Al pedirlo se hace una copia `pre-restauracion` del estado actual y se deja un pedido firmado.
  - El pedido se aplica en el próximo arranque, antes de abrir la base, descartando el WAL viejo.
  - La restauración queda auditada a nombre de quien la pidió y se puede cancelar mientras está pendiente.
- **Ancla de auditoría** (cierra el límite de la etapa 4): el último evento conocido se guarda firmado fuera de la base. Se actualiza en cada backup, cada hora y tras cada verificación correcta. Si después ese evento falta, "Verificar integridad" informa `truncado: true`. Sólo queda sin cubrir un borrado de los eventos posteriores a la última actualización del ancla.
- **Permiso nuevo** `gestionar_backups`: pestaña "Backups" con la lista, la firma de cada uno, crear ahora, y programar o cancelar una restauración. Todo queda auditado (`backup_crear`, `backup_automatico`, `backup_restaurar`, `backup_restaurar_cancelar`, `backup_restaurado`).
- **Sin descarga desde el panel**, a propósito: los backups contienen hashes de contraseñas y emails de todos los usuarios. Para sacarlos del servidor se copia la carpeta.
- **CLI:** `npm run backup` (crear), `npm run backup -- listar`, `npm run backup -- restaurar <archivo>` y `npm run backup -- cancelar`. Sirve para cron o el Programador de tareas.
- **Importante:** los backups quedan en el mismo disco. Para que sirvan ante una falla del disco hay que copiarlos a otro lado.
