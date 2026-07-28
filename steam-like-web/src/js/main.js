// This file initializes the application, sets up event listeners, and manages the overall functionality of the web app.

import { generateReceipt } from './receipt.js';
import {
  bootstrapAcl,
  deleteRatingEntry,
  getStoreGames,
  hasPermission,
  initAdminPanel,
  trackModDownload,
  trackSale
} from './adminAcl.js';

let allGames = [];

function initStore() {
  // Logic to initialize the store
}

function initLibrary() {
  // Logic to initialize the library
}

function initRatings() {
  // Logic to initialize ratings
}

function initWorkshop() {
  // Logic to initialize the workshop
}

function setActiveNav(id) {
  document.querySelectorAll('.main-nav a').forEach((link) => link.classList.remove('active'));
  const activeNav = document.getElementById(id);
  if (activeNav) {
    activeNav.classList.add('active');
  }
}

function setupNavHandlers() {
  const storeNav = document.getElementById('nav-store');
  const libraryNav = document.getElementById('nav-library');
  const workshopNav = document.getElementById('nav-workshop');

  if (storeNav) {
    storeNav.addEventListener('click', (event) => {
      event.preventDefault();
      showStore();
    });
  }

  if (libraryNav) {
    libraryNav.addEventListener('click', (event) => {
      event.preventDefault();
      showLibrary();
    });
  }

  if (workshopNav) {
    workshopNav.addEventListener('click', (event) => {
      event.preventDefault();
      showWorkshop();
    });
  }
}

