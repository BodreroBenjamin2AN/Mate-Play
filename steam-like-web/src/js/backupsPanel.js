import { escapeHtml } from './api.js';
import { apiRequest } from './auth.js';

const REASON_LABELS = {
  manual: 'Manual',
  automatico: 'Automático',
  'pre-restauracion': 'Antes de restaurar',
  cli: 'Línea de comandos'
};

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' });
}

export async function renderBackupsTab(section) {
  section.innerHTML = '<p>Cargando backups...</p>';
  let data;
  try {
    data = await apiRequest('GET', '/admin/backups');
  } catch (error) {
    section.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
    return;
  }

  const { backups, pendiente, config } = data;
  const schedule = config.intervaloHoras
    ? `Backup automático cada ${config.intervaloHoras} h.`
    : 'Los backups automáticos están desactivados (BACKUP_INTERVAL_HOURS=0).';

  const pendingMarkup = pendiente ? `
    <div class="admin-block backup-pending" role="alert">
      <h4>Restauración programada</h4>
      <p>Se va a restaurar <code>${escapeHtml(pendiente.archivo)}</code> la próxima vez que se reinicie el servidor.
      Pedido por ${escapeHtml(pendiente.solicitadoPor?.username ?? 'desconocido')} el ${escapeHtml(formatDate(pendiente.fecha))}.
      Antes se guardó una copia del estado actual: <code>${escapeHtml(pendiente.backupPrevio)}</code>.</p>
      <button class="button button-secondary" type="button" id="backup-cancel">Cancelar restauración</button>
    </div>` : '';

  const rowsMarkup = backups.length === 0
    ? '<tr><td colspan="5">Todavía no hay backups.</td></tr>'
    : backups.map((backup) => `
      <tr>
        <td>${escapeHtml(formatDate(backup.fecha))}</td>
        <td>${escapeHtml(REASON_LABELS[backup.motivo] ?? backup.motivo)}</td>
        <td>${escapeHtml(formatBytes(backup.bytes))}</td>
        <td>${backup.firmaValida ? 'Válida' : '<span class="admin-badge is-danger">Inválida</span>'}</td>
        <td>
          <button class="button button-secondary" type="button" data-restore="${escapeHtml(backup.archivo)}"
            ${pendiente || !backup.firmaValida ? 'disabled' : ''}
            aria-label="Restaurar el backup del ${escapeHtml(formatDate(backup.fecha))}">Restaurar</button>
        </td>
      </tr>`).join('');

  section.innerHTML = `
    <div class="admin-block">
      <h4>Copias de seguridad</h4>
      <p class="admin-hint">${escapeHtml(schedule)} Se conservan los ${config.retencion} más recientes.
      Los archivos quedan en el servidor y no se descargan desde acá: contienen los datos de todos los usuarios.</p>
      <button class="button" type="button" id="backup-create">Crear backup ahora</button>
    </div>
    <div id="backup-feedback" class="auth-form-alert auth-form-alert-hidden" role="status" aria-live="polite"></div>
    ${pendingMarkup}
    <div class="admin-block">
      <div class="audit-table-wrap">
        <table class="audit-table">
          <caption class="sr-only">Backups disponibles</caption>
          <thead><tr><th scope="col">Fecha</th><th scope="col">Origen</th><th scope="col">Tamaño</th><th scope="col">Firma</th><th scope="col">Acción</th></tr></thead>
          <tbody>${rowsMarkup}</tbody>
        </table>
      </div>
    </div>
    <form id="backup-restore-form" class="admin-block backup-restore-form" hidden>
      <h4>Confirmar restauración</h4>
      <p>La base va a volver al estado de ese backup al reiniciar el servidor: se pierde todo lo que pasó después
      (compras, usuarios, cambios). Antes se guarda automáticamente una copia del estado actual.</p>
      <label for="backup-confirm">Escribe el nombre del backup para confirmar: <code id="backup-confirm-name"></code></label>
      <input type="text" id="backup-confirm" autocomplete="off" spellcheck="false" required>
      <div class="admin-perm-actions">
        <button class="button" type="submit">Programar restauración</button>
        <button class="button button-secondary" type="button" id="backup-restore-cancel">Volver</button>
      </div>
    </form>
  `;

  const feedback = section.querySelector('#backup-feedback');
  const setFeedback = (message, type) => {
    feedback.textContent = message;
    feedback.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
  };
  const reloadWith = async (message, type) => {
    await renderBackupsTab(section);
    const fresh = section.querySelector('#backup-feedback');
    fresh.textContent = message;
    fresh.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
  };

  section.querySelector('#backup-create').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
      const { backup } = await apiRequest('POST', '/admin/backups');
      await reloadWith(`Backup creado: ${backup.archivo}`, 'success');
    } catch (error) {
      setFeedback(error.message, 'error');
      event.currentTarget.disabled = false;
    }
  });

  section.querySelector('#backup-cancel')?.addEventListener('click', async () => {
    try {
      await apiRequest('DELETE', '/admin/backups/restauracion-pendiente');
      await reloadWith('Restauración cancelada.', 'success');
    } catch (error) {
      setFeedback(error.message, 'error');
    }
  });

  const form = section.querySelector('#backup-restore-form');
  const confirmInput = section.querySelector('#backup-confirm');
  let selected = null;

  section.querySelectorAll('[data-restore]').forEach((button) => {
    button.addEventListener('click', () => {
      selected = button.dataset.restore;
      section.querySelector('#backup-confirm-name').textContent = selected;
      confirmInput.value = '';
      form.hidden = false;
      confirmInput.focus();
    });
  });

  section.querySelector('#backup-restore-cancel').addEventListener('click', () => {
    form.hidden = true;
    selected = null;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (confirmInput.value.trim() !== selected) {
      setFeedback('El nombre no coincide con el backup elegido.', 'error');
      confirmInput.focus();
      return;
    }
    try {
      const result = await apiRequest('POST', `/admin/backups/${encodeURIComponent(selected)}/restaurar`, { confirmacion: selected });
      await reloadWith(result.aviso, 'success');
    } catch (error) {
      setFeedback(error.message, 'error');
    }
  });
}
