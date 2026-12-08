// Inicializa la aplicación: navegación, tienda, biblioteca, workshop y saldo. Los datos vienen de la API.

import { generateReceipt } from './receipt.js';
import { hasPermission, initAdminPanel } from './adminAcl.js';
import { escapeHtml } from './api.js';
import { apiRequest, updateSessionBalance } from './auth.js';
import { bindReviews, renderReviewForm, renderReviewList, renderReviewSummary, starsText } from './reviews.js';

let allGames = [];

function setActiveNav(id) {
  document.querySelectorAll('.main-nav a').forEach((link) => {
    link.classList.remove('active');
    link.removeAttribute('aria-current');
  });
  const activeNav = document.getElementById(id);
  if (activeNav) {
    activeNav.classList.add('active');
    activeNav.setAttribute('aria-current', 'page');
  }
}

function setupNavHandlers() {
  const handlers = {
    'nav-store': showStore,
    'nav-library': showLibrary,
    'nav-workshop': showWorkshop
  };
  Object.entries(handlers).forEach(([id, handler]) => {
    document.getElementById(id)?.addEventListener('click', (event) => {
      event.preventDefault();
      handler();
    });
  });

  // El logo y los enlaces del pie reutilizan la navegación principal.
  document.getElementById('brand-home')?.addEventListener('click', (event) => {
    event.preventDefault();
    showStore();
  });
  document.querySelectorAll('[data-go]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      handlers[link.dataset.go]?.();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

// Los precios anteriores del catálogo vienen escritos como "AR$S 40.000": se muestran como "AR$ 40.000".
function formatOldPrice(value) {
  return String(value || '').replace(/^AR\$S\s*/, 'AR$ ');
}

function getMain() {
  return document.getElementById('main-content');
}

function showError(message) {
  const main = getMain();
  if (main) {
    main.innerHTML = `<div class="card">${escapeHtml(message)}</div>`;
  }
}

export function showStore() {
  setActiveNav('nav-store');
  const main = getMain();
  if (!main) return;

  main.innerHTML = `
    <section class="store-section">
      <h2 class="section-title">Tienda</h2>
      <div class="card">Cargando juegos...</div>
    </section>
  `;

  showAllGames();
}

function getLoggedUser() {
  try {
    return JSON.parse(localStorage.getItem('usuarioLogueado') || 'null');
  } catch {
    return null;
  }
}

function resolveMediaSrc(resource) {
  const value = String(resource || '').trim();
  if (!value) return 'assets/matee.png';
  if (value.startsWith('data:') || value.startsWith('http://') || value.startsWith('https://') || value.startsWith('blob:')) {
    return value;
  }
  if (value.startsWith('assets/')) {
    return value;
  }
  return `assets/${value}`;
}

function formatPrice(price) {
  return Number(price || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function renderStars(rating) {
  return starsText(rating);
}

function redirectToLogin() {
  window.dispatchEvent(new CustomEvent('openLoginModal'));
}

function requireLogin(message) {
  if (getLoggedUser()) return true;
  alert(message);
  redirectToLogin();
  return false;
}

async function showLibrary() {
  setActiveNav('nav-library');
  const main = getMain();
  if (!main) return;

  if (!getLoggedUser()) {
    main.innerHTML = `
      <h2 class="section-title">Mi Biblioteca</h2>
      <div class="card"><p>Debes iniciar sesión para ver tu biblioteca.</p><button class="button" id="btn-open-login">Iniciar sesión</button></div>
    `;
    document.getElementById('btn-open-login')?.addEventListener('click', redirectToLogin);
    return;
  }

  main.innerHTML = '<h2 class="section-title">Mi Biblioteca</h2><div class="card">Cargando biblioteca...</div>';
  let games;
  try {
    ({ games } = await apiRequest('GET', '/me/library'));
  } catch (error) {
    showError(error.message);
    return;
  }

  main.innerHTML = `
    <h2 class="section-title">Mi Biblioteca</h2>
    <div id="library-list" class="library-list">
      ${games.length === 0 ? '<p>No tienes juegos en tu biblioteca.</p>' : ''}
      ${games.map((game) => `
        <article class="library-item" data-game-id="${game.id}">
          <img class="library-cover" src="${escapeHtml(resolveMediaSrc(game.image))}" alt="">
          <div class="library-info">
            <div class="library-heading">
              <h3 class="library-title">${escapeHtml(game.title)}</h3>
              <div class="game-card-rating">${renderStars(game.ratings.average)} <span class="rating-number">(${game.ratings.totalRatings})</span></div>
            </div>
            <section class="library-mods" aria-label="Mods agregados a ${escapeHtml(game.title)}">
              <h4>Mods agregados <span class="library-mods-count">${game.modsAgregados.length}</span></h4>
              ${game.modsAgregados.length === 0
                ? '<p class="library-mods-empty">Todavía no agregaste mods a este juego.</p>'
                : `<ul>${game.modsAgregados.map((mod) => `
                  <li class="library-mod">
                    <img src="${escapeHtml(resolveMediaSrc(mod.image))}" alt="">
                    <a href="#" class="library-mod-link" data-mod-id="${escapeHtml(mod.id)}">${escapeHtml(mod.title)}</a>
                    <span class="library-mod-version">v${escapeHtml(mod.version || '-')}</span>
                    <button class="library-mod-remove" type="button" data-mod-id="${escapeHtml(mod.id)}"
                      aria-label="Quitar ${escapeHtml(mod.title)} de ${escapeHtml(game.title)}" title="Quitar del juego">✕</button>
                  </li>`).join('')}</ul>`}
            </section>
            <div class="library-actions">
              <button class="button" data-game-id="${game.id}" data-action="view-details">Ver detalles</button>
              <button class="button button-secondary" data-game-id="${game.id}" data-action="workshop">Explorar workshop</button>
              <button class="button button-secondary remove-from-library" data-game-id="${game.id}">Eliminar</button>
            </div>
          </div>
        </article>
      `).join('')}
    </div>
  `;

  main.querySelectorAll('button[data-action="view-details"]').forEach((button) => {
    button.addEventListener('click', () => renderGameDetail(button.getAttribute('data-game-id')));
  });

  main.querySelectorAll('button[data-action="workshop"]').forEach((button) => {
    button.addEventListener('click', () => showModsForGame(button.getAttribute('data-game-id'), { from: 'workshop' }));
  });

  main.querySelectorAll('.library-mod-link').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showModDetail(link.dataset.modId);
    });
  });

  main.querySelectorAll('.library-mod-remove').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await apiRequest('DELETE', `/me/mods/${encodeURIComponent(button.dataset.modId)}`);
        showLibrary();
      } catch (error) {
        alert(error.message);
        button.disabled = false;
      }
    });
  });

  main.querySelectorAll('.remove-from-library').forEach((button) => {
    button.addEventListener('click', () => removeGameFromLibrary(button.getAttribute('data-game-id')));
  });
}

