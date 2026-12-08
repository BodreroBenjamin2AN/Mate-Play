import { API_BASE, escapeHtml } from './api.js';
import { apiRequest, fetchWithAuth } from './auth.js';

const PAGE_SIZE = 25;

const RESULT_LABELS = { ok: 'OK', fallo: 'Fallo', denegado: 'Denegado' };

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' });
}

function describeTarget(entry) {
  if (!entry.objetivoTipo) return '';
  const name = entry.detalles?.usuario || entry.detalles?.titulo;
  return `${entry.objetivoTipo} ${entry.objetivoId ?? ''}${name ? ` (${name})` : ''}`;
}

function filtersToQuery(filters, page) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  if (page) {
    params.set('pagina', String(page));
    params.set('porPagina', String(PAGE_SIZE));
  }
  return params.toString();
}

function renderRows(items) {
  if (items.length === 0) {
    return '<tr><td colspan="7">No hay eventos con esos filtros.</td></tr>';
  }
  return items.map((entry) => `
    <tr class="audit-row is-${escapeHtml(entry.resultado)}">
      <td>${escapeHtml(formatDate(entry.fecha))}</td>
      <td>${escapeHtml(entry.actor ?? '(anónimo)')}</td>
      <td><code>${escapeHtml(entry.accion)}</code></td>
      <td>${escapeHtml(describeTarget(entry))}</td>
      <td><span class="admin-badge ${entry.resultado === 'ok' ? '' : entry.resultado === 'denegado' ? 'is-danger' : 'is-warning'}">${escapeHtml(RESULT_LABELS[entry.resultado] ?? entry.resultado)}</span></td>
      <td>${escapeHtml(entry.ip ?? '')}</td>
      <td><details><summary>Ver</summary><pre class="audit-details">${escapeHtml(JSON.stringify(entry.detalles, null, 2))}</pre></details></td>
    </tr>
  `).join('');
}

export async function renderAuditTab(section) {
  let acciones = [];
  try {
    ({ acciones } = await apiRequest('GET', '/admin/audit/acciones'));
  } catch (error) {
    section.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
    return;
  }

  section.innerHTML = `
    <div class="admin-block">
      <h4>Filtrar eventos</h4>
      <form id="audit-filter-form" class="audit-filters">
        <div>
          <label for="audit-desde">Desde</label>
          <input type="date" id="audit-desde" name="desde">
        </div>
        <div>
          <label for="audit-hasta">Hasta</label>
          <input type="date" id="audit-hasta" name="hasta">
        </div>
        <div>
          <label for="audit-usuario">Usuario</label>
          <input type="text" id="audit-usuario" name="usuario" placeholder="Ej: admin">
        </div>
        <div>
          <label for="audit-accion">Acción</label>
          <select id="audit-accion" name="accion">
            <option value="">Todas</option>
            ${acciones.map((accion) => `<option value="${escapeHtml(accion)}">${escapeHtml(accion)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label for="audit-resultado">Resultado</label>
          <select id="audit-resultado" name="resultado">
            <option value="">Todos</option>
            <option value="ok">OK</option>
            <option value="fallo">Fallo</option>
            <option value="denegado">Denegado</option>
          </select>
        </div>
        <div class="admin-perm-actions">
          <button class="button" type="submit">Filtrar</button>
          <button class="button button-secondary" type="button" id="audit-export">Exportar CSV</button>
          <button class="button button-secondary" type="button" id="audit-verify">Verificar integridad</button>
        </div>
      </form>
    </div>
    <div id="audit-feedback" class="auth-form-alert auth-form-alert-hidden" role="status" aria-live="polite"></div>
    <div class="admin-block">
      <p id="audit-summary" class="admin-hint"></p>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <caption class="sr-only">Eventos de auditoría</caption>
          <thead>
            <tr><th scope="col">Fecha</th><th scope="col">Usuario</th><th scope="col">Acción</th><th scope="col">Objetivo</th><th scope="col">Resultado</th><th scope="col">IP</th><th scope="col">Detalles</th></tr>
          </thead>
          <tbody id="audit-rows"><tr><td colspan="7">Cargando...</td></tr></tbody>
        </table>
      </div>
      <div class="admin-perm-actions">
        <button class="button button-secondary" type="button" id="audit-prev">Anterior</button>
        <button class="button button-secondary" type="button" id="audit-next">Siguiente</button>
      </div>
    </div>
  `;

  const form = section.querySelector('#audit-filter-form');
  const rows = section.querySelector('#audit-rows');
  const summary = section.querySelector('#audit-summary');
  const feedback = section.querySelector('#audit-feedback');
  const prev = section.querySelector('#audit-prev');
  const next = section.querySelector('#audit-next');
  let page = 1;

  const setFeedback = (message, type) => {
    feedback.textContent = message;
    feedback.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
  };
  const currentFilters = () => Object.fromEntries(new FormData(form).entries());

  const load = async () => {
    try {
      const data = await apiRequest('GET', `/admin/audit?${filtersToQuery(currentFilters(), page)}`);
      rows.innerHTML = renderRows(data.items);
      const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
      summary.textContent = `${data.total} evento(s). Página ${data.pagina} de ${pages}.`;
      prev.disabled = page <= 1;
      next.disabled = page >= pages;
    } catch (error) {
      setFeedback(error.message, 'error');
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    page = 1;
    load();
  });
  prev.addEventListener('click', () => { page -= 1; load(); });
  next.addEventListener('click', () => { page += 1; load(); });

  section.querySelector('#audit-verify').addEventListener('click', async () => {
    try {
      const result = await apiRequest('GET', '/admin/audit/verify');
      if (result.ok) {
        setFeedback(`Integridad verificada: los ${result.total} eventos están intactos.`, 'success');
      } else {
        setFeedback(`¡Atención! La cadena de auditoría está rota desde el evento #${result.rotoEn}: hubo una modificación o un borrado fuera de la aplicación.`, 'error');
      }
      load();
    } catch (error) {
      setFeedback(error.message, 'error');
    }
  });

  section.querySelector('#audit-export').addEventListener('click', async () => {
    try {
      const response = await fetchWithAuth(`${API_BASE}/admin/audit/export.csv?${filtersToQuery(currentFilters())}`, { method: 'GET' });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo exportar.');
      }
      const blob = await response.blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `auditoria-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Liberar la URL recién después de que el navegador empezó la descarga.
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      setFeedback(error.message, 'error');
    }
  });

  load();
}
