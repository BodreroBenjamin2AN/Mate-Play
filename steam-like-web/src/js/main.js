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

function showLibrary() {
  setActiveNav('nav-library');
  const main = document.getElementById('main-content');
  if (!main) return;

  const acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  main.innerHTML = `
    <h2 class="section-title">Mi Biblioteca</h2>
    <div id="library-list" class="game-grid">
      ${acquired.length === 0 ? '<p>No tienes juegos en tu biblioteca.</p>' : acquired.map((game) => `
        <div class="game-card">
          <img src="assets/${game.image}" alt="${game.title}">
          <div class="game-title">${game.title}</div>
        </div>
      `).join('')}
    </div>
  `;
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

  const acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  main.innerHTML = `
    <h2 class="section-title">Workshop</h2>
    <div class="game-grid" id="workshop-game-list">
      ${acquired.length === 0 ? '<p>No tienes juegos para mods.</p>' : acquired.map((game) => `
        <div class="game-card workshop-game-card" data-game-id="${game.id}">
          <img src="assets/${game.image}" alt="${game.title}">
          <div class="game-title">${game.title}</div>
        </div>
      `).join('')}
    </div>
  `;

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
  const acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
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
          <button class="button buy-btn">Comprar</button>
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

  document.querySelector('.buy-btn').onclick = () => buyGame(game);
}

function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return `${'★'.repeat(full)}${half ? '½' : ''}${'☆'.repeat(empty)}`.replace(/\s+/g, '');
}

function getBalance() {
  return parseFloat(localStorage.getItem('userBalance') || '0');
}

function setBalance(amount) {
  localStorage.setItem('userBalance', amount.toFixed(2));
  updateBalanceUI();
}

function updateBalanceUI() {
  const balanceSpan = document.querySelector('.user-balance');
  if (balanceSpan) {
    balanceSpan.innerHTML = `$${getBalance().toLocaleString('es-AR', { minimumFractionDigits: 2 })} <span class="usd">ARS</span>`;
  }
}

function setupAddBalance() {
  const button = document.querySelector('.add-balance-btn-footer');
  if (!button) return;

  button.onclick = () => {
    const value = prompt('¿Cuánto saldo quieres agregar? (ARS)');
    const amount = parseFloat(value);
    if (!isNaN(amount) && amount > 0) {
      setBalance(getBalance() + amount);
      alert('Saldo agregado correctamente.');
    }
  };
}

function buyGame(game) {
  const balance = getBalance();
  const price = parseFloat(game.price);

  if (balance < price) {
    alert('Saldo insuficiente.');
    return;
  }

  setBalance(balance - price);

  const acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  if (!acquired.find((item) => item.id === game.id)) {
    acquired.push(game);
    localStorage.setItem('acquiredGames', JSON.stringify(acquired));
    alert('¡Juego comprado y agregado a tu biblioteca!');
  } else {
    alert('Ya tienes este juego en tu biblioteca.');
  }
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
});