export function showStore() {
  setActiveNav('nav-store');
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <section class="store-section">
      <h2 class="section-title">Tienda</h2>
      <div class="card">Cargando juegos...</div>
    </section>
  `;

  showAllGames();
}

function getAcquiredGamesKey(user) {
  return `acquiredGames-${user.id}`;
}

function getAcquiredGamesForUser(user) {
  if (!user) return [];
  return JSON.parse(localStorage.getItem(getAcquiredGamesKey(user)) || '[]');
}

function saveAcquiredGamesForUser(user, acquiredGames) {
  if (!user) return;
  localStorage.setItem(getAcquiredGamesKey(user), JSON.stringify(acquiredGames));
}

function isGameOwnedByUser(user, game) {
  if (!user) return false;
  return getAcquiredGamesForUser(user).some((item) => String(item.id) === String(game.id));
}

function getStoredRatings() {
  return JSON.parse(localStorage.getItem('mateplay-game-ratings') || '{}');
}

function saveStoredRatings(ratings) {
  localStorage.setItem('mateplay-game-ratings', JSON.stringify(ratings));
}

function getUserRatingForContent(contentId, userId) {
  const ratings = getStoredRatings()[contentId] || [];
  const existing = ratings.find((entry) => String(entry.userId) === String(userId));
  return existing ? Number(existing.rating) : 0;
}

function getUserRatingForGame(gameId, userId) {
  return getUserRatingForContent(gameId, userId);
}

function getContentRatingSummary(contentId, baseAverage = 0, baseCount = 0) {
  const stored = getStoredRatings()[contentId] || [];
  const storedTotal = stored.reduce((sum, item) => sum + Number(item.rating), 0);
  const totalRatings = baseCount + stored.length;
  const totalScore = baseAverage * baseCount + storedTotal;
  return {
    average: totalRatings ? totalScore / totalRatings : 0,
    totalRatings,
    users: stored
  };
}

function getGameRatingSummary(gameId) {
  const game = allGames.find((item) => String(item.id) === String(gameId));
  return getContentRatingSummary(gameId, Number(game?.ratings?.average || 0), Number(game?.ratings?.totalRatings || 0));
}

function getUserNameById(userId) {
  const users = getUsers();
  const user = users.find((item) => String(item.id) === String(userId));
  return user ? user.username : `Usuario ${userId}`;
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

function submitContentRating(contentId, userId, rating) {
  const ratings = getStoredRatings();
  const contentRatings = ratings[contentId] || [];
  const existing = contentRatings.find((entry) => String(entry.userId) === String(userId));
  if (existing) {
    existing.rating = Number(rating);
    existing.date = new Date().toISOString();
  } else {
    contentRatings.push({ userId, rating: Number(rating), date: new Date().toISOString() });
  }
  ratings[contentId] = contentRatings;
  saveStoredRatings(ratings);
}

function renderRatingsListMarkup(contentId) {
  const loggedUser = getLoggedUser();
  const canDeleteRatings = hasPermission(loggedUser, 'borrar_resenas');
  const summary = getContentRatingSummary(contentId);
  if (summary.users.length === 0) {
    return '<p class="rating-empty">Sé el primero en valorar esto.</p>';
  }
  return summary.users
    .slice(-5)
    .reverse()
    .map((entry) => `
      <div class="rating-entry">
        <span>${escapeHtml(getUserNameById(entry.userId))}</span>
        <span>${renderStars(entry.rating)}</span>
        ${canDeleteRatings ? `<button class="button button-secondary delete-rating-button" data-content-id="${contentId}" data-user-id="${entry.userId}" data-date="${entry.date}">Borrar</button>` : ''}
      </div>
    `)
    .join('');
}

function setupRatingModerationHandlers(onRefresh) {
  document.querySelectorAll('.delete-rating-button').forEach((button) => {
    button.addEventListener('click', () => {
      const actor = getLoggedUser();
      if (!hasPermission(actor, 'borrar_resenas')) {
        alert('No tienes permiso para borrar reseñas.');
        return;
      }

      try {
        deleteRatingEntry(actor, {
          contentId: button.getAttribute('data-content-id'),
          userId: button.getAttribute('data-user-id'),
          date: button.getAttribute('data-date')
        });
        onRefresh();
      } catch (error) {
        alert(error.message || 'No se pudo borrar la reseña.');
      }
    });
  });
}

function showLibrary() {
  setActiveNav('nav-library');
  const main = document.getElementById('main-content');
  if (!main) return;

  const usuario = getLoggedUser();
  const acquired = usuario ? getAcquiredGamesForUser(usuario) : [];

  main.innerHTML = `
    <h2 class="section-title">Mi Biblioteca</h2>
    ${!usuario ? '<div class="card"><p>Debes iniciar sesión para ver tu biblioteca.</p><button class="button" id="btn-open-login">Iniciar sesión</button></div>' : ''}
    <div id="library-list" class="game-grid">
      ${usuario && acquired.length === 0 ? '<p>No tienes juegos en tu biblioteca.</p>' : ''}
      ${acquired.map((game) => {
        const rating = getGameRatingSummary(game.id);
        return `
        <div class="game-card">
          <img src="${resolveMediaSrc(game.image)}" alt="${game.title}">
          <div class="game-title">${game.title}</div>
          <div class="game-card-rating">${renderStars(rating.average)} <span class="rating-number">(${rating.totalRatings})</span></div>
          <button class="button" data-game-id="${game.id}" data-action="view-details">Ver detalles</button>
          <button class="button button-secondary remove-from-library" data-game-id="${game.id}">Eliminar</button>
        </div>
      `;
      }).join('')}
    </div>
  `;

  if (!usuario) {
    const loginBtn = document.getElementById('btn-open-login');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => redirectToLogin());
    }
    return;
  }

  document.querySelectorAll('.game-card button[data-action="view-details"]').forEach((button) => {
    button.addEventListener('click', () => {
      const gameId = button.getAttribute('data-game-id');
      const gameItem = allGames.find((item) => String(item.id) === String(gameId));
      if (gameItem) {
        renderGameDetail(gameItem);
      }
    });
  });

  document.querySelectorAll('.remove-from-library').forEach((button) => {
    button.addEventListener('click', () => {
      const gameId = button.getAttribute('data-game-id');
      removeGameFromLibrary(gameId);
    });
  });
}

function removeGameFromLibrary(gameId) {
  const usuario = getLoggedUser();
  if (!usuario) {
    alert('Debes iniciar sesión para eliminar juegos de tu biblioteca.');
    redirectToLogin();
    return;
  }

  const acquired = getAcquiredGamesForUser(usuario).filter((item) => String(item.id) !== String(gameId));
  saveAcquiredGamesForUser(usuario, acquired);
  alert('Juego eliminado de tu biblioteca.');
  showLibrary();
}

function showRatings() {
  setActiveNav('nav-ratings');
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <h2 class="section-title">Calificaciones</h2>
    <p>Próximamente.</p>
  `;
}

