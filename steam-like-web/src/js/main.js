// This file initializes the application, sets up event listeners, and manages the overall functionality of the web app.

document.addEventListener('DOMContentLoaded', () => {
    console.log('Steam-like web app initialized.');

    // Initialize the store
    initStore();

    // Initialize the library
    initLibrary();

    // Initialize ratings
    initRatings();

    // Initialize workshop
    initWorkshop();

    // Set up event listeners for navigation
    document.getElementById('nav-store').addEventListener('click', showStore);
    document.getElementById('nav-library').addEventListener('click', showLibrary);
    document.getElementById('nav-ratings').addEventListener('click', showRatings);
    document.getElementById('nav-workshop').addEventListener('click', showWorkshop);
});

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

function showStore() {
    // Logic to display the store
}

function showLibrary() {
    // Logic to display the library
}

function showRatings() {
    // Logic to display ratings
}

// ...existing code...

async function showWorkshop() {
  setActiveNav('nav-workshop');
  // Cargar juegos adquiridos
  let acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  document.getElementById('main-content').innerHTML = `
    <h2 class="section-title">Workshop</h2>
    <div class="game-grid" id="workshop-game-list">
      ${acquired.length === 0 ? '<p>No tienes juegos para mods.</p>' :
        acquired.map(game => `
          <div class="game-card workshop-game-card" data-game-id="${game.id}">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
    </div>
  `;

  // Evento click para cada juego adquirido
  document.querySelectorAll('.workshop-game-card').forEach(card => {
    card.addEventListener('click', async () => {
      const gameId = card.getAttribute('data-game-id');
      await showModsForGame(gameId);
    });
  });
}

async function showModsForGame(gameId) {
  // Cargar mods.json
  const res = await fetch('assets/mods.json');
  const modsData = await res.json();
  const mods = modsData[gameId] || [];
  // Buscar el juego
  let acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  const game = acquired.find(g => g.id == gameId);

  document.getElementById('main-content').innerHTML = `
    <h2 class="section-title">Workshop: ${game ? game.title : ''}</h2>
    <a href="#" class="back-to-workshop" style="color:var(--primary);margin-bottom:1rem;display:inline-block;">&larr; Volver a mis juegos</a>
    <div class="workshop-mod-list">
      ${mods.length === 0 ? '<p>No hay mods disponibles para este juego.</p>' :
        mods.map(mod => `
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

  // Volver a la lista de juegos
  document.querySelector('.back-to-workshop').onclick = (e) => {
    e.preventDefault();
    showWorkshop();
  };

  // Evento de descarga (simulado)
  document.querySelectorAll('.workshop-mod-download').forEach(btn => {
    btn.onclick = () => {
      alert('Descarga simulada del mod.');
    };
  });
}

// ...existing code...

// ...existing code...

// Simulación de juegos adquiridos (puedes reemplazar por tu lógica real)
const acquiredGames = JSON.parse(localStorage.getItem('acquiredGames') || '[]');

// Función para renderizar la tienda
function renderStore() {
  document.getElementById('main-content').innerHTML = '<h2 class="section-title">Tienda</h2><div id="store-list"></div>';
  // Aquí puedes llamar a tu función para mostrar los juegos de la tienda
}

// Función para renderizar la biblioteca
function renderLibrary() {
  let acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  document.getElementById('main-content').innerHTML = `
    <h2 class="section-title">Mi Biblioteca</h2>
    <div id="library-list" class="game-grid">
      ${acquired.length === 0 ? '<p>No tienes juegos en tu biblioteca.</p>' :
        acquired.map(game => `
          <div class="game-card">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
    </div>
  `;
}

// Ejemplo de renderizado de juegos adquiridos
function renderAcquiredGames() {
  const libraryList = document.getElementById('library-list');
  if (!acquiredGames.length) {
    libraryList.innerHTML = '<p>No tienes juegos en tu biblioteca.</p>';
    return;
  }
  libraryList.innerHTML = acquiredGames.map(game => `
    <div class="card">
      <h3>${game.title}</h3>
      <p>${game.description}</p>
    </div>
  `).join('');
}

// Navegación
document.addEventListener('DOMContentLoaded', () => {
  // Navegación principal
  document.getElementById('nav-store').addEventListener('click', (e) => {
    e.preventDefault();
    setActiveNav('nav-store');
    renderStore();
  });
  document.getElementById('nav-library').addEventListener('click', (e) => {
    e.preventDefault();
    setActiveNav('nav-library');
    renderLibrary();
  });
  // Puedes agregar más listeners para otras secciones

  // Render inicial
  renderStore();
  function renderStore() {
  document.getElementById('main-content').innerHTML = `
    <section class="store-section">
      <div class="carousel">
        <button class="carousel-arrow left">&#60;</button>
        <div class="carousel-track">
          <div class="carousel-item">
            <img src="assets/readyornot.jpg" alt="Ready or Not">
            <div class="carousel-info">
              <span class="discount">-50%</span>
              <span class="old-price">AR$S 49.853,50</span>
              <span class="new-price">AR$S 24.919,19</span>
            </div>
          </div>
          <div class="carousel-item">
            <img src="assets/Monster-Hunter-Wilds-anuncia-un-benchmark-de-PC-y-nuevos-requisitos-del-sistema.jpg" alt="Monster Hunter Wilds">
            <div class="carousel-info">
              <span class="discount">-30%</span>
              <span class="old-price">AR$S 79.321,51</span>
              <span class="new-price">AR$S 55.520,39</span>
            </div>
          </div>
          <div class="carousel-item">
            <img src="assets/runescape.jpg" alt="Runescape Dragonwilds">
            <div class="carousel-info">
              <span class="discount">-20%</span>
              <span class="old-price">AR$S 30.208,25</span>
              <span class="new-price">AR$S 24.163,61</span>
            </div>
          </div>
        </div>
        <button class="carousel-arrow right">&#62;</button>
      </div>
      <div class="featured-discounts">
        <div class="featured-header">
          <div>
            <h2>Grandes descuentos destacados</h2>
            <p>Grandes ofertas en algunos de los mejores juegos de todos los tiempos</p>
          </div>
          <button class="see-all-btn">Ver todo</button>
        </div>
        <div class="featured-list">
          <div class="featured-item">
            <img src="assets/elitedangerous.jpg" alt="Elite Dangerous">
            <div class="featured-info">
              <span class="discount">-90%</span>
              <span class="old-price">AR$S 15.852,17</span>
              <span class="new-price">AR$S 1.571,62</span>
            </div>
          </div>
          <div class="featured-item">
            <img src="assets/codevein.jpg" alt="Code Vein">
            <div class="featured-info">
              <span class="discount">-90%</span>
              <span class="old-price">AR$S 72.521,05</span>
              <span class="new-price">AR$S 7.238,50</span>
            </div>
          </div>
          <div class="featured-item">
            <img src="assets/sniperelite.jpg" alt="Sniper Elite 5">
            <div class="featured-info">
              <span class="discount">-90%</span>
              <span class="old-price">AR$S 75.543,39</span>
              <span class="new-price">AR$S 7.540,74</span>
            </div>
          </div>
          <div class="featured-item">
            <img src="assets/cyberpunk.jpg" alt="Sniper Elite 5">
            <div class="featured-info">
              <span class="discount">-90%</span>
              <span class="old-price">AR$S 25.543,39</span>
              <span class="new-price">AR$S 1.540,74</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}
});

function setActiveNav(id) {
  document.querySelectorAll('.main-nav a').forEach(a => a.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

async function renderGameGrid(games) {
  document.getElementById('main-content').innerHTML = `
    <section class="game-grid-section">
      <div class="game-grid">
        ${games.map(game => `
          <div class="game-card">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-info">
              <span class="discount">${game.discount}</span>
              <span class="old-price">${game.oldPrice}</span>
              <span class="new-price">${game.price}</span>
            </div>
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

// Ejemplo de uso (puedes llamarlo después de cargar los juegos o al buscar)
async function showAllGames() {
  const res = await fetch('assets/games.json');
  const games = await res.json();
  renderGameGrid(games);
}

let allGames = [];

// Cargar juegos al iniciar y mostrar el grid
async function showAllGames() {
  const res = await fetch('assets/games.json');
  allGames = await res.json();
  renderGameGrid(allGames);
}

// Renderiza el grid de juegos
function renderGameGrid(games) {
  document.getElementById('main-content').innerHTML = `
    <section class="game-grid-section">
      <div class="game-grid">
        ${games.map(game => `
          <div class="game-card">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-info">
              <span class="discount">${game.discount || ""}</span>
              <span class="old-price">${game.oldPrice || ""}</span>
              <span class="new-price">AR$S ${game.price}</span>
            </div>
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

// Evento para buscar en la tienda
function setupSearch() {
  const searchInput = document.querySelector('.search-section input');
  if (!searchInput) return;
  searchInput.addEventListener('input', (e) => {
    const value = e.target.value.toLowerCase();
    const filtered = allGames.filter(game =>
      game.title.toLowerCase().includes(value) ||
      game.description.toLowerCase().includes(value)
    );
    renderGameGrid(filtered);
  });
}

// Llama a esto cuando entres a la tienda
function showStore() {
  setActiveNav('nav-store');
  showAllGames().then(setupSearch);
}

// Inicializa la tienda al cargar
document.addEventListener('DOMContentLoaded', () => {
  showStore();
});

// ...existing code...

// Renderiza el grid de juegos con click para ver detalles
function renderGameGrid(games) {
  document.getElementById('main-content').innerHTML = `
    <section class="game-grid-section">
      <div class="game-grid">
        ${games.map(game => `
          <div class="game-card" data-game-id="${game.id}">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-info">
              <span class="discount">${game.discount || ""}</span>
              <span class="old-price">${game.oldPrice || ""}</span>
              <span class="new-price">AR$S ${game.price}</span>
            </div>
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `;

  // Agrega evento click a cada juego
  document.querySelectorAll('.game-card').forEach(card => {
    card.addEventListener('click', () => {
      const gameId = card.getAttribute('data-game-id');
      const game = allGames.find(g => g.id == gameId);
      if (game) renderGameDetail(game);
    });
  });
}

// Renderiza la ficha detallada del juego
function renderGameDetail(game) {
  document.getElementById('main-content').innerHTML = `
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
            ${(game.screenshots || [game.image]).map((img, i) => `
              <img src="assets/${img}" class="screenshot-thumb" data-idx="${i}" alt="Screenshot ${i+1}">
            `).join('')}
          </div>
        </div>
        <div class="game-detail-info">
          <div class="game-detail-desc">${game.description}</div>
          <div class="game-detail-prices">
            <span class="discount">${game.discount || ""}</span>
            <span class="old-price">${game.oldPrice || ""}</span>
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

  // Volver a la tienda
  document.querySelector('.back-to-store').addEventListener('click', (e) => {
    e.preventDefault();
    renderGameGrid(allGames);
    setupSearch();
  });

  // Cambiar screenshot principal al hacer click en miniatura
  document.querySelectorAll('.screenshot-thumb').forEach(thumb => {
    thumb.addEventListener('click', () => {
      const idx = thumb.getAttribute('data-idx');
      document.querySelector('.main-screenshot').src = `assets/${game.screenshots[idx]}`;
    });
  });
}

// Renderiza estrellas de valoración (simple)
function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return `
    ${'★'.repeat(full)}
    ${half ? '½' : ''}
    ${'☆'.repeat(empty)}
  `.replace(/\s+/g, '');
}

// --- SALDO Y COMPRA ---

// Inicializar saldo desde localStorage o valor por defecto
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
    balanceSpan.innerHTML = `$${getBalance().toLocaleString('es-AR', {minimumFractionDigits:2})} <span class="usd">ARS</span>`;
  }
}

// Botón para agregar saldo
function setupAddBalance() {
  const btn = document.querySelector('.add-balance-btn-footer');
  if (btn) {
    btn.onclick = () => {
      const monto = prompt('¿Cuánto saldo quieres agregar? (ARS)');
      const num = parseFloat(monto);
      if (!isNaN(num) && num > 0) {
        setBalance(getBalance() + num);
        alert('Saldo agregado correctamente.');
      }
    };
  }
}

// Comprar juego
function buyGame(game) {
  const balance = getBalance();
  const price = parseFloat(game.price);
  if (balance < price) {
    alert('Saldo insuficiente.');
    return;
  }
  // Descontar saldo
  setBalance(balance - price);

  // Guardar juego en la biblioteca
  let acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  if (!acquired.find(g => g.id === game.id)) {
    acquired.push(game);
    localStorage.setItem('acquiredGames', JSON.stringify(acquired));
    alert('¡Juego comprado y agregado a tu biblioteca!');
  } else {
    alert('Ya tienes este juego en tu biblioteca.');
  }
}

// Modifica el botón de compra en la ficha de juego
function renderGameDetail(game) {
  document.getElementById('main-content').innerHTML = `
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
            ${(game.screenshots || [game.image]).map((img, i) => `
              <img src="assets/${img}" class="screenshot-thumb" data-idx="${i}" alt="Screenshot ${i+1}">
            `).join('')}
          </div>
        </div>
        <div class="game-detail-info">
          <div class="game-detail-desc">${game.description}</div>
          <div class="game-detail-prices">
            <span class="discount">${game.discount || ""}</span>
            <span class="old-price">${game.oldPrice || ""}</span>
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

  document.querySelector('.back-to-store').addEventListener('click', (e) => {
    e.preventDefault();
    renderGameGrid(allGames);
    setupSearch();
  });

  document.querySelectorAll('.screenshot-thumb').forEach(thumb => {
    thumb.addEventListener('click', () => {
      const idx = thumb.getAttribute('data-idx');
      document.querySelector('.main-screenshot').src = `assets/${game.screenshots[idx]}`;
    });
  });

  // Botón de compra
  document.querySelector('.buy-btn').onclick = () => buyGame(game);
}

function renderLibrary() {
  let acquired = JSON.parse(localStorage.getItem('acquiredGames') || '[]');
  document.getElementById('main-content').innerHTML = `
    <h2 class="section-title">Mi Biblioteca</h2>
    <div id="library-list" class="game-grid">
      ${acquired.length === 0 ? '<p>No tienes juegos en tu biblioteca.</p>' :
        acquired.map(game => `
          <div class="game-card">
            <img src="assets/${game.image}" alt="${game.title}">
            <div class="game-title">${game.title}</div>
          </div>
        `).join('')}
    </div>
  `;
}
// ...existing code...
document.addEventListener('DOMContentLoaded', () => {
    updateBalanceUI();
    setupAddBalance();

    document.getElementById('nav-store').addEventListener('click', (e) => {
        e.preventDefault();
        setActiveNav('nav-store');
        showStore();
    });
    document.getElementById('nav-library').addEventListener('click', (e) => {
        e.preventDefault();
        setActiveNav('nav-library');
        showLibrary();
    });
    document.getElementById('nav-workshop').addEventListener('click', (e) => {
        e.preventDefault();
        setActiveNav('nav-workshop');
        showWorkshop();
    });

    // Render inicial
    showStore();
});
// ...existing code...