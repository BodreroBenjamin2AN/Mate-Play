// This file initializes the application, sets up event listeners, and manages the overall functionality of the web app.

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
      ${acquired.map((game) => `
        <div class="game-card">
          <img src="assets/${game.image}" alt="${game.title}">
          <div class="game-title">${game.title}</div>
          <button class="button button-secondary remove-from-library" data-game-id="${game.id}">Eliminar</button>
        </div>
      `).join('')}
    </div>
  `;

  if (!usuario) {
    const loginBtn = document.getElementById('btn-open-login');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => redirectToLogin());
    }
    return;
  }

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
          <img src="assets/${game.image}" alt="${game.title}">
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
      ${mods.length === 0 ? '<p>No hay mods disponibles para este juego.</p>' : mods.map((mod) => `
        <div class="workshop-mod-item">
          <img src="assets/${mod.image || 'mod-placeholder.jpg'}" class="workshop-mod-thumb" alt="${mod.title}">
          <div class="workshop-mod-info">
            <div class="workshop-mod-title">${mod.title}</div>
            <div class="workshop-mod-desc">${mod.description}</div>
            <div class="workshop-mod-tags">${mod.tags ? mod.tags.join(', ') : ''}</div>
            <div class="workshop-mod-size">${mod.size}</div>
          </div>
          <button class="workshop-mod-download">Descargar</button>
        </div>
      `).join('')}
    </div>
  `;

  document.querySelector('.back-to-workshop').onclick = (event) => {
    event.preventDefault();
    showWorkshop();
  };

  document.querySelectorAll('.workshop-mod-download').forEach((button) => {
    button.onclick = () => {
      alert('Descarga simulada del mod.');
    };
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
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-info">
              <span class="discount">${game.discount || ''}</span>
              <span class="old-price">${game.oldPrice || ''}</span>
              <span class="new-price">AR$S ${game.price}</span>
            </div>
            <div class="game-title">${game.title}</div>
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
}

async function showAllGames() {
  try {
    const response = await fetch('assets/games.json');
    allGames = await response.json();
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
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <section class="game-detail-section">
      <div class="game-detail-header">
        <div>
          <a href="#" class="back-to-store">&larr; Volver a la tienda</a>
          <h1>${game.title}</h1>
        </div>
        <div class="game-detail-cover">
          <img src="assets/${game.image}" alt="${game.title}">
        </div>
      </div>
      <div class="game-detail-body">
        <div class="game-detail-media">
          <img class="main-screenshot" src="assets/${(game.screenshots && game.screenshots[0]) || game.image}" alt="Screenshot">
          <div class="screenshot-thumbs">
            ${(game.screenshots || [game.image]).map((img, index) => `
              <img src="assets/${img}" class="screenshot-thumb" data-idx="${index}" alt="Screenshot ${index + 1}">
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
            ${renderStars(game.ratings?.average || 0)}
            <span class="rating-number">(${game.ratings?.totalRatings || 0} reseñas)</span>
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
        mainScreenshot.src = `assets/${game.screenshots[idx]}`;
      }
    });
  });

  const buyButton = document.querySelector('.buy-btn');
  if (buyButton) {
    buyButton.onclick = () => requireLoginToBuy(game);
  }
}

function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return `${'★'.repeat(full)}${half ? '½' : ''}${'☆'.repeat(empty)}`.replace(/\s+/g, '');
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
  alert('¡Compra exitosa!');
}

document.addEventListener('DOMContentLoaded', () => {
  console.log('Steam-like web app initialized.');

  initStore();
  initLibrary();
  initRatings();
  initWorkshop();

  setupNavHandlers();
  updateBalanceUI();
  setupAddBalance();
  setupSearch();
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