async function showWorkshop() {
  setActiveNav('nav-workshop');
  const main = document.getElementById('main-content');
  if (!main) return;

  const usuario = getLoggedUser();
  const acquired = usuario ? getAcquiredGamesForUser(usuario) : [];

  main.innerHTML = `
    <h2 class="section-title">Workshop</h2>
    ${!usuario ? '<div class="card"><p>Debes iniciar sesión para acceder a tus juegos y mods.</p><button class="button" id="btn-open-login-workshop">Iniciar sesión</button></div>' : ''}
    <div class="game-grid" id="workshop-game-list">
      ${usuario && acquired.length === 0 ? '<p>No tienes juegos para mods.</p>' : acquired.map((game) => `
        <div class="game-card workshop-game-card" data-game-id="${game.id}">
          <img src="${resolveMediaSrc(game.image)}" alt="${game.title}">
          <div class="game-title">${game.title}</div>
        </div>
      `).join('')}
    </div>
  `;

  if (!usuario) {
    const loginBtn = document.getElementById('btn-open-login-workshop');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => redirectToLogin());
    }
    return;
  }

  document.querySelectorAll('.workshop-game-card').forEach((card) => {
    card.addEventListener('click', async () => {
      const gameId = card.getAttribute('data-game-id');
      await showModsForGame(gameId);
    });
  });
}

