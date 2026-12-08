import { escapeHtml } from './api.js';
import { apiRequest } from './auth.js';
import { renderAuditTab } from './auditPanel.js';
import { renderBackupsTab } from './backupsPanel.js';
import { renderRolesTab } from './rolesPanel.js';

const LOGGED_USER_KEY = 'usuarioLogueado';
const MAX_UPLOAD_BYTES = 1024 * 1024;

const PANEL_PERMISSIONS = Object.freeze([
  'ver_reportes',
  'gestionar_roles',
  'borrar_resenas',
  'agregar_juegos_tienda',
  'ver_auditoria',
  'gestionar_backups'
]);

function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem(LOGGED_USER_KEY) || 'null');
  } catch {
    return null;
  }
}

// Los permisos efectivos los calcula el servidor y llegan con la sesión. Esto sólo decide qué mostrar:
// cada acción vuelve a validarse en la API.
export function hasPermission(user, permission) {
  const permisos = Array.isArray(user?.permisos) ? user.permisos : [];
  return Boolean(permission) && (permisos.includes('*') || permisos.includes(permission));
}

export function canSeeAdminPanel(user) {
  return PANEL_PERMISSIONS.some((permission) => hasPermission(user, permission));
}

function formatCurrencyARS(amount) {
  return Number(amount || 0).toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS'
  });
}

function buildVerticalBarChart(items, {
  labelKey,
  valueKey,
  valueFormatter,
  emptyMessage,
  chartClass
}) {
  if (!Array.isArray(items) || items.length === 0) {
    return `<p class="dashboard-empty">${emptyMessage}</p>`;
  }

  const normalized = items.map((item) => ({
    label: String(item[labelKey] || 'Sin nombre'),
    value: Number(item[valueKey] || 0)
  }));

  const maxValue = Math.max(...normalized.map((item) => item.value), 1);
  const yMax = Math.ceil(maxValue * 1.12);
  const tickCount = 4;

  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
    const value = (yMax / tickCount) * (tickCount - index);
    return {
      value,
      y: 14 + (index * (210 / tickCount))
    };
  });

  const barsMarkup = normalized.map((item) => {
    const pct = yMax === 0 ? 0 : (item.value / yMax);
    const barHeight = Math.max(2, Math.round(pct * 210));

    return `
      <div class="dashboard-vbar-group">
        <div class="dashboard-vbar-value">${escapeHtml(valueFormatter(item.value))}</div>
        <div class="dashboard-vbar-track">
          <div class="dashboard-vbar-fill ${chartClass}" style="height:${barHeight}px"></div>
        </div>
        <div class="dashboard-vbar-label" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</div>
      </div>
    `;
  }).join('');

  const yAxisTicksMarkup = ticks.map((tick) => {
    return `
      <div class="dashboard-y-tick" style="top:${tick.y}px;">
        <span>${escapeHtml(valueFormatter(tick.value))}</span>
      </div>
    `;
  }).join('');

  return `
    <div class="dashboard-chart-shell">
      <div class="dashboard-y-axis">
        ${yAxisTicksMarkup}
      </div>
      <div class="dashboard-plot-area">
        <div class="dashboard-grid-lines">
          ${Array.from({ length: tickCount + 1 }, (_, index) => `
            <div class="dashboard-grid-line" style="top:${14 + (index * (210 / tickCount))}px"></div>
          `).join('')}
        </div>
        <div class="dashboard-vbars">
          ${barsMarkup}
        </div>
        <div class="dashboard-x-axis"></div>
      </div>
    </div>
  `;
}

