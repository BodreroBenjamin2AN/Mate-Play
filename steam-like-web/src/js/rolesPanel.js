import { escapeHtml } from './api.js';
import { apiRequest } from './auth.js';

const ADMIN_ROLE = 'administrador';

const request = (method, path, body) => apiRequest(method, `/admin${path}`, body);

async function loadState() {
  const [{ permisos, accesoBase }, { roles }, { users }] = await Promise.all([
    request('GET', '/permisos'),
    request('GET', '/roles'),
    request('GET', '/users')
  ]);
  return { permisos, accesoBase, roles, users };
}

function checkedValues(form, name) {
  return Array.from(form.querySelectorAll(`input[name="${name}"]:checked:not(:disabled)`)).map((input) => input.value);
}

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
}

function roleOf(state, name) {
  return state.roles.find((role) => role.name === name) ?? { name, permisos: [] };
}

function userBadges(user, currentUserId) {
  return [
    user.maestro ? '<span class="admin-badge is-master">maestro</span>' : '',
    user.id === currentUserId ? '<span class="admin-badge">tú</span>' : '',
    user.activo ? '' : '<span class="admin-badge is-danger">inactivo</span>',
    user.bloqueadoHasta ? '<span class="admin-badge is-warning">bloqueado</span>' : '',
    user.debeCambiarPassword ? '<span class="admin-badge is-warning">contraseña temporal</span>' : ''
  ].join('');
}

// Por qué no se puede editar esta cuenta desde acá (o null si se puede). El servidor lo vuelve a controlar.
function lockReason(user, actor) {
  if (user.id === actor?.id) return 'Es tu propia cuenta: no puedes cambiar tu rol, tus permisos ni tu estado.';
  if (user.maestro) return 'Es el administrador maestro: ninguna otra cuenta puede modificarlo.';
  if (user.role === ADMIN_ROLE && actor?.role !== ADMIN_ROLE) return 'Sólo un administrador puede modificar a otro administrador.';
  return null;
}

/* ---------- Lista de cuentas ---------- */

function renderAccountList(state, actor, query) {
  const filter = query.trim().toLowerCase();
  const visible = state.users.filter((user) => !filter
    || user.username.toLowerCase().includes(filter) || user.email.toLowerCase().includes(filter));

  return `
    <div class="admin-block">
      <h4>Cuentas (${state.users.length})</h4>
      <label for="admin-user-filter">Buscar por usuario o email</label>
      <input type="search" id="admin-user-filter" placeholder="Ej: ana" value="${escapeHtml(query)}">
      <ul class="admin-account-list" aria-label="Cuentas">
        ${visible.length === 0 ? '<li class="admin-hint">Ninguna cuenta coincide con la búsqueda.</li>' : visible.map((user) => `
          <li>
            <button type="button" class="admin-account-row" data-open-user="${user.id}">
              <span class="admin-account-main">
                <strong>${escapeHtml(user.username)}</strong>
                <span class="admin-user-email">${escapeHtml(user.email)}</span>
              </span>
              <span class="admin-account-meta">
                <span class="admin-badge">${escapeHtml(user.role)}</span>
                ${userBadges(user, actor?.id)}
              </span>
              <span class="admin-account-arrow" aria-hidden="true">›</span>
            </button>
          </li>`).join('')}
      </ul>
    </div>
  `;
}

/* ---------- Ficha de una cuenta ---------- */

function renderPermissionRows(state, user, locked) {
  const isAdmin = user.role === ADMIN_ROLE;
  const fromRole = new Set(roleOf(state, user.role).permisos);
  const extra = new Set(user.permisosExtra);

  return state.permisos.map((permiso) => {
    const byRole = isAdmin || fromRole.has(permiso.id);
    const source = isAdmin ? 'por ser administrador' : byRole ? `por el rol ${user.role}` : extra.has(permiso.id) ? 'asignado a la cuenta' : 'sin acceso';
    return `
      <label class="admin-perm-option admin-perm-detail">
        <input type="checkbox" name="permisos" value="${escapeHtml(permiso.id)}"
          ${byRole || extra.has(permiso.id) ? 'checked' : ''} ${byRole || locked ? 'disabled' : ''}>
        <span class="admin-perm-text">
          <strong>${escapeHtml(permiso.nombre)}</strong>
          <span class="admin-perm-source">${escapeHtml(source)}</span>
          <span class="admin-hint">${escapeHtml(permiso.descripcion)}</span>
        </span>
      </label>`;
  }).join('');
}