async function showModsForGame(gameId) {
  const res = await fetch('assets/mods.json');
  const modsData = await res.json();
  const mods = modsData[gameId] || [];
  const usuario = getLoggedUser();
  const acquired = usuario ? getAcquiredGamesForUser(usuario) : [];
  const game = acquired.find((item) => item.id == gameId);

  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <h2 class="section-title">Workshop: ${game ? game.title : ''}</h2>
    <a href="#" class="back-to-workshop" style="color:var(--primary);margin-bottom:1rem;display:inline-block;">&larr; Volver a mis juegos</a>
    <div class="workshop-mod-list">
      ${mods.length === 0 ? '<p>No hay mods disponibles para este juego.</p>' : mods.map((mod) => {
        const summary = getContentRatingSummary(mod.id);
        return `
        <div class="workshop-mod-item">
          <img src="assets/${mod.image || 'mod-placeholder.jpg'}" class="workshop-mod-thumb" alt="${mod.title}">
          <div class="workshop-mod-info">
            <div class="workshop-mod-title">${mod.title}</div>
            <div class="workshop-mod-desc">${mod.description}</div>
            <div class="workshop-mod-tags">${mod.tags ? mod.tags.join(', ') : ''}</div>
            <div class="workshop-mod-size">${mod.size}</div>
            <div class="mod-rating-summary">${renderStars(summary.average)} <span class="rating-number">(${summary.totalRatings})</span></div>
            <form class="workshop-mod-form" data-mod-id="${mod.id}">
              <label>Valora este mod</label>
              <div class="mod-rating-row">
                <select class="mod-rating-value">
                  ${[1,2,3,4,5].map((n) => `
                    <option value="${n}" ${getUserRatingForContent(mod.id, usuario?.id) === n ? 'selected' : ''}>${n} estrella${n === 1 ? '' : 's'}</option>
                  `).join('')}
                </select>
                <button class="button button-secondary" type="submit">Valorar</button>
              </div>
            </form>
          </div>
          <button class="workshop-mod-download">Descargar</button>
        </div>
      `;
      }).join('')}
    </div>
  `;

  document.querySelector('.back-to-workshop').onclick = (event) => {
    event.preventDefault();
    showWorkshop();
  };

  document.querySelectorAll('.workshop-mod-download').forEach((button) => {
    button.onclick = () => {
      const card = button.closest('.workshop-mod-item');
      const title = card?.querySelector('.workshop-mod-title')?.textContent || 'Mod sin nombre';
      const modId = card?.querySelector('.workshop-mod-form')?.getAttribute('data-mod-id') || title;
      trackModDownload({ id: modId, title });
      alert('Descarga simulada del mod.');
    };
  });

  document.querySelectorAll('.workshop-mod-form').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const usuario = getLoggedUser();
      if (!usuario) {
        alert('Debes iniciar sesión para valorar mods.');
        redirectToLogin();
        return;
      }
      const modId = form.getAttribute('data-mod-id');
      const ratingValue = Number(form.querySelector('.mod-rating-value').value);
      submitContentRating(modId, usuario.id, ratingValue);
      showModsForGame(gameId);
    });
  });
}

function renderGameGrid(games) {
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <section class="game-grid-section">
      <h2 class="section-title">Tienda</h2>
      <div class="game-grid">
        ${games.map((game) => `
          <div class="game-card" data-game-id="${game.id}">
            <img src="${resolveMediaSrc(game.image)}" alt="${game.title}">
            <div class="game-info">
              <span class="discount">${game.discount || ''}</span>
              <span class="old-price">${game.oldPrice || ''}</span>
              <span class="new-price">AR$S ${game.price}</span>
            </div>
            <div class="game-title">${game.title}</div>
            <button class="button view-details" type="button" data-game-id="${game.id}">Ver detalles</button>
          </div>
        `).join('')}
      </div>
    </section>
  `;

  document.querySelectorAll('.game-card').forEach((card) => {
    card.addEventListener('click', () => {
      const gameId = card.getAttribute('data-game-id');
      const game = allGames.find((item) => item.id == gameId);
      if (game) {
        renderGameDetail(game);
      }
    });
  });

  document.querySelectorAll('.view-details').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const gameId = button.getAttribute('data-game-id');
      const game = allGames.find((item) => item.id == gameId);
      if (game) {
        renderGameDetail(game);
      }
    });
  });
}