export function initAdminPanel({ onStoreUpdated } = {}) {
  const panelToggle = document.getElementById('admin-panel-toggle');
  const panelBackdrop = document.getElementById('admin-panel-backdrop');
  const panelDropdown = document.getElementById('admin-panel-dropdown');
  const panelClose = document.getElementById('admin-panel-close');
  const usersRolesSection = document.getElementById('admin-users-roles-section');
  const storeSection = document.getElementById('admin-store-section');
  const reportsSection = document.getElementById('admin-reports-section');
  const auditSection = document.getElementById('admin-audit-section');
  const backupsSection = document.getElementById('admin-backups-section');

  if (!panelToggle || !panelBackdrop || !panelDropdown || !usersRolesSection || !storeSection || !reportsSection || !auditSection || !backupsSection) {
    return;
  }

  const closePanel = () => {
    panelBackdrop.classList.remove('is-open');
    panelBackdrop.style.display = 'none';
  };

  const openPanel = () => {
    panelBackdrop.style.display = 'grid';
    panelBackdrop.classList.add('is-open');
    const firstTab = visibleTabs()[0];
    if (firstTab) openTab(firstTab);
  };

  const renderStoreTab = async () => {
    const actor = getCurrentUser();
    if (!hasPermission(actor, 'agregar_juegos_tienda')) {
      storeSection.innerHTML = '<p>No tienes permiso para gestionar juegos.</p>';
      return;
    }

    storeSection.innerHTML = '<p>Cargando juegos...</p>';
    let currentGames;
    try {
      ({ games: currentGames } = await apiRequest('GET', '/games'));
    } catch (error) {
      storeSection.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
      return;
    }

    storeSection.innerHTML = `
      <div class="admin-block">
        <h4>Agregar juego a la tienda</h4>
        <form id="admin-add-game-form">
          <label for="admin-game-title">Título</label>
          <input type="text" id="admin-game-title" maxlength="120" required>
          <label for="admin-game-price">Precio (ARS)</label>
          <input type="number" step="0.01" min="0" id="admin-game-price" required>
          <label for="admin-game-image">Imagen: URL o archivo de assets (opcional)</label>
          <input type="text" id="admin-game-image">
          <label for="admin-game-image-file">O sube una imagen (PNG, JPG, GIF o WEBP, máximo 1 MB)</label>
          <input type="file" id="admin-game-image-file" accept="image/png,image/jpeg,image/gif,image/webp">
          <input type="hidden" id="admin-game-image-data">
          <label for="admin-game-description">Descripción</label>
          <textarea id="admin-game-description" maxlength="4000"></textarea>
          <button class="button" type="submit">Agregar juego</button>
        </form>
      </div>
      <div class="admin-block">
        <h4>Editar o quitar un juego</h4>
        <form id="admin-manage-game-form">
          <label for="admin-existing-game-id">Juego</label>
          <select id="admin-existing-game-id" required>
            <option value="">Selecciona un juego...</option>
            ${currentGames.map((game) => `<option value="${game.id}">${escapeHtml(game.title)}</option>`).join('')}
          </select>
          <label for="admin-edit-game-title">Título</label>
          <input type="text" id="admin-edit-game-title" maxlength="120">
          <label for="admin-edit-game-price">Precio (ARS)</label>
          <input type="number" step="0.01" min="0" id="admin-edit-game-price">
          <label for="admin-edit-game-image">Imagen: URL o archivo de assets</label>
          <input type="text" id="admin-edit-game-image">
          <label for="admin-edit-game-image-file">O sube una imagen nueva</label>
          <input type="file" id="admin-edit-game-image-file" accept="image/png,image/jpeg,image/gif,image/webp">
          <input type="hidden" id="admin-edit-game-image-data">
          <label for="admin-edit-game-description">Descripción</label>
          <textarea id="admin-edit-game-description" maxlength="4000"></textarea>
          <button class="button" type="submit">Guardar cambios</button>
          <button class="button button-secondary" type="button" id="admin-delete-game-button">Quitar de la tienda</button>
        </form>
      </div>
      <div id="admin-store-feedback" class="auth-form-alert auth-form-alert-hidden" role="status" aria-live="polite"></div>
    `;

    const feedback = document.getElementById('admin-store-feedback');
    const setFeedback = (message, type = 'success') => {
      feedback.textContent = message;
      feedback.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
    };

    const bindImageFileInput = (fileInputId, hiddenInputId) => {
      const fileInput = document.getElementById(fileInputId);
      const hiddenInput = document.getElementById(hiddenInputId);
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        hiddenInput.value = '';
        if (!file) return;
        if (file.size > MAX_UPLOAD_BYTES) {
          fileInput.value = '';
          setFeedback('La imagen supera 1 MB. Elige una más liviana.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          hiddenInput.value = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
    };

    bindImageFileInput('admin-game-image-file', 'admin-game-image-data');
    bindImageFileInput('admin-edit-game-image-file', 'admin-edit-game-image-data');

    // Recarga la pestaña con los datos nuevos y muestra el resultado en el aviso recién dibujado.
    const afterChange = async (message) => {
      if (typeof onStoreUpdated === 'function') onStoreUpdated();
      await renderStoreTab();
      const box = document.getElementById('admin-store-feedback');
      if (box) {
        box.textContent = message;
        box.className = 'auth-form-alert auth-form-alert-success auth-form-alert-visible';
      }
    };

    document.getElementById('admin-add-game-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const imageData = document.getElementById('admin-game-image-data').value;
      try {
        await apiRequest('POST', '/admin/games', {
          title: document.getElementById('admin-game-title').value,
          price: Number(document.getElementById('admin-game-price').value),
          image: imageData || document.getElementById('admin-game-image').value,
          description: document.getElementById('admin-game-description').value
        });
        await afterChange('Juego agregado a la tienda.');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    const existingGameSelect = document.getElementById('admin-existing-game-id');
    const editTitle = document.getElementById('admin-edit-game-title');
    const editPrice = document.getElementById('admin-edit-game-price');
    const editImage = document.getElementById('admin-edit-game-image');
    const editDescription = document.getElementById('admin-edit-game-description');
    const editImageData = document.getElementById('admin-edit-game-image-data');

    existingGameSelect.addEventListener('change', () => {
      const game = currentGames.find((item) => String(item.id) === existingGameSelect.value);
      if (!game) return;
      editTitle.value = game.title || '';
      editPrice.value = Number(game.price || 0);
      editImage.value = String(game.image || '').startsWith('data:') ? '' : String(game.image || '');
      editDescription.value = game.description || '';
      editImageData.value = '';
    });

    document.getElementById('admin-manage-game-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const gameId = existingGameSelect.value;
      if (!gameId) {
        setFeedback('Selecciona un juego para editar.', 'error');
        return;
      }
      const changes = {
        title: editTitle.value,
        price: Number(editPrice.value),
        description: editDescription.value
      };
      // Sin imagen nueva se conserva la actual (incluida una subida antes).
      const image = (editImageData.value || editImage.value).trim();
      if (image) changes.image = image;

      try {
        await apiRequest('PUT', `/admin/games/${gameId}`, changes);
        await afterChange('Juego actualizado correctamente.');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    document.getElementById('admin-delete-game-button').addEventListener('click', async () => {
      const gameId = existingGameSelect.value;
      if (!gameId) {
        setFeedback('Selecciona un juego para quitar.', 'error');
        return;
      }
      if (!window.confirm('¿Quitar este juego de la tienda? Quienes ya lo compraron lo conservan y las ventas siguen en los reportes.')) return;
      try {
        await apiRequest('DELETE', `/admin/games/${gameId}`);
        await afterChange('Juego quitado de la tienda.');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });
  };

  let dashboardDays = 7;

  const renderReportsTab = async () => {
    const actor = getCurrentUser();
    if (!hasPermission(actor, 'ver_reportes')) {
      reportsSection.innerHTML = '<p>No tienes permiso para ver el dashboard.</p>';
      return;
    }

    reportsSection.innerHTML = '<p>Cargando dashboard...</p>';
    let data;
    try {
      data = await apiRequest('GET', `/admin/dashboard?dias=${dashboardDays}`);
    } catch (error) {
      reportsSection.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
      return;
    }

    const weekly = data.periodo.agrupacion === 'semana';
    const shortDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
    const seriesLabel = (entry) => (weekly ? `${shortDate(entry.desde)}+` : shortDate(entry.dia));
    const toChart = (series) => series.map((entry) => ({ label: seriesLabel(entry), value: entry.valor }));

    // La variación viene calculada del servidor; acá sólo se decide cómo mostrarla.
    const variation = (value, { higherIsBetter = true } = {}) => {
      if (value === null || value === undefined) {
        return '<span class="dashboard-delta is-neutral">sin datos del período anterior</span>';
      }
      const good = value === 0 ? null : (value > 0) === higherIsBetter;
      const tone = good === null ? 'is-neutral' : good ? 'is-good' : 'is-bad';
      const sign = value > 0 ? '+' : '';
      return `<span class="dashboard-delta ${tone}">${sign}${value}% vs. período anterior</span>`;
    };

    const card = (title, value, extra = '') => `
      <article class="dashboard-metric-card">
        <h5>${escapeHtml(title)}</h5>
        <strong>${escapeHtml(String(value))}</strong>
        ${extra}
      </article>`;

    const chartBlock = (title, items, options) => `
      <div class="admin-block">
        <h4>${escapeHtml(title)}</h4>
        <div class="dashboard-chart-wrap">${buildVerticalBarChart(items, { labelKey: 'label', valueKey: 'value', ...options })}</div>
      </div>`;

    const { ventas, usuarios, seguridad } = data;
    const periodText = weekly ? `últimos ${data.periodo.dias} días, por semana` : `últimos ${data.periodo.dias} días`;

    const activityMarkup = data.actividadReciente === null ? '' : `
      <div class="admin-block">
        <h4>Actividad reciente</h4>
        ${data.actividadReciente.length === 0 ? '<p class="dashboard-empty">Sin actividad registrada.</p>' : `
        <ul class="dashboard-activity">
          ${data.actividadReciente.map((entry) => `
            <li>
              <time datetime="${new Date(entry.fecha).toISOString()}">${escapeHtml(new Date(entry.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }))}</time>
              <span>${escapeHtml(entry.actor ?? '(anónimo)')}</span>
              <code>${escapeHtml(entry.accion)}</code>
              <span class="admin-badge ${entry.resultado === 'ok' ? '' : entry.resultado === 'denegado' ? 'is-danger' : 'is-warning'}">${escapeHtml(entry.resultado)}</span>
            </li>`).join('')}
        </ul>`}
      </div>`;

    reportsSection.innerHTML = `
      <div class="dashboard-toolbar">
        <label for="dashboard-period">Período</label>
        <select id="dashboard-period">
          ${[7, 30, 90].map((days) => `<option value="${days}" ${days === data.periodo.dias ? 'selected' : ''}>Últimos ${days} días</option>`).join('')}
        </select>
        <button class="button button-secondary" type="button" id="dashboard-refresh">Actualizar</button>
      </div>

      <h4 class="dashboard-section-title">Ventas</h4>
      <div class="dashboard-metrics">
        ${card('Recaudación', formatCurrencyARS(ventas.recaudacion), variation(ventas.variacionRecaudacion))}
        ${card('Transacciones', ventas.transacciones, variation(ventas.variacionTransacciones))}
        ${card('Ticket promedio', formatCurrencyARS(ventas.ticketPromedio))}
        ${card('Recargas de saldo', formatCurrencyARS(ventas.recargas), variation(ventas.variacionRecargas))}
        ${card('Recaudación histórica', formatCurrencyARS(ventas.recaudacionHistorica), `<span class="dashboard-delta is-neutral">${ventas.transaccionesHistoricas} ${ventas.transaccionesHistoricas === 1 ? 'compra' : 'compras'} en total</span>`)}
        ${card('Juegos con ventas', `${data.catalogo.juegosConVentas} de ${data.catalogo.juegosActivos}`)}
      </div>

      <h4 class="dashboard-section-title">Usuarios</h4>
      <div class="dashboard-metrics">
        ${card('Usuarios', usuarios.total, `<span class="dashboard-delta is-neutral">${usuarios.activos} activos, ${usuarios.inactivos} desactivados</span>`)}
        ${card('Nuevos en el período', usuarios.nuevos, variation(usuarios.variacionNuevos))}
        ${card('Bloqueados ahora', usuarios.bloqueadosAhora)}
      </div>

      <h4 class="dashboard-section-title">Seguridad</h4>
      <div class="dashboard-metrics">
        ${card('Logins fallidos', seguridad.loginsFallidos, variation(seguridad.variacionLoginsFallidos, { higherIsBetter: false }))}
        ${card('Cuentas bloqueadas', seguridad.cuentasBloqueadas)}
        ${card('Accesos denegados', seguridad.accesosDenegados)}
        ${card('Sesiones robadas detectadas', seguridad.sesionesReutilizadas)}
      </div>

      ${chartBlock(`Recaudación (${periodText})`, toChart(ventas.serie), {
        valueFormatter: (value) => formatCurrencyARS(value), emptyMessage: 'Sin ventas.', chartClass: 'is-sales'
      })}
      ${chartBlock(`Logins fallidos (${periodText})`, toChart(seguridad.serieLoginsFallidos), {
        valueFormatter: (value) => String(Math.round(value)), emptyMessage: 'Sin datos.', chartClass: 'is-security'
      })}
      ${chartBlock('Juegos más vendidos del período', data.topJuegos.map((item) => ({ label: item.title, value: item.ventas })), {
        valueFormatter: (value) => `${Math.round(value)} ventas`, emptyMessage: 'Sin compras en el período.', chartClass: 'is-games'
      })}
      ${chartBlock('Mods más descargados del período', data.topMods.map((item) => ({ label: item.title, value: item.descargas })), {
        valueFormatter: (value) => `${Math.round(value)} descargas`, emptyMessage: 'Sin descargas en el período.', chartClass: 'is-mods'
      })}
      ${chartBlock('Usuarios por rol', usuarios.porRol.map((item) => ({ label: item.role, value: item.total })), {
        valueFormatter: (value) => String(Math.round(value)), emptyMessage: 'Sin usuarios.', chartClass: 'is-roles'
      })}
      ${activityMarkup}
    `;

    reportsSection.querySelector('#dashboard-period').addEventListener('change', (event) => {
      dashboardDays = Number(event.target.value);
      renderReportsTab();
    });
    reportsSection.querySelector('#dashboard-refresh').addEventListener('click', () => renderReportsTab());
  };

  const tabs = {
    'users-roles': { section: usersRolesSection, permission: 'gestionar_roles', render: () => renderRolesTab(usersRolesSection, getCurrentUser()) },
    store: { section: storeSection, permission: 'agregar_juegos_tienda', render: renderStoreTab },
    reports: { section: reportsSection, permission: 'ver_reportes', render: renderReportsTab },
    audit: { section: auditSection, permission: 'ver_auditoria', render: () => renderAuditTab(auditSection) },
    backups: { section: backupsSection, permission: 'gestionar_backups', render: () => renderBackupsTab(backupsSection) }
  };

  const visibleTabs = () => Object.keys(tabs).filter((name) => hasPermission(getCurrentUser(), tabs[name].permission));

  const openTab = (tabName) => {
    panelDropdown.querySelectorAll('[data-admin-tab]').forEach((tabButton) => {
      const active = tabButton.getAttribute('data-admin-tab') === tabName;
      tabButton.classList.toggle('active', active);
      // El estilo de "pestaña activa" es el botón principal; las demás quedan como secundarios.
      tabButton.classList.toggle('button-secondary', !active);
      tabButton.setAttribute('aria-selected', String(active));
    });

    Object.entries(tabs).forEach(([name, tab]) => {
      tab.section.style.display = name === tabName ? 'block' : 'none';
    });
    tabs[tabName]?.render();
  };

  const refreshVisibility = () => {
    const allowed = visibleTabs();
    panelDropdown.querySelectorAll('[data-admin-tab]').forEach((tabButton) => {
      tabButton.hidden = !allowed.includes(tabButton.getAttribute('data-admin-tab'));
    });

    const visible = canSeeAdminPanel(getCurrentUser()) && allowed.length > 0;
    panelToggle.style.display = visible ? 'inline-flex' : 'none';
    if (!visible) {
      closePanel();
    }
  };

  panelToggle.addEventListener('click', () => {
    const isOpen = panelBackdrop.classList.contains('is-open');
    if (isOpen) {
      closePanel();
      return;
    }
    openPanel();
  });

  panelClose?.addEventListener('click', closePanel);

  panelBackdrop.addEventListener('click', (event) => {
    if (event.target === panelBackdrop) {
      closePanel();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panelBackdrop.classList.contains('is-open')) {
      closePanel();
    }
  });

  panelDropdown.querySelectorAll('[data-admin-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      openTab(button.getAttribute('data-admin-tab'));
    });
  });

  window.addEventListener('mateplay:session-changed', refreshVisibility);

  refreshVisibility();
}