async function removeGameFromLibrary(gameId) {
  if (!window.confirm('¿Quitar este juego de tu biblioteca? Si vuelves a comprarlo no se te cobrará de nuevo.')) return;
  try {
    await apiRequest('DELETE', `/me/library/${encodeURIComponent(gameId)}`);
    showLibrary();
  } catch (error) {
    alert(error.message);
  }
}

const MOD_SORTS = {
  populares: { label: 'Más descargados', compare: (a, b) => b.descargas - a.descargas || b.ratings.average - a.ratings.average },
  valorados: { label: 'Mejor valorados', compare: (a, b) => b.ratings.average - a.ratings.average || b.ratings.totalRatings - a.ratings.totalRatings },
  recientes: { label: 'Actualizados recientemente', compare: (a, b) => String(b.updated).localeCompare(String(a.updated)) },
  nombre: { label: 'Nombre (A-Z)', compare: (a, b) => a.title.localeCompare(b.title, 'es') }
};

function formatModDate(isoDate) {
  if (!isoDate) return '';
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatCount(value) {
  return Number(value || 0).toLocaleString('es-AR');
}

function renderModCards(mods) {
  if (mods.length === 0) {
    return '<p>Ningún mod coincide con la búsqueda.</p>';
  }
  return mods.map((mod) => `
    <a href="#" class="mod-card${mod.agregado ? ' is-added' : ''}" data-mod-id="${escapeHtml(mod.id)}">
      <span class="mod-card-media">
        <img src="${escapeHtml(resolveMediaSrc(mod.image))}" alt="" loading="lazy">
        ${mod.agregado ? '<span class="mod-added-badge">✓ Agregado</span>' : ''}
      </span>
      <span class="mod-card-body">
        <span class="mod-card-title">${escapeHtml(mod.title)}</span>
        <span class="mod-card-author">por ${escapeHtml(mod.author || 'anónimo')}</span>
        <span class="mod-card-rating"><span aria-hidden="true">${renderStars(mod.ratings.average)}</span>
          <span class="rating-number">(${mod.ratings.totalRatings})</span></span>
        <span class="mod-card-stats">
          <span title="Descargas">⬇ ${formatCount(mod.descargas)}</span>
          <span title="Jugadores que lo agregaron">👥 ${formatCount(mod.suscriptores)}</span>
          <span>${escapeHtml(mod.size || '')}</span>
        </span>
      </span>
    </a>
  `).join('');
}

async function showWorkshop() {
  setActiveNav('nav-workshop');
  const main = getMain();
  if (!main) return;

  if (!getLoggedUser()) {
    main.innerHTML = `
      <h2 class="section-title">Workshop</h2>
      <div class="card"><p>Inicia sesión para ver los mods de los juegos de tu biblioteca. También puedes explorar los mods de cualquier juego desde su página en la tienda.</p><button class="button" id="btn-open-login-workshop">Iniciar sesión</button></div>
    `;
    document.getElementById('btn-open-login-workshop')?.addEventListener('click', redirectToLogin);
    return;
  }

  let games;
  try {
    ({ games } = await apiRequest('GET', '/me/library'));
  } catch (error) {
    showError(error.message);
    return;
  }

  main.innerHTML = `
    <h2 class="section-title">Workshop</h2>
    <p class="section-intro">Mods creados por la comunidad para los juegos de tu biblioteca.</p>
    <div class="game-grid" id="workshop-game-list">
      ${games.length === 0 ? '<p>Todavía no tienes juegos. Compra uno en la tienda para acceder a sus mods.</p>' : games.map((game) => `
        <div class="game-card workshop-game-card" data-game-id="${game.id}" role="link" tabindex="0" aria-label="Mods de ${escapeHtml(game.title)}">
          <img src="${escapeHtml(resolveMediaSrc(game.image))}" alt="">
          <div class="game-title">${escapeHtml(game.title)}</div>
          <div class="game-card-rating"><span class="workshop-card-cta">Ver mods →</span></div>
        </div>
      `).join('')}
    </div>
  `;

  main.querySelectorAll('.workshop-game-card').forEach((card) => {
    const open = () => showModsForGame(card.dataset.gameId, { from: 'workshop' });
    card.addEventListener('click', open);
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
}

// `from` recuerda de dónde se llegó, para que "volver" lleve al mismo lugar.
async function showModsForGame(gameId, { from = 'workshop' } = {}) {
  setActiveNav('nav-workshop');
  const main = getMain();
  if (!main) return;

  let data;
  try {
    data = await apiRequest('GET', `/games/${encodeURIComponent(gameId)}/mods`);
  } catch (error) {
    showError(error.message);
    return;
  }
  const { juego, loTengo, mods } = data;

  main.innerHTML = `
    <a href="#" class="back-link" id="mods-back">&larr; ${from === 'game' ? `Volver a ${escapeHtml(juego.title)}` : 'Volver al workshop'}</a>
    <section class="workshop-hero">
      <img src="${escapeHtml(resolveMediaSrc(juego.image))}" alt="">
      <div>
        <p class="workshop-hero-kicker">Workshop</p>
        <h2>${escapeHtml(juego.title)}</h2>
        <p class="workshop-hero-count">${mods.length} mod${mods.length === 1 ? '' : 's'} de la comunidad</p>
        ${loTengo ? '' : '<p class="workshop-hero-note">Compra el juego para descargar y reseñar sus mods. <a href="#" id="mods-go-game">Ver en la tienda</a></p>'}
      </div>
    </section>
    <div class="workshop-toolbar">
      <div>
        <label for="mod-search">Buscar mods</label>
        <input type="search" id="mod-search" placeholder="Nombre, etiqueta o autor">
      </div>
      <div>
        <label for="mod-sort">Ordenar por</label>
        <select id="mod-sort">
          ${Object.entries(MOD_SORTS).map(([value, sort]) => `<option value="${value}">${sort.label}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="mod-grid" id="mod-grid"></div>
  `;

  const grid = main.querySelector('#mod-grid');
  const search = main.querySelector('#mod-search');
  const sort = main.querySelector('#mod-sort');
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const visible = mods
      .filter((mod) => !query || [mod.title, mod.author, ...(mod.tags || [])].join(' ').toLowerCase().includes(query))
      .sort(MOD_SORTS[sort.value].compare);
    grid.innerHTML = renderModCards(visible);
  };
  search.addEventListener('input', draw);
  sort.addEventListener('change', draw);
  grid.addEventListener('click', (event) => {
    const card = event.target.closest('.mod-card');
    if (!card) return;
    event.preventDefault();
    showModDetail(card.dataset.modId, { from });
  });
  draw();

  main.querySelector('#mods-back').addEventListener('click', (event) => {
    event.preventDefault();
    if (from === 'game') renderGameDetail(juego.id);
    else showWorkshop();
  });
  main.querySelector('#mods-go-game')?.addEventListener('click', (event) => {
    event.preventDefault();
    renderGameDetail(juego.id);
  });
}

async function showModDetail(modId, { from = 'workshop' } = {}) {
  setActiveNav('nav-workshop');
  const main = getMain();
  if (!main) return;

  let data;
  try {
    data = await apiRequest('GET', `/mods/${encodeURIComponent(modId)}`);
  } catch (error) {
    showError(error.message);
    return;
  }
  const { mod, juego, resenas, loTengo } = data;
  const canDelete = hasPermission(getLoggedUser(), 'borrar_resenas');

  main.innerHTML = `
    <section class="game-detail-section mod-detail">
      <a href="#" class="back-link" id="mod-back">&larr; Mods de ${escapeHtml(juego.title)}</a>
      <p class="mod-detail-kicker">Mod para <a href="#" id="mod-game-link">${escapeHtml(juego.title)}</a></p>
      <h1 class="mod-detail-title">${escapeHtml(mod.title)}</h1>
      <div class="game-detail-body">
        <div class="game-detail-media">
          <img class="main-screenshot" src="${escapeHtml(resolveMediaSrc(mod.image))}" alt="Imagen del mod ${escapeHtml(mod.title)}">
        </div>
        <div class="game-detail-info">
          ${renderReviewSummary(resenas.resumen)}
          <p class="game-detail-desc">${escapeHtml(mod.description || '')}</p>
          <ul class="tag-list" aria-label="Etiquetas">${(mod.tags || []).map((tag) => `<li>${escapeHtml(tag)}</li>`).join('')}</ul>
          <dl class="mod-meta">
            <dt>Autor</dt><dd>${escapeHtml(mod.author || 'anónimo')}</dd>
            <dt>Versión</dt><dd>${escapeHtml(mod.version || '-')}</dd>
            <dt>Actualizado</dt><dd>${escapeHtml(formatModDate(mod.updated))}</dd>
            <dt>Tamaño</dt><dd>${escapeHtml(mod.size || '-')}</dd>
            <dt>Descargas</dt><dd id="mod-downloads">${formatCount(mod.descargas)}</dd>
            <dt>Agregado por</dt><dd id="mod-subscribers">${formatCount(mod.suscriptores)} jugador${mod.suscriptores === 1 ? '' : 'es'}</dd>
          </dl>
          ${loTengo
            ? `<button class="button buy-btn${mod.agregado ? ' is-added' : ''}" id="mod-toggle-button" type="button" aria-pressed="${mod.agregado}">
                ${mod.agregado ? '✓ Agregado al juego' : '+ Agregar al juego'}</button>`
            : `<p class="rating-notice">${getLoggedUser() ? 'Necesitas' : 'Inicia sesión y compra'} ${escapeHtml(juego.title)} para descargar y reseñar este mod.</p>
               <button class="button button-secondary" id="mod-buy-game" type="button">Ver ${escapeHtml(juego.title)} en la tienda</button>`}
          <p class="mod-download-status" id="mod-download-status" role="status" aria-live="polite"></p>
        </div>
      </div>
      <div class="reviews-section">
        <h2 class="reviews-title">Reseñas</h2>
        <div class="reviews-layout">
          ${loTengo ? renderReviewForm({ id: 'mod-review-form', puntaje: resenas.miPuntaje, comentario: resenas.miComentario }) : ''}
          <div class="reviews-list-wrap">
            ${renderReviewList(resenas.recientes, { type: 'mod', contentId: mod.id, canDelete })}
          </div>
        </div>
      </div>
    </section>
  `;

  main.querySelector('#mod-back').addEventListener('click', (event) => {
    event.preventDefault();
    showModsForGame(juego.id, { from });
  });
  const goGame = (event) => {
    event.preventDefault();
    renderGameDetail(juego.id);
  };
  main.querySelector('#mod-game-link').addEventListener('click', goGame);
  main.querySelector('#mod-buy-game')?.addEventListener('click', goGame);

  main.querySelector('#mod-toggle-button')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const status = main.querySelector('#mod-download-status');
    const adding = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    try {
      const result = await apiRequest(adding ? 'PUT' : 'DELETE', `/me/mods/${encodeURIComponent(mod.id)}`);
      if (result.descargas !== undefined) main.querySelector('#mod-downloads').textContent = formatCount(result.descargas);
      main.querySelector('#mod-subscribers').textContent = `${formatCount(result.suscriptores)} jugador${result.suscriptores === 1 ? '' : 'es'}`;
      button.setAttribute('aria-pressed', String(adding));
      button.classList.toggle('is-added', adding);
      button.textContent = adding ? '✓ Agregado al juego' : '+ Agregar al juego';
      status.textContent = adding
        ? `Listo: el mod quedó agregado a ${juego.title} en tu biblioteca.`
        : `Quitaste el mod de ${juego.title}.`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  bindReviews(main, { type: 'mod', contentId: mod.id, onChange: () => showModDetail(mod.id, { from }) });
}

function renderGameGrid(games) {
  const main = getMain();
  if (!main) return;

  main.innerHTML = `
    <section class="game-grid-section">
      <h2 class="section-title">Tienda</h2>
      <div class="game-grid">
        ${games.length === 0 ? '<p>No hay juegos que coincidan.</p>' : ''}
        ${games.map((game) => `
          <div class="game-card" data-game-id="${game.id}">
            <img src="${escapeHtml(resolveMediaSrc(game.image))}" alt="${escapeHtml(game.title)}">
            <div class="game-info">
              <span class="discount">${escapeHtml(game.discount || '')}</span>
              <span class="old-price">${escapeHtml(formatOldPrice(game.oldPrice))}</span>
              <span class="new-price">AR$ ${escapeHtml(formatPrice(game.price))}</span>
            </div>
            <div class="game-title">${escapeHtml(game.title)}</div>
            <button class="button view-details" type="button" data-game-id="${game.id}">Ver detalles</button>
          </div>
        `).join('')}
      </div>
    </section>
  `;

  main.querySelectorAll('.game-card').forEach((card) => {
    card.addEventListener('click', () => renderGameDetail(card.getAttribute('data-game-id')));
  });

  main.querySelectorAll('.view-details').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      renderGameDetail(button.getAttribute('data-game-id'));
    });
  });
}

async function showAllGames() {
  try {
    ({ games: allGames } = await apiRequest('GET', '/games'));
    renderGameGrid(allGames);
  } catch {
    showError('No se pudieron cargar los juegos. Verifica que el servidor esté iniciado.');
  }
}

function setupSearch() {
  const searchInput = document.querySelector('.search-section input');
  if (!searchInput) return;

  searchInput.addEventListener('input', (event) => {
    const value = event.target.value.toLowerCase();
    const filtered = allGames.filter((game) => {
      const title = (game.title || '').toLowerCase();
      const description = (game.description || '').toLowerCase();
      return title.includes(value) || description.includes(value);
    });

    renderGameGrid(filtered);
  });
}

async function renderGameDetail(gameId) {
  const main = getMain();
  if (!main) return;

  let detail;
  try {
    detail = await apiRequest('GET', `/games/${encodeURIComponent(gameId)}`);
  } catch (error) {
    showError(error.message);
    return;
  }

  const { game, resenas, loTengo, cantidadMods } = detail;
  const screenshots = game.screenshots.length > 0 ? game.screenshots : [game.image];

  main.innerHTML = `
    <section class="game-detail-section">
      <div class="game-detail-header">
        <div>
          <a href="#" class="back-to-store">&larr; Volver a la tienda</a>
          <h1>${escapeHtml(game.title)}</h1>
        </div>
        <div class="game-detail-cover">
          <img src="${escapeHtml(resolveMediaSrc(game.image))}" alt="${escapeHtml(game.title)}">
        </div>
      </div>
      <div class="game-detail-body">
        <div class="game-detail-media">
          <img class="main-screenshot" src="${escapeHtml(resolveMediaSrc(screenshots[0]))}" alt="Captura de ${escapeHtml(game.title)}">
          <div class="screenshot-thumbs">
            ${screenshots.map((img, index) => `
              <img src="${escapeHtml(resolveMediaSrc(img))}" class="screenshot-thumb" data-idx="${index}" alt="Captura ${index + 1}">
            `).join('')}
          </div>
        </div>
        <div class="game-detail-info">
          <div class="game-detail-desc">${escapeHtml(game.description || '')}</div>
          <div class="game-detail-prices">
            <span class="discount">${escapeHtml(game.discount || '')}</span>
            <span class="old-price">${escapeHtml(formatOldPrice(game.oldPrice))}</span>
            <span class="new-price">AR$ ${escapeHtml(formatPrice(game.price))}</span>
          </div>
          ${renderReviewSummary(resenas.resumen)}
          ${loTengo
            ? '<p class="rating-notice owned-notice">✔ Ya tienes este juego en tu biblioteca.</p>'
            : '<button class="button buy-btn" id="buy-game-button">Comprar</button>'}
          ${cantidadMods ? `<button class="button button-secondary" id="game-workshop-button" type="button">Mods del workshop (${cantidadMods})</button>` : ''}
        </div>
      </div>
      <div class="reviews-section">
        <h2 class="reviews-title">Reseñas</h2>
        <div class="reviews-layout">
          ${loTengo
            ? renderReviewForm({ id: 'game-review-form', puntaje: resenas.miPuntaje, comentario: resenas.miComentario })
            : '<p class="rating-notice">Compra este juego para dejar tu reseña.</p>'}
          <div class="reviews-list-wrap">
            ${renderReviewList(resenas.recientes, { type: 'juego', contentId: String(game.id), canDelete: hasPermission(getLoggedUser(), 'borrar_resenas') })}
          </div>
        </div>
      </div>
    </section>
  `;

  main.querySelector('.back-to-store').addEventListener('click', (event) => {
    event.preventDefault();
    renderGameGrid(allGames);
  });

  main.querySelectorAll('.screenshot-thumb').forEach((thumb) => {
    thumb.addEventListener('click', () => {
      const mainScreenshot = main.querySelector('.main-screenshot');
      const source = screenshots[Number(thumb.getAttribute('data-idx'))];
      if (mainScreenshot && source) {
        mainScreenshot.src = resolveMediaSrc(source);
      }
    });
  });

  document.getElementById('buy-game-button')?.addEventListener('click', () => buyGame(game));

  document.getElementById('game-workshop-button')?.addEventListener('click', () => showModsForGame(game.id, { from: 'game' }));

  bindReviews(main, { type: 'juego', contentId: String(game.id), onChange: () => renderGameDetail(game.id) });
}

function getBalance() {
  const user = getLoggedUser();
  return user ? Number(user.saldo || 0) : 0;
}

export function updateBalanceUI() {
  const balanceSpan = document.getElementById('user-balance');
  if (!balanceSpan) return;
  balanceSpan.textContent = `$${getBalance().toFixed(2)} ARS`;
}

function setupAddBalance() {
  const button = document.getElementById('btn-add-saldo');
  if (!button) return;

  button.addEventListener('click', async () => {
    const input = document.getElementById('balance-amount');
    if (!input) return;

    const amount = Number.parseFloat(input.value);
    if (Number.isNaN(amount) || amount <= 0) {
      alert('Ingresa un monto válido para agregar.');
      return;
    }
    if (!requireLogin('Debes iniciar sesión para agregar saldo.')) return;

    button.disabled = true;
    try {
      const { saldo } = await apiRequest('POST', '/me/wallet/deposit', { monto: Math.round(amount * 100) / 100 });
      updateSessionBalance(saldo);
      input.value = '';
      alert('Saldo agregado correctamente.');
    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

async function buyGame(game) {
  if (!requireLogin('Debes iniciar sesión para comprar en MatePlay')) return;

  const button = document.getElementById('buy-game-button');
  if (button) button.disabled = true;
  try {
    const result = await apiRequest('POST', '/purchases', { gameId: game.id });
    updateSessionBalance(result.saldo);
    if (result.restaurado) {
      alert('Ya habías comprado este juego: volvió a tu biblioteca sin costo.');
    } else {
      generateReceipt({ ...result.comprobante, issueDate: new Date(result.comprobante.issueDate) });
      alert('¡Compra exitosa!');
    }
    renderGameDetail(game.id);
  } catch (error) {
    alert(error.message);
    if (button) button.disabled = false;
  }
}

function closeRecoveryModal() {
  const modal = document.getElementById('password-recovery-modal');
  if (modal) {
    modal.style.display = 'none';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupNavHandlers();
  updateBalanceUI();
  setupAddBalance();
  setupSearch();
  initAdminPanel({
    onStoreUpdated: () => showStore()
  });
  showStore();

  document.getElementById('btn-close-recovery')?.addEventListener('click', closeRecoveryModal);
});