async function showAllGames() {
  try {
    allGames = await getStoreGames();
    renderGameGrid(allGames);
  } catch (error) {
    console.error('No se pudieron cargar los juegos', error);
    const main = document.getElementById('main-content');
    if (main) {
      main.innerHTML = '<div class="card">No se pudieron cargar los juegos.</div>';
    }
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

function renderGameDetail(game) {
  const usuario = getLoggedUser();
  const main = document.getElementById('main-content');
  if (!main) return;

  const userRatingValue = usuario ? getUserRatingForGame(game.id, usuario.id) : 0;

  main.innerHTML = `
    <section class="game-detail-section">
      <div class="game-detail-header">
        <div>
          <a href="#" class="back-to-store">&larr; Volver a la tienda</a>
          <h1>${game.title}</h1>
        </div>
        <div class="game-detail-cover">
          <img src="${resolveMediaSrc(game.image)}" alt="${game.title}">
        </div>
      </div>
      <div class="game-detail-body">
        <div class="game-detail-media">
          <img class="main-screenshot" src="${resolveMediaSrc((game.screenshots && game.screenshots[0]) || game.image)}" alt="Screenshot">
          <div class="screenshot-thumbs">
            ${(game.screenshots || [game.image]).map((img, index) => `
              <img src="${resolveMediaSrc(img)}" class="screenshot-thumb" data-idx="${index}" alt="Screenshot ${index + 1}">
            `).join('')}
          </div>
        </div>
        <div class="game-detail-info">
          <div class="game-detail-desc">${game.description}</div>
          <div class="game-detail-prices">
            <span class="discount">${game.discount || ''}</span>
            <span class="old-price">${game.oldPrice || ''}</span>
            <span class="new-price">AR$S ${game.price}</span>
          </div>
          <div class="game-detail-rating">
            <span>Valoración:</span>
            ${renderStars(getGameRatingSummary(game.id).average)}
            <span class="rating-number">(${getGameRatingSummary(game.id).totalRatings} reseñas)</span>
          </div>
          ${usuario && isGameOwnedByUser(usuario, game) ? `
          <div class="rating-form-card">
            <h3>Tu valoración</h3>
            <form id="rating-form">
              <label for="rating-value">Puntaje</label>
              <select id="rating-value">
                ${[1,2,3,4,5].map((n) => `
                  <option value="${n}" ${userRatingValue === n ? 'selected' : ''}>${n} estrella${n === 1 ? '' : 's'}</option>
                `).join('')}
              </select>
              <button class="button" type="submit">Enviar valoración</button>
            </form>
          </div>
          ` : `<p class="rating-notice">Compra este juego para dejar tu valoración.</p>`}
          <div class="rating-list-section">
            <h3>Valoraciones recientes</h3>
            <div id="ratings-list" class="ratings-list">
              ${renderRatingsListMarkup(game.id)}
            </div>
          </div>
          <button class="button buy-btn" id="buy-game-button">Comprar</button>
        </div>
      </div>
    </section>
  `;

  document.querySelector('.back-to-store').addEventListener('click', (event) => {
    event.preventDefault();
    renderGameGrid(allGames);
  });

  document.querySelectorAll('.screenshot-thumb').forEach((thumb) => {
    thumb.addEventListener('click', () => {
      const idx = thumb.getAttribute('data-idx');
      const mainScreenshot = document.querySelector('.main-screenshot');
      if (mainScreenshot && game.screenshots && game.screenshots[idx]) {
        mainScreenshot.src = resolveMediaSrc(game.screenshots[idx]);
      }
    });
  });

  const buyButton = document.querySelector('.buy-btn');
  if (buyButton) {
    buyButton.onclick = () => requireLoginToBuy(game);
  }

  const ratingForm = document.getElementById('rating-form');
  if (ratingForm) {
    ratingForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const usuario = getLoggedUser();
      if (!usuario) {
        alert('Debes iniciar sesión para valorar el juego.');
        redirectToLogin();
        return;
      }
      const value = Number(document.getElementById('rating-value').value);
      submitContentRating(game.id, usuario.id, value);
      renderGameDetail(game);
    });
  }

  setupRatingModerationHandlers(() => renderGameDetail(game));
}

function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return `${'★'.repeat(full)}${half ? '½' : ''}${'☆'.repeat(empty)}`.replace(/\s+/g, '');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getUsers() {
  return JSON.parse(localStorage.getItem('mateplay-demo-users') || '[]');
}

function saveUsers(users) {
  localStorage.setItem('mateplay-demo-users', JSON.stringify(users));
}

function getLoggedUser() {
  return JSON.parse(localStorage.getItem('usuarioLogueado') || 'null');
}

