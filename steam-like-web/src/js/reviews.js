// Reseñas de juegos y mods: puntaje de 1 a 5 estrellas y comentario opcional.
import { escapeHtml } from './api.js';
import { apiRequest } from './auth.js';

export const MAX_COMMENT = 1000;

export function starsText(rating) {
  const value = Number(rating) || 0;
  const full = Math.floor(value);
  const half = value % 1 >= 0.5 ? 1 : 0;
  return `${'★'.repeat(full)}${half ? '½' : ''}${'☆'.repeat(5 - full - half)}`;
}

// Etiqueta al estilo Steam según el promedio. Con pocas reseñas no se califica.
export function reviewLabel(average, count) {
  if (!count) return { text: 'Sin reseñas', tone: 'is-neutral' };
  if (count < 3) return { text: 'Pocas reseñas', tone: 'is-neutral' };
  if (average >= 4.5) return { text: 'Muy positivas', tone: 'is-good' };
  if (average >= 3.75) return { text: 'Positivas', tone: 'is-good' };
  if (average >= 2.75) return { text: 'Variadas', tone: 'is-mixed' };
  if (average >= 1.75) return { text: 'Negativas', tone: 'is-bad' };
  return { text: 'Muy negativas', tone: 'is-bad' };
}

export function renderReviewSummary(resumen) {
  const label = reviewLabel(resumen.average, resumen.totalRatings);
  return `
    <div class="review-summary">
      <span class="review-label ${label.tone}">${escapeHtml(label.text)}</span>
      <span class="review-stars" aria-label="${Number(resumen.average || 0).toFixed(1)} de 5 estrellas">${starsText(resumen.average)}</span>
      <span class="rating-number">${Number(resumen.average || 0).toFixed(1)} · ${resumen.totalRatings} reseña${resumen.totalRatings === 1 ? '' : 's'}</span>
    </div>`;
}

export function renderReviewForm({ id, puntaje = 0, comentario = '' }) {
  const plural = (n) => `${n} estrella${n === 1 ? '' : 's'}`;
  return `
    <form class="review-form" id="${id}" novalidate>
      <h3>${puntaje ? 'Tu reseña' : 'Escribe una reseña'}</h3>
      <fieldset class="star-picker">
        <legend>Puntaje</legend>
        <div class="star-picker-options">
          ${[5, 4, 3, 2, 1].map((n) => `
            <input type="radio" id="${id}-star-${n}" name="puntaje" value="${n}" ${puntaje === n ? 'checked' : ''}>
            <label for="${id}-star-${n}" title="${plural(n)}"><span aria-hidden="true">★</span><span class="sr-only">${plural(n)}</span></label>
          `).join('')}
        </div>
      </fieldset>
      <label for="${id}-comment">Comentario (opcional)</label>
      <textarea id="${id}-comment" name="comentario" maxlength="${MAX_COMMENT}" rows="4"
        placeholder="Cuenta qué te pareció: lo bueno, lo malo y a quién se lo recomendarías.">${escapeHtml(comentario)}</textarea>
      <div class="review-form-footer">
        <span class="review-count" aria-live="polite"><span>${comentario.length}</span>/${MAX_COMMENT}</span>
        <button class="button" type="submit">${puntaje ? 'Actualizar reseña' : 'Publicar reseña'}</button>
      </div>
      <p class="review-form-error" role="alert" hidden></p>
    </form>`;
}

export function renderReviewList(recientes, { type, contentId, canDelete }) {
  if (recientes.length === 0) {
    return '<p class="rating-empty">Todavía no hay reseñas. ¡Sé el primero en opinar!</p>';
  }
  return `
    <ul class="review-list">
      ${recientes.map((entry) => `
        <li class="review-item">
          <div class="review-item-header">
            <span class="review-avatar" aria-hidden="true">${escapeHtml(entry.username.slice(0, 1).toUpperCase())}</span>
            <div class="review-item-meta">
              <strong>${escapeHtml(entry.username)}</strong>
              <span class="review-item-date">${escapeHtml(new Date(entry.fecha).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }))}</span>
            </div>
            <span class="review-stars" aria-label="${entry.puntaje} de 5 estrellas">${starsText(entry.puntaje)}</span>
          </div>
          ${entry.comentario ? `<p class="review-text">${escapeHtml(entry.comentario)}</p>` : ''}
          ${canDelete ? `<button class="button button-secondary button-small delete-rating-button" type="button"
            data-type="${escapeHtml(type)}" data-content-id="${escapeHtml(contentId)}" data-user-id="${entry.userId}">Borrar reseña</button>` : ''}
        </li>`).join('')}
    </ul>`;
}

// Conecta el formulario y los botones de borrar; `onChange` vuelve a dibujar la página.
export function bindReviews(root, { type, contentId, onChange }) {
  const form = root.querySelector('.review-form');
  if (form) {
    const textarea = form.querySelector('textarea');
    const counter = form.querySelector('.review-count span');
    const error = form.querySelector('.review-form-error');
    textarea.addEventListener('input', () => {
      counter.textContent = String(textarea.value.length);
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const checked = form.querySelector('input[name="puntaje"]:checked');
      if (!checked) {
        error.textContent = 'Elige de 1 a 5 estrellas.';
        error.hidden = false;
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await apiRequest('PUT', `/ratings/${type}/${encodeURIComponent(contentId)}`, {
          puntaje: Number(checked.value),
          comentario: textarea.value.trim()
        });
        onChange();
      } catch (requestError) {
        error.textContent = requestError.message;
        error.hidden = false;
        button.disabled = false;
      }
    });
  }

  root.querySelectorAll('.delete-rating-button').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('¿Borrar esta reseña?')) return;
      try {
        await apiRequest('DELETE', `/ratings/${button.dataset.type}/${encodeURIComponent(button.dataset.contentId)}/${button.dataset.userId}`);
        onChange();
      } catch (requestError) {
        alert(requestError.message);
      }
    });
  });
}