function renderEffectiveAccess(state, user) {
  const granted = user.permisos.includes('*')
    ? state.permisos
    : state.permisos.filter((permiso) => user.permisos.includes(permiso.id));
  return `
    <div class="admin-block">
      <h4>Acceso efectivo</h4>
      <p class="admin-hint">Lo que esta cuenta puede hacer hoy, sumando su rol y sus permisos propios.</p>
      <h5>Toda cuenta</h5>
      <ul class="admin-access-list">${state.accesoBase.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      ${granted.length === 0 ? '<p class="admin-hint">Sin permisos de administración.</p>' : granted.map((permiso) => `
        <details class="admin-access-perm">
          <summary>${escapeHtml(permiso.nombre)} <span class="admin-hint">(${permiso.endpoints.length} métodos)</span></summary>
          <p class="admin-hint">${escapeHtml(permiso.descripcion)}</p>
          <ul class="admin-endpoint-list">${permiso.endpoints.map((endpoint) => `<li><code>${escapeHtml(endpoint)}</code></li>`).join('')}</ul>
        </details>`).join('')}
    </div>`;
}

function renderAccountDetail(state, user, actor) {
  const locked = lockReason(user, actor);
  const disabled = locked ? 'disabled' : '';
  const isAdmin = user.role === ADMIN_ROLE;

  return `
    <button type="button" class="button button-secondary admin-back" data-view="cuentas">‹ Volver a la lista</button>

    <div class="admin-block">
      <div class="admin-role-header">
        <h4 class="admin-detail-title">${escapeHtml(user.username)}</h4>
        ${userBadges(user, actor?.id)}
      </div>
      <dl class="admin-detail-info">
        <dt>Email</dt><dd>${escapeHtml(user.email)}</dd>
        <dt>Rol</dt><dd>${escapeHtml(user.role)}</dd>
        <dt>Estado</dt><dd>${user.activo ? 'Activa' : 'Desactivada'}${user.bloqueadoHasta ? `, bloqueada hasta ${escapeHtml(formatDate(user.bloqueadoHasta))}` : ''}</dd>
        <dt>Creada</dt><dd>${escapeHtml(formatDate(user.creadoEn))}</dd>
      </dl>
      ${locked ? `<p class="admin-lock-note" role="note">${escapeHtml(locked)}</p>` : ''}
    </div>

    <form class="admin-block" data-action="change-role" data-user-id="${user.id}">
      <h4>Rol</h4>
      <label for="admin-detail-role">Rol de la cuenta</label>
      <select id="admin-detail-role" name="role" ${disabled}>
        ${state.roles.map((role) => `<option value="${escapeHtml(role.name)}" ${role.name === user.role ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('')}
      </select>
      <p class="admin-hint">Cambiar el rol cierra las sesiones de la cuenta.</p>
      <button class="button" type="submit" ${disabled}>Guardar rol</button>
    </form>

    <form class="admin-block" data-action="save-user-perms" data-user-id="${user.id}">
      <h4>Permisos</h4>
      <p class="admin-hint">${isAdmin
        ? 'El rol administrador ya incluye todos los permisos.'
        : 'Los que vienen del rol se cambian desde la pestaña Roles. Acá se agregan permisos propios de esta cuenta.'}</p>
      <fieldset class="admin-perm-list">
        <legend class="sr-only">Permisos de ${escapeHtml(user.username)}</legend>
        ${renderPermissionRows(state, user, Boolean(locked))}
      </fieldset>
      ${isAdmin ? '' : `<button class="button" type="submit" ${disabled}>Guardar permisos</button>`}
    </form>

    ${renderEffectiveAccess(state, user)}

    <div class="admin-block">
      <h4>Acciones sobre la cuenta</h4>
      <div class="admin-perm-actions">
        <button class="button button-secondary" type="button" data-action="toggle-active" data-user-id="${user.id}" data-active="${user.activo}" ${disabled}>
          ${user.activo ? 'Desactivar cuenta' : 'Activar cuenta'}
        </button>
        ${user.bloqueadoHasta ? `<button class="button button-secondary" type="button" data-action="unlock" data-user-id="${user.id}">Desbloquear</button>` : ''}
        <button class="button button-secondary" type="button" data-action="logout-all" data-user-id="${user.id}" ${disabled}>Cerrar sus sesiones</button>
        <button class="button button-secondary" type="button" data-action="reset-password" data-user-id="${user.id}" ${disabled}>Restablecer contraseña</button>
      </div>
    </div>
  `;
}

/* ---------- Roles ---------- */

function roleCheckboxes(catalog, selected) {
  const chosen = new Set(selected);
  return catalog.map((permiso) => `
    <label class="admin-perm-option" title="${escapeHtml(permiso.descripcion)}">
      <input type="checkbox" name="permisos" value="${escapeHtml(permiso.id)}" ${chosen.has(permiso.id) || chosen.has('*') ? 'checked' : ''}>
      <span class="admin-perm-text">${escapeHtml(permiso.nombre)}</span>
    </label>
  `).join('');
}

function renderRoles({ permisos, roles }) {
  return `
    <div class="admin-block">
      <h4>Roles</h4>
      ${roles.map((role) => `
        <form class="admin-role-card" data-action="save-role" data-role="${escapeHtml(role.name)}">
          <div class="admin-role-header">
            <strong>${escapeHtml(role.name)}</strong>
            <span class="admin-badge">${role.usuarios} cuenta(s)</span>
            ${role.sistema ? '<span class="admin-badge">sistema</span>' : ''}
          </div>
          ${role.name === ADMIN_ROLE
            ? '<p class="admin-hint">Tiene todos los permisos y no se puede modificar.</p>'
            : `<fieldset class="admin-perm-grid">
                <legend class="sr-only">Permisos del rol ${escapeHtml(role.name)}</legend>
                ${roleCheckboxes(permisos, role.permisos)}
              </fieldset>
              <div class="admin-perm-actions">
                <button class="button" type="submit">Guardar permisos</button>
                ${role.sistema ? '' : `<button class="button button-secondary" type="button" data-action="delete-role" data-role="${escapeHtml(role.name)}">Eliminar rol</button>`}
              </div>`}
        </form>`).join('')}
    </div>
    <div class="admin-block">
      <h4>Crear rol</h4>
      <form data-action="create-role">
        <label for="admin-new-role-name">Nombre del rol</label>
        <input type="text" id="admin-new-role-name" name="name" placeholder="Ej: moderador" required
          pattern="[A-Za-z0-9_\\-]{3,30}" title="3 a 30 caracteres: letras, números, guiones o guiones bajos">
        <fieldset class="admin-perm-grid">
          <legend class="sr-only">Permisos del rol nuevo</legend>
          ${roleCheckboxes(permisos, [])}
        </fieldset>
        <button class="button" type="submit">Crear rol</button>
      </form>
    </div>
  `;
}

/* ---------- Pestaña ---------- */

export async function renderRolesTab(section, currentUser) {
  section.innerHTML = `
    <div class="admin-roles-root">
    <div class="admin-subtabs" role="group" aria-label="Usuarios y roles">
      <button type="button" class="button" data-view="cuentas" aria-pressed="true">Cuentas</button>
      <button type="button" class="button button-secondary" data-view="roles" aria-pressed="false">Roles</button>
    </div>
    <div id="admin-roles-feedback" class="auth-form-alert auth-form-alert-hidden" role="status" aria-live="polite"></div>
    <div id="admin-temp-password" hidden></div>
    <div id="admin-roles-content"><p>Cargando cuentas y roles...</p></div>
    </div>
  `;
  // Los listeners van sobre un contenedor nuevo en cada render: sobre `section` se acumularían al reabrir la pestaña.
  const root = section.querySelector('.admin-roles-root');
  const feedback = section.querySelector('#admin-roles-feedback');
  const tempPasswordBox = section.querySelector('#admin-temp-password');
  const content = section.querySelector('#admin-roles-content');
  let state = null;
  // 'cuentas', 'roles' o el id de la cuenta abierta.
  let view = 'cuentas';
  let query = '';

  const setFeedback = (message, type = 'success') => {
    feedback.textContent = message;
    feedback.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
  };
  const clearFeedback = () => {
    feedback.className = 'auth-form-alert auth-form-alert-hidden';
    tempPasswordBox.hidden = true;
    tempPasswordBox.innerHTML = '';
  };

  const draw = () => {
    const onRoles = view === 'roles';
    section.querySelectorAll('.admin-subtabs [data-view]').forEach((button) => {
      const active = button.dataset.view === (onRoles ? 'roles' : 'cuentas');
      button.classList.toggle('button-secondary', !active);
      button.setAttribute('aria-pressed', String(active));
    });

    if (onRoles) {
      content.innerHTML = renderRoles(state);
    } else if (view === 'cuentas') {
      content.innerHTML = renderAccountList(state, currentUser, query);
    } else {
      const user = state.users.find((item) => item.id === view);
      if (!user) {
        view = 'cuentas';
        draw();
        return;
      }
      content.innerHTML = renderAccountDetail(state, user, currentUser);
    }
  };

  const go = (nextView) => {
    view = nextView;
    clearFeedback();
    draw();
    const heading = content.querySelector('h4');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  };

  const reload = async () => {
    state = await loadState();
    draw();
  };

  const findUsername = (userId) => state.users.find((user) => String(user.id) === String(userId))?.username || `#${userId}`;

  // Ejecuta una acción contra la API, recarga los datos y muestra el resultado.
  const run = async (action, successMessage) => {
    clearFeedback();
    try {
      const result = await action();
      await reload();
      setFeedback(typeof successMessage === 'function' ? successMessage(result) : successMessage);
      return result;
    } catch (error) {
      setFeedback(error.message, 'error');
      return null;
    }
  };

  root.addEventListener('click', (event) => {
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      go(viewButton.dataset.view);
      return;
    }
    const openButton = event.target.closest('[data-open-user]');
    if (openButton) {
      go(Number(openButton.dataset.openUser));
    }
  });

  content.addEventListener('submit', async (event) => {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    event.preventDefault();
    const { action, role, userId } = form.dataset;

    if (action === 'create-role') {
      const name = form.elements.name.value.trim().toLowerCase();
      await run(() => request('POST', '/roles', { name, permisos: checkedValues(form, 'permisos') }), `Rol "${name}" creado.`);
    } else if (action === 'save-role') {
      await run(() => request('PUT', `/roles/${encodeURIComponent(role)}`, { permisos: checkedValues(form, 'permisos') }),
        `Permisos del rol "${role}" actualizados.`);
    } else if (action === 'change-role') {
      const newRole = form.elements.role.value;
      await run(() => request('PUT', `/users/${userId}/role`, { role: newRole }),
        `${findUsername(userId)} ahora tiene el rol "${newRole}". Sus sesiones se cerraron.`);
    } else if (action === 'save-user-perms') {
      await run(() => request('PUT', `/users/${userId}/permisos`, { permisos: checkedValues(form, 'permisos') }),
        `Permisos de ${findUsername(userId)} actualizados.`);
    }
  });

  content.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.type === 'submit') return;
    const { action, role, userId } = button.dataset;
    const username = userId ? findUsername(userId) : '';

    if (action === 'delete-role') {
      if (!window.confirm(`¿Eliminar el rol "${role}"?`)) return;
      await run(() => request('DELETE', `/roles/${encodeURIComponent(role)}`), `Rol "${role}" eliminado.`);
    } else if (action === 'toggle-active') {
      const activate = button.dataset.active !== 'true';
      if (!activate && !window.confirm(`¿Desactivar a ${username}? No podrá iniciar sesión y se cerrarán sus sesiones.`)) return;
      await run(() => request('PUT', `/users/${userId}/status`, { activo: activate }),
        activate ? `${username} fue activado.` : `${username} fue desactivado.`);
    } else if (action === 'unlock') {
      await run(() => request('POST', `/users/${userId}/unlock`), `${username} fue desbloqueado.`);
    } else if (action === 'logout-all') {
      if (!window.confirm(`¿Cerrar todas las sesiones de ${username}?`)) return;
      await run(() => request('POST', `/users/${userId}/logout-all`), `Se cerraron las sesiones de ${username}.`);
    } else if (action === 'reset-password') {
      if (!window.confirm(`¿Restablecer la contraseña de ${username}? Su contraseña actual dejará de funcionar.`)) return;
      const result = await run(() => request('POST', `/users/${userId}/reset-password`),
        `Contraseña de ${username} restablecida.`);
      if (result) {
        tempPasswordBox.hidden = false;
        tempPasswordBox.className = 'admin-temp-password';
        tempPasswordBox.innerHTML = `
          <p>Contraseña temporal de <strong>${escapeHtml(username)}</strong>. Cópiala ahora: no se volverá a mostrar.
          Al entrar, el usuario deberá elegir una nueva.</p>
          <code>${escapeHtml(result.passwordTemporal)}</code>
        `;
      }
    }
  });

  content.addEventListener('input', (event) => {
    if (event.target.id !== 'admin-user-filter') return;
    query = event.target.value;
    const caret = event.target.selectionStart;
    draw();
    const input = content.querySelector('#admin-user-filter');
    input.focus();
    input.setSelectionRange(caret, caret);
  });

  try {
    await reload();
  } catch (error) {
    content.innerHTML = '';
    setFeedback(error.message, 'error');
  }
}