function saveLoggedUser(user) {
  localStorage.setItem('usuarioLogueado', JSON.stringify(user));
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

function redirectToLogin() {
  window.dispatchEvent(new CustomEvent('openLoginModal'));
}

function setupAddBalance() {
  const button = document.getElementById('btn-add-saldo');
  if (!button) return;

  button.onclick = () => {
    const input = document.getElementById('balance-amount');
    if (!input) return;

    const amount = parseFloat(input.value);
    if (isNaN(amount) || amount <= 0) {
      alert('Ingresa un monto válido para agregar.');
      return;
    }

    const usuario = getLoggedUser();
    if (!usuario) {
      alert('Debes iniciar sesión para agregar saldo.');
      redirectToLogin();
      return;
    }

    usuario.saldo = Number((Number(usuario.saldo || 0) + amount).toFixed(2));
    saveLoggedUser(usuario);

    const users = getUsers();
    const index = users.findIndex((item) => item.id === usuario.id || item.email === usuario.email);
    if (index !== -1) {
      users[index] = usuario;
      saveUsers(users);
    }

    input.value = '';
    updateBalanceUI();
    alert('Saldo agregado correctamente.');
  };
}

function requireLoginToBuy(game) {
  const usuario = getLoggedUser();
  if (!usuario) {
    alert('Debes iniciar sesión para comprar en MatePlay');
    redirectToLogin();
    return;
  }
  buyGame(game);
}

function closeRecoveryModal() {
  const modal = document.getElementById('password-recovery-modal');
  if (modal) {
    modal.style.display = 'none';
  }
}

function recoverPassword() {
  const emailInput = document.getElementById('recovery-email');
  if (!emailInput) return;

  const email = String(emailInput.value || '').trim().toLowerCase();
  if (!email) {
    alert('Ingresa tu correo para recuperar la contraseña.');
    return;
  }

  const users = getUsers();
  const usuario = users.find((item) => String(item.email || '').toLowerCase() === email);
  if (!usuario) {
    alert('No existe ese correo en MatePlay.');
    return;
  }

  const nuevaClave = prompt('Ingresa tu nueva contraseña:');
  if (!nuevaClave) {
    alert('No se actualizó la contraseña.');
    return;
  }

  usuario.password = String(nuevaClave);
  saveUsers(users);

  const logged = getLoggedUser();
  if (logged && String(logged.email || '').toLowerCase() === String(usuario.email || '').toLowerCase()) {
    saveLoggedUser(usuario);
  }

  alert('Contraseña actualizada. Ahora puedes iniciar sesión con la nueva clave.');
  emailInput.value = '';
  closeRecoveryModal();
}

function buyGame(game) {
  const usuario = getLoggedUser();
  if (!usuario) {
    alert('Debes iniciar sesión para comprar en MatePlay');
    redirectToLogin();
    return;
  }

  const price = Number(game.price);
  if (usuario.saldo < price) {
    alert('Saldo insuficiente');
    return;
  }

  usuario.saldo = Number((usuario.saldo - price).toFixed(2));
  saveLoggedUser(usuario);

  const users = getUsers();
  const index = users.findIndex((item) => item.id === usuario.id || item.email === usuario.email);
  if (index !== -1) {
    users[index] = usuario;
    saveUsers(users);
  }

  updateBalanceUI();

  const acquired = getAcquiredGamesForUser(usuario);
  if (isGameOwnedByUser(usuario, game)) {
    alert('Ya tienes este juego en tu biblioteca.');
    return;
  }

  acquired.push(game);
  saveAcquiredGamesForUser(usuario, acquired);

  trackSale({
    userId: usuario.id,
    gameId: game.id,
    title: game.title,
    amount: price
  });

  const receiptData = {
    receiptId: `CMP-${Date.now()}`,
    referenceNumber: `REF-${Math.floor(Math.random() * 900000 + 100000)}`,
    issueDate: new Date(),
    gameTitle: game.title,
    gameId: game.id,
    gameDescription: game.description || '',
    price: price,
    paymentMethod: 'Saldo MatePlay',
  };

  generateReceipt(receiptData);
  alert('¡Compra exitosa!');
  renderGameDetail(game);
}

document.addEventListener('DOMContentLoaded', () => {
  console.log('Steam-like web app initialized.');

  bootstrapAcl();

  initStore();
  initLibrary();
  initRatings();
  initWorkshop();

  setupNavHandlers();
  updateBalanceUI();
  setupAddBalance();
  setupSearch();
  initAdminPanel({
    onStoreUpdated: async () => {
      allGames = await getStoreGames();
      showStore();
    }
  });
  showStore();

  const recoveryOpen = document.getElementById('btn-recover-password');
  const recoveryClose = document.getElementById('btn-close-recovery');
  if (recoveryOpen) {
    recoveryOpen.addEventListener('click', recoverPassword);
  }
  if (recoveryClose) {
    recoveryClose.addEventListener('click', closeRecoveryModal);
  }
});
