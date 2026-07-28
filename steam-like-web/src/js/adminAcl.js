const STORAGE_KEYS = {
  USERS: 'mateplay-demo-users',
  LOGGED_USER: 'usuarioLogueado',
  ROLES: 'mateplay-roles',
  STORE_GAMES: 'mateplay-store-games',
  SALES: 'mateplay-sales',
  RATINGS: 'mateplay-game-ratings',
  MOD_DOWNLOADS: 'mateplay-mod-downloads'
};

export const DEFAULT_ROLES = Object.freeze({
  CLIENTE: 'cliente',
  ADMINISTRADOR: 'administrador'
});

const ADMIN_PERMISSIONS = Object.freeze(['*']);

const BASE_PERMISSIONS = Object.freeze([
  'ver_reportes',
  'gestionar_roles',
  'borrar_resenas',
  'agregar_juegos_tienda'
]);

const PERMISSION_LABELS = Object.freeze({
  ver_reportes: 'Ver reportes',
  gestionar_roles: 'Gestionar roles',
  borrar_resenas: 'Borrar reseñas',
  agregar_juegos_tienda: 'Agregar juegos a tienda'
});

function safeParse(jsonValue, fallback) {
  try {
    return JSON.parse(jsonValue ?? '');
  } catch {
    return fallback;
  }
}

function uniqueStrings(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim())
    .filter(Boolean))];
}

function normalizeRoleName(roleName) {
  return String(roleName || '').trim().toLowerCase();
}

function buildDefaultRolesMap() {
  return {
    [DEFAULT_ROLES.CLIENTE]: {
      name: DEFAULT_ROLES.CLIENTE,
      permisos: []
    },
    [DEFAULT_ROLES.ADMINISTRADOR]: {
      name: DEFAULT_ROLES.ADMINISTRADOR,
      permisos: [...ADMIN_PERMISSIONS]
    }
  };
}

function readUsers() {
  const users = safeParse(localStorage.getItem(STORAGE_KEYS.USERS), []);
  return Array.isArray(users) ? users : [];
}

function writeUsers(users) {
  localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
}

function readLoggedUser() {
  return safeParse(localStorage.getItem(STORAGE_KEYS.LOGGED_USER), null);
}

function writeLoggedUser(user) {
  localStorage.setItem(STORAGE_KEYS.LOGGED_USER, JSON.stringify(user));
}

function readRolesMap() {
  const roles = safeParse(localStorage.getItem(STORAGE_KEYS.ROLES), null);
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) {
    return buildDefaultRolesMap();
  }

  const normalizedRoles = {};
  Object.entries(roles).forEach(([rawRoleName, roleData]) => {
    const roleName = normalizeRoleName(rawRoleName || roleData?.name);
    if (!roleName) return;

    normalizedRoles[roleName] = {
      name: roleName,
      permisos: roleName === DEFAULT_ROLES.ADMINISTRADOR
        ? [...ADMIN_PERMISSIONS]
        : uniqueStrings(roleData?.permisos)
    };
  });

  if (!normalizedRoles[DEFAULT_ROLES.CLIENTE]) {
    normalizedRoles[DEFAULT_ROLES.CLIENTE] = { name: DEFAULT_ROLES.CLIENTE, permisos: [] };
  }
  normalizedRoles[DEFAULT_ROLES.ADMINISTRADOR] = {
    name: DEFAULT_ROLES.ADMINISTRADOR,
    permisos: [...ADMIN_PERMISSIONS]
  };

  return normalizedRoles;
}

function writeRolesMap(rolesMap) {
  localStorage.setItem(STORAGE_KEYS.ROLES, JSON.stringify(rolesMap));
}

export function getRoles() {
  return Object.values(readRolesMap());
}

export function normalizeUserAcl(user) {
  const rolesMap = readRolesMap();
  const requestedRole = normalizeRoleName(user?.role);
  const role = rolesMap[requestedRole] ? requestedRole : DEFAULT_ROLES.CLIENTE;

  return {
    ...user,
    role,
    permisos: role === DEFAULT_ROLES.ADMINISTRADOR
      ? [...ADMIN_PERMISSIONS]
      : uniqueStrings(user?.permisos)
  };
}

export function bootstrapAcl() {
  const rolesMap = readRolesMap();
  writeRolesMap(rolesMap);

  const users = readUsers();
  const normalizedUsers = users.map((user) => normalizeUserAcl(user));

  const loggedUser = readLoggedUser();
  let normalizedLoggedUser = loggedUser ? normalizeUserAcl(loggedUser) : null;

  const hasAdministrator = normalizedUsers.some((user) => user.role === DEFAULT_ROLES.ADMINISTRADOR);
  if (!hasAdministrator) {
    if (normalizedLoggedUser) {
      normalizedLoggedUser = {
        ...normalizedLoggedUser,
        role: DEFAULT_ROLES.ADMINISTRADOR,
        permisos: [...ADMIN_PERMISSIONS]
      };

      const loggedUserIndex = normalizedUsers.findIndex((user) => String(user.id) === String(normalizedLoggedUser.id));
      if (loggedUserIndex >= 0) {
        normalizedUsers[loggedUserIndex] = {
          ...normalizedUsers[loggedUserIndex],
          role: DEFAULT_ROLES.ADMINISTRADOR,
          permisos: [...ADMIN_PERMISSIONS]
        };
      } else {
        normalizedUsers.push(normalizedLoggedUser);
      }
    } else if (normalizedUsers.length > 0) {
      normalizedUsers[0] = {
        ...normalizedUsers[0],
        role: DEFAULT_ROLES.ADMINISTRADOR,
        permisos: [...ADMIN_PERMISSIONS]
      };
    }
  }

  writeUsers(normalizedUsers);

  if (normalizedLoggedUser) {
    writeLoggedUser(normalizedLoggedUser);
  }
}

export function hasPermission(user, permission) {
  if (!user || !permission) return false;

  const normalizedUser = normalizeUserAcl(user);
  if (normalizedUser.role === DEFAULT_ROLES.ADMINISTRADOR) return true;
  if (normalizedUser.permisos.includes('*') || normalizedUser.permisos.includes(permission)) return true;

  const rolesMap = readRolesMap();
  const rolePermissions = rolesMap[normalizedUser.role]?.permisos || [];
  return rolePermissions.includes('*') || rolePermissions.includes(permission);
}

export function tienePermiso(usuario, permiso) {
  return hasPermission(usuario, permiso);
}

export function canSeeAdminPanel(user) {
  return BASE_PERMISSIONS.some((permission) => hasPermission(user, permission));
}

function assertPermission(user, permission, errorMessage) {
  if (!hasPermission(user, permission)) {
    throw new Error(errorMessage);
  }
}

export function createCustomRole(actorUser, roleName, permissions = []) {
  assertPermission(actorUser, 'gestionar_roles', 'No tienes permiso para crear roles.');

  const normalizedRoleName = normalizeRoleName(roleName);
  if (!normalizedRoleName) {
    throw new Error('Nombre de rol inválido.');
  }

  const rolesMap = readRolesMap();
  if (rolesMap[normalizedRoleName]) {
    throw new Error('Ese rol ya existe.');
  }

  rolesMap[normalizedRoleName] = {
    name: normalizedRoleName,
    permisos: uniqueStrings(permissions)
  };

  writeRolesMap(rolesMap);
  return rolesMap[normalizedRoleName];
}

export function setRolePermissions(actorUser, roleName, permissions = []) {
  assertPermission(actorUser, 'gestionar_roles', 'No tienes permiso para editar permisos de roles.');

  const normalizedRoleName = normalizeRoleName(roleName);
  const rolesMap = readRolesMap();
  if (!rolesMap[normalizedRoleName]) {
    throw new Error('El rol no existe.');
  }
  if (normalizedRoleName === DEFAULT_ROLES.ADMINISTRADOR) {
    throw new Error('No se puede modificar el rol administrador por seguridad.');
  }

  rolesMap[normalizedRoleName].permisos = uniqueStrings(permissions);
  writeRolesMap(rolesMap);

  return rolesMap[normalizedRoleName];
}

export function updateUserRole(actorUser, userId, newRole) {
  assertPermission(actorUser, 'gestionar_roles', 'No tienes permiso para cambiar roles.');

  const normalizedRoleName = normalizeRoleName(newRole);
  const rolesMap = readRolesMap();
  if (!rolesMap[normalizedRoleName]) {
    throw new Error('Rol de destino inexistente.');
  }

  const users = readUsers();
  const index = users.findIndex((user) => String(user.id) === String(userId));
  if (index < 0) {
    throw new Error('Usuario no encontrado.');
  }

  users[index] = normalizeUserAcl({
    ...users[index],
    role: normalizedRoleName
  });

  writeUsers(users);

  const loggedUser = readLoggedUser();
  if (loggedUser && String(loggedUser.id) === String(userId)) {
    writeLoggedUser(users[index]);
  }

  return users[index];
}

export function setUserPermissions(actorUser, userId, permissions = []) {
  assertPermission(actorUser, 'gestionar_roles', 'No tienes permiso para editar permisos de usuarios.');

  const users = readUsers();
  const index = users.findIndex((user) => String(user.id) === String(userId));
  if (index < 0) {
    throw new Error('Usuario no encontrado.');
  }

  users[index] = normalizeUserAcl({
    ...users[index],
    permisos: uniqueStrings(permissions)
  });

  writeUsers(users);

  const loggedUser = readLoggedUser();
  if (loggedUser && String(loggedUser.id) === String(userId)) {
    writeLoggedUser(users[index]);
  }

  return users[index];
}

function readStoreGamesRaw() {
  const games = safeParse(localStorage.getItem(STORAGE_KEYS.STORE_GAMES), []);
  return Array.isArray(games) ? games : [];
}

function writeStoreGames(games) {
  localStorage.setItem(STORAGE_KEYS.STORE_GAMES, JSON.stringify(games));
}

function isMediaPath(value) {
  const raw = String(value || '').trim();
  return raw.startsWith('data:') || raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('blob:');
}

function cleanupGameReferences(gameId) {
  const users = readUsers();

  users.forEach((user) => {
    const key = `acquiredGames-${user.id}`;
    const acquired = safeParse(localStorage.getItem(key), []);
    if (!Array.isArray(acquired)) return;
    const filtered = acquired.filter((item) => String(item.id) !== String(gameId));
    localStorage.setItem(key, JSON.stringify(filtered));
  });

  const sales = safeParse(localStorage.getItem(STORAGE_KEYS.SALES), []);
  if (Array.isArray(sales)) {
    const filteredSales = sales.filter((entry) => String(entry.gameId) !== String(gameId));
    localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(filteredSales));
  }

  const ratings = safeParse(localStorage.getItem(STORAGE_KEYS.RATINGS), {});
  if (ratings && typeof ratings === 'object') {
    delete ratings[String(gameId)];
    localStorage.setItem(STORAGE_KEYS.RATINGS, JSON.stringify(ratings));
  }
}

export async function getStoreGames() {
  const storedGames = readStoreGamesRaw();
  if (Array.isArray(storedGames) && storedGames.length > 0) {
    return storedGames;
  }

  const response = await fetch('assets/games.json');
  const games = await response.json();
  writeStoreGames(games);
  return games;
}

export function addGameToStore(actorUser, gameData) {
  assertPermission(actorUser, 'agregar_juegos_tienda', 'No tienes permiso para agregar juegos.');

  const title = String(gameData?.title || '').trim();
  const price = Number(gameData?.price);
  if (!title || Number.isNaN(price) || price < 0) {
    throw new Error('Datos de juego inválidos.');
  }

  const normalizedGames = readStoreGamesRaw();
  const imageRaw = String(gameData?.image || '').trim();
  const image = imageRaw ? imageRaw : 'matee.png';

  const newGame = {
    id: Date.now(),
    title,
    description: String(gameData?.description || '').trim() || 'Sin descripción',
    image,
    price: Number(price.toFixed(2)),
    discount: String(gameData?.discount || '').trim(),
    oldPrice: String(gameData?.oldPrice || '').trim(),
    screenshots: []
  };

  normalizedGames.push(newGame);
  writeStoreGames(normalizedGames);

  return newGame;
}

export function updateGameInStore(actorUser, gameId, gameData) {
  assertPermission(actorUser, 'agregar_juegos_tienda', 'No tienes permiso para editar juegos.');

  const normalizedGames = readStoreGamesRaw();
  const index = normalizedGames.findIndex((item) => String(item.id) === String(gameId));
  if (index < 0) {
    throw new Error('Juego no encontrado.');
  }

  const current = normalizedGames[index];
  const title = String(gameData?.title ?? current.title).trim();
  const description = String(gameData?.description ?? current.description).trim();
  const imageRaw = String(gameData?.image || '').trim();
  const parsedPrice = Number(gameData?.price);
  const price = Number.isFinite(parsedPrice) ? parsedPrice : Number(current.price || 0);

  if (!title || Number.isNaN(price) || price < 0) {
    throw new Error('Datos de juego inválidos.');
  }

  normalizedGames[index] = {
    ...current,
    title,
    description: description || 'Sin descripción',
    price: Number(price.toFixed(2)),
    image: imageRaw || current.image
  };

  writeStoreGames(normalizedGames);
  return normalizedGames[index];
}

export function deleteGameFromStore(actorUser, gameId) {
  assertPermission(actorUser, 'agregar_juegos_tienda', 'No tienes permiso para eliminar juegos.');

  const normalizedGames = readStoreGamesRaw();
  const exists = normalizedGames.some((item) => String(item.id) === String(gameId));
  if (!exists) {
    throw new Error('Juego no encontrado.');
  }

  const filteredGames = normalizedGames.filter((item) => String(item.id) !== String(gameId));
  writeStoreGames(filteredGames);
  cleanupGameReferences(gameId);
}

export function trackSale({ userId, gameId, title, amount }) {
  const sales = safeParse(localStorage.getItem(STORAGE_KEYS.SALES), []);
  const normalizedSales = Array.isArray(sales) ? sales : [];

  normalizedSales.push({
    userId,
    gameId,
    title,
    amount: Number(amount || 0),
    date: new Date().toISOString()
  });

  localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(normalizedSales));
}

function getAllAcquiredGames() {
  const users = readUsers();
  const acquisitions = [];

  users.forEach((user) => {
    const key = `acquiredGames-${user.id}`;
    const games = safeParse(localStorage.getItem(key), []);
    if (Array.isArray(games)) {
      games.forEach((game) => acquisitions.push({
        userId: user.id,
        id: game.id,
        title: game.title,
        price: Number(game.price || 0)
      }));
    }
  });

  return acquisitions;
}

export function getSalesReport() {
  const sales = safeParse(localStorage.getItem(STORAGE_KEYS.SALES), []);

  if (Array.isArray(sales) && sales.length > 0) {
    const totalARS = sales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
    return {
      totalARS: Number(totalARS.toFixed(2)),
      transactions: sales.length
    };
  }

  const acquisitions = getAllAcquiredGames();
  const totalARS = acquisitions.reduce((sum, item) => sum + Number(item.price || 0), 0);

  return {
    totalARS: Number(totalARS.toFixed(2)),
    transactions: acquisitions.length
  };
}

export function getTopSellingGames(limit = 5) {
  const counter = new Map();

  getAllAcquiredGames().forEach((item) => {
    const key = String(item.id);
    const current = counter.get(key) || {
      gameId: item.id,
      title: item.title,
      sales: 0
    };
    current.sales += 1;
    counter.set(key, current);
  });

  return Array.from(counter.values())
    .sort((a, b) => b.sales - a.sales)
    .slice(0, limit);
}

export function trackModDownload(mod) {
  const downloads = safeParse(localStorage.getItem(STORAGE_KEYS.MOD_DOWNLOADS), []);
  const normalized = Array.isArray(downloads) ? downloads : [];

  normalized.push({
    modId: mod?.id,
    title: mod?.title || 'Mod sin nombre',
    date: new Date().toISOString()
  });

  localStorage.setItem(STORAGE_KEYS.MOD_DOWNLOADS, JSON.stringify(normalized));
}

export function getTopDownloadedMods(limit = 5) {
  const downloads = safeParse(localStorage.getItem(STORAGE_KEYS.MOD_DOWNLOADS), []);
  const counter = new Map();

  (Array.isArray(downloads) ? downloads : []).forEach((entry) => {
    const key = String(entry.modId || entry.title || 'unknown');
    const current = counter.get(key) || {
      modId: entry.modId,
      title: entry.title || 'Mod sin nombre',
      downloads: 0
    };
    current.downloads += 1;
    counter.set(key, current);
  });

  return Array.from(counter.values())
    .sort((a, b) => b.downloads - a.downloads)
    .slice(0, limit);
}

export function deleteRatingEntry(actorUser, { contentId, userId, date }) {
  assertPermission(actorUser, 'borrar_resenas', 'No tienes permiso para borrar reseñas.');

  const ratings = safeParse(localStorage.getItem(STORAGE_KEYS.RATINGS), {});
  const list = Array.isArray(ratings[contentId]) ? ratings[contentId] : [];

  const filtered = list.filter((entry) => {
    return !(String(entry.userId) === String(userId) && String(entry.date) === String(date));
  });

  ratings[contentId] = filtered;
  localStorage.setItem(STORAGE_KEYS.RATINGS, JSON.stringify(ratings));
}

function parsePermissionsInput(rawInput) {
  return uniqueStrings(String(rawInput || '').split(','));
}

function parsePermissionsFromCheckboxes(name) {
  const selected = Array.from(document.querySelectorAll(`input[name="${name}"]:checked`));
  return uniqueStrings(selected.map((node) => node.value));
}

function getCurrentUser() {
  return normalizeUserAcl(readLoggedUser());
}

function formatCurrencyARS(amount) {
  return Number(amount || 0).toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS'
  });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getSalesTimeline(limit = 7) {
  const sales = safeParse(localStorage.getItem(STORAGE_KEYS.SALES), []);
  const timelineMap = new Map();

  (Array.isArray(sales) ? sales : []).forEach((entry) => {
    const date = new Date(entry.date || Date.now());
    const key = Number.isNaN(date.getTime())
      ? new Date().toISOString().slice(0, 10)
      : date.toISOString().slice(0, 10);

    timelineMap.set(key, Number((timelineMap.get(key) || 0) + Number(entry.amount || 0)));
  });

  const timeline = Array.from(timelineMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-limit)
    .map(([dateIso, total]) => {
      const date = new Date(dateIso);
      const label = date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
      return {
        label,
        value: Number(total.toFixed(2))
      };
    });

  if (timeline.length > 0) {
    return timeline;
  }

  const fallback = getSalesReport();
  return fallback.transactions > 0
    ? [{ label: 'Historico', value: Number(fallback.totalARS || 0) }]
    : [];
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
  const reportsSection = document.getElementById('admin-reports-section');

  if (!panelToggle || !panelBackdrop || !panelDropdown || !usersRolesSection || !reportsSection) {
    return;
  }

  const closePanel = () => {
    panelBackdrop.classList.remove('is-open');
    panelBackdrop.style.display = 'none';
  };

  const openPanel = () => {
    panelBackdrop.style.display = 'grid';
    panelBackdrop.classList.add('is-open');
    openTab('users-roles');
  };

  const renderUsersRolesTab = () => {
    const users = readUsers();
    const roles = getRoles();
    const currentGames = readStoreGamesRaw();
    const defaultPermissionUserId = users[0] ? String(users[0].id) : '';

    const getPermissionOptionsMarkup = (groupName, selectedPermissions = []) => {
      const selected = new Set(uniqueStrings(selectedPermissions));
      return BASE_PERMISSIONS.map((permission) => {
        const label = PERMISSION_LABELS[permission] || permission;
        const checked = selected.has(permission) ? 'checked' : '';
        return `
          <label class="admin-perm-option">
            <input type="checkbox" name="${groupName}" value="${permission}" ${checked}>
            <span class="admin-perm-text">${label}</span>
          </label>
        `;
      }).join('');
    };

    const rolePermissionCheckboxes = getPermissionOptionsMarkup('admin-create-role-permission', []);

    const selectedPermissionUser = users.find((user) => String(user.id) === defaultPermissionUserId);
    const userPermissionCheckboxes = getPermissionOptionsMarkup(
      'admin-user-permission',
      selectedPermissionUser?.permisos || []
    );

    usersRolesSection.innerHTML = `
      <div class="admin-block">
        <h4>Crear Rol</h4>
        <form id="admin-create-role-form">
          <input type="text" id="admin-role-name" placeholder="Ej: moderador" required>
          <div class="admin-perm-actions">
            <button type="button" class="button button-secondary admin-perm-action" id="admin-create-role-select-all">Seleccionar todo</button>
            <button type="button" class="button button-secondary admin-perm-action" id="admin-create-role-clear-all">Limpiar selección</button>
          </div>
          <div class="admin-perm-grid">
            ${rolePermissionCheckboxes}
          </div>
          <button class="button" type="submit">Crear rol</button>
        </form>
      </div>
      <div class="admin-block">
        <h4>Cambiar Rol de Usuario</h4>
        <form id="admin-change-user-role-form">
          <select id="admin-user-id" required>
            ${users.map((user) => `<option value="${user.id}">${user.username} (${user.role || DEFAULT_ROLES.CLIENTE})</option>`).join('')}
          </select>
          <select id="admin-user-role" required>
            ${roles.map((role) => `<option value="${role.name}">${role.name}</option>`).join('')}
          </select>
          <button class="button" type="submit">Actualizar rol</button>
        </form>
      </div>
      <div class="admin-block">
        <h4>Permisos por Usuario</h4>
        <form id="admin-user-perms-form">
          <select id="admin-perm-user-id" required>
            ${users.map((user) => `<option value="${user.id}">${user.username}</option>`).join('')}
          </select>
          <div class="admin-perm-actions">
            <button type="button" class="button button-secondary admin-perm-action" id="admin-user-perms-select-all">Seleccionar todo</button>
            <button type="button" class="button button-secondary admin-perm-action" id="admin-user-perms-clear-all">Limpiar selección</button>
          </div>
          <div id="admin-user-perms-grid" class="admin-perm-grid">
            ${userPermissionCheckboxes}
          </div>
          <button class="button" type="submit">Guardar permisos</button>
        </form>
      </div>
      <div class="admin-block">
        <h4>Agregar Juego a Tienda</h4>
        <form id="admin-add-game-form">
          <input type="text" id="admin-game-title" placeholder="Titulo" required>
          <input type="number" step="0.01" id="admin-game-price" placeholder="Precio ARS" required>
          <input type="text" id="admin-game-image" placeholder="Imagen URL (opcional)">
          <input type="file" id="admin-game-image-file" accept="image/*">
          <input type="hidden" id="admin-game-image-data">
          <textarea id="admin-game-description" placeholder="Descripcion"></textarea>
          <button class="button" type="submit">Agregar juego</button>
        </form>
      </div>
      <div class="admin-block">
        <h4>Editar o Eliminar Juego</h4>
        <form id="admin-manage-game-form">
          <select id="admin-existing-game-id" required>
            <option value="">Selecciona un juego...</option>
            ${currentGames.map((game) => `<option value="${game.id}">${game.title}</option>`).join('')}
          </select>
          <input type="text" id="admin-edit-game-title" placeholder="Titulo">
          <input type="number" step="0.01" id="admin-edit-game-price" placeholder="Precio ARS">
          <input type="text" id="admin-edit-game-image" placeholder="Imagen URL (opcional)">
          <input type="file" id="admin-edit-game-image-file" accept="image/*">
          <input type="hidden" id="admin-edit-game-image-data">
          <textarea id="admin-edit-game-description" placeholder="Descripcion"></textarea>
          <button class="button" type="submit">Guardar cambios</button>
          <button class="button button-secondary" type="button" id="admin-delete-game-button">Eliminar juego</button>
        </form>
      </div>
      <div id="admin-users-roles-feedback" class="auth-form-alert auth-form-alert-hidden"></div>
    `;

    const feedback = document.getElementById('admin-users-roles-feedback');
    const setFeedback = (message, type = 'success') => {
      if (!feedback) return;
      feedback.textContent = message;
      feedback.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
    };

    const bindImageFileInput = (fileInputId, hiddenInputId) => {
      const fileInput = document.getElementById(fileInputId);
      const hiddenInput = document.getElementById(hiddenInputId);
      if (!fileInput || !hiddenInput) return;

      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) {
          hiddenInput.value = '';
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

    const refreshUserPermissionCheckboxes = (userId) => {
      const target = document.getElementById('admin-user-perms-grid');
      if (!target) return;
      const selectedUser = users.find((user) => String(user.id) === String(userId));
      target.innerHTML = getPermissionOptionsMarkup('admin-user-permission', selectedUser?.permisos || []);
    };

    const userPermissionsSelect = document.getElementById('admin-perm-user-id');
    if (userPermissionsSelect) {
      if (defaultPermissionUserId) {
        userPermissionsSelect.value = defaultPermissionUserId;
      }
      userPermissionsSelect.addEventListener('change', () => {
        refreshUserPermissionCheckboxes(userPermissionsSelect.value);
      });
    }

    const togglePermissionGroup = (groupName, checked) => {
      document.querySelectorAll(`input[name="${groupName}"]`).forEach((checkbox) => {
        checkbox.checked = checked;
      });
    };

    document.getElementById('admin-create-role-select-all')?.addEventListener('click', () => {
      togglePermissionGroup('admin-create-role-permission', true);
    });
    document.getElementById('admin-create-role-clear-all')?.addEventListener('click', () => {
      togglePermissionGroup('admin-create-role-permission', false);
    });
    document.getElementById('admin-user-perms-select-all')?.addEventListener('click', () => {
      togglePermissionGroup('admin-user-permission', true);
    });
    document.getElementById('admin-user-perms-clear-all')?.addEventListener('click', () => {
      togglePermissionGroup('admin-user-permission', false);
    });

    document.getElementById('admin-create-role-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const actor = getCurrentUser();
      try {
        const roleName = document.getElementById('admin-role-name').value;
        const perms = parsePermissionsFromCheckboxes('admin-create-role-permission');
        createCustomRole(actor, roleName, perms);
        renderUsersRolesTab();
        setFeedback('Rol creado correctamente.', 'success');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    document.getElementById('admin-change-user-role-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const actor = getCurrentUser();
      try {
        const userId = document.getElementById('admin-user-id').value;
        const roleName = document.getElementById('admin-user-role').value;
        updateUserRole(actor, userId, roleName);
        renderUsersRolesTab();
        setFeedback('Rol de usuario actualizado.', 'success');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    document.getElementById('admin-user-perms-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const actor = getCurrentUser();
      try {
        const userId = document.getElementById('admin-perm-user-id').value;
        const permissions = parsePermissionsFromCheckboxes('admin-user-permission');
        setUserPermissions(actor, userId, permissions);
        renderUsersRolesTab();
        setFeedback('Permisos del usuario actualizados.', 'success');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    document.getElementById('admin-add-game-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const actor = getCurrentUser();
      try {
        const imageData = document.getElementById('admin-game-image-data')?.value || '';
        const gameData = {
          title: document.getElementById('admin-game-title').value,
          price: document.getElementById('admin-game-price').value,
          image: imageData || document.getElementById('admin-game-image').value,
          description: document.getElementById('admin-game-description').value
        };
        addGameToStore(actor, gameData);
        if (typeof onStoreUpdated === 'function') {
          onStoreUpdated();
        }
        renderUsersRolesTab();
        setFeedback('Juego agregado a la tienda.', 'success');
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

    const fillGameForm = () => {
      const selectedId = existingGameSelect?.value;
      const game = currentGames.find((item) => String(item.id) === String(selectedId));
      if (!game) return;

      if (editTitle) editTitle.value = game.title || '';
      if (editPrice) editPrice.value = Number(game.price || 0);
      if (editImage) editImage.value = isMediaPath(game.image) ? '' : String(game.image || '');
      if (editDescription) editDescription.value = game.description || '';
      if (editImageData) editImageData.value = isMediaPath(game.image) ? String(game.image) : '';
    };

    existingGameSelect?.addEventListener('change', fillGameForm);

    document.getElementById('admin-manage-game-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const actor = getCurrentUser();
      try {
        const gameId = existingGameSelect?.value;
        if (!gameId) {
          setFeedback('Selecciona un juego para editar.', 'error');
          return;
        }

        const gameData = {
          title: editTitle?.value,
          price: editPrice?.value,
          image: (editImageData?.value || editImage?.value || '').trim(),
          description: editDescription?.value
        };

        updateGameInStore(actor, gameId, gameData);
        if (typeof onStoreUpdated === 'function') {
          onStoreUpdated();
        }
        renderUsersRolesTab();
        setFeedback('Juego actualizado correctamente.', 'success');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    document.getElementById('admin-delete-game-button')?.addEventListener('click', () => {
      const actor = getCurrentUser();
      try {
        const gameId = existingGameSelect?.value;
        if (!gameId) {
          setFeedback('Selecciona un juego para eliminar.', 'error');
          return;
        }

        const confirmed = window.confirm('¿Seguro que deseas eliminar este juego y sus estadísticas asociadas?');
        if (!confirmed) return;

        deleteGameFromStore(actor, gameId);
        if (typeof onStoreUpdated === 'function') {
          onStoreUpdated();
        }
        renderUsersRolesTab();
        setFeedback('Juego eliminado y estadísticas limpiadas.', 'success');
      } catch (error) {
        setFeedback(error.message, 'error');
      }
    });

    fillGameForm();
  };

  const renderReportsTab = () => {
    const actor = getCurrentUser();
    if (!hasPermission(actor, 'ver_reportes')) {
      reportsSection.innerHTML = '<p>No tienes permiso para ver reportes.</p>';
      return;
    }

    const salesReport = getSalesReport();
    const topGames = getTopSellingGames();
    const topMods = getTopDownloadedMods();
    const salesTimeline = getSalesTimeline();

    const salesTimelineMarkup = buildVerticalBarChart(salesTimeline, {
      labelKey: 'label',
      valueKey: 'value',
      valueFormatter: (value) => formatCurrencyARS(value),
      emptyMessage: 'Sin ventas registradas todavía.',
      chartClass: 'is-sales'
    });

    const topGamesMarkup = buildVerticalBarChart(topGames, {
      labelKey: 'title',
      valueKey: 'sales',
      valueFormatter: (value) => `${value} ventas`,
      emptyMessage: 'Sin compras registradas todavía.',
      chartClass: 'is-games'
    });

    const topModsMarkup = buildVerticalBarChart(topMods, {
      labelKey: 'title',
      valueKey: 'downloads',
      valueFormatter: (value) => `${value} descargas`,
      emptyMessage: 'Sin descargas de mods todavía.',
      chartClass: 'is-mods'
    });

    reportsSection.innerHTML = `
      <div class="dashboard-metrics">
        <article class="dashboard-metric-card">
          <h5>Recaudacion total</h5>
          <strong>${formatCurrencyARS(salesReport.totalARS)}</strong>
        </article>
        <article class="dashboard-metric-card">
          <h5>Transacciones</h5>
          <strong>${salesReport.transactions}</strong>
        </article>
        <article class="dashboard-metric-card">
          <h5>Juegos con ventas</h5>
          <strong>${topGames.length}</strong>
        </article>
      </div>

      <div class="admin-block">
        <h4>Reporte de Ventas (ARS por periodo)</h4>
        <div class="dashboard-chart-wrap">
          ${salesTimelineMarkup}
        </div>
      </div>

      <div class="admin-block">
        <h4>Productos mas vendidos</h4>
        <div class="dashboard-chart-wrap">
          ${topGamesMarkup}
        </div>
      </div>

      <div class="admin-block">
        <h4>Mods mas descargados</h4>
        <div class="dashboard-chart-wrap">
          ${topModsMarkup}
        </div>
      </div>
    `;
  };

  const openTab = (tabName) => {
    const tabs = panelDropdown.querySelectorAll('[data-admin-tab]');
    tabs.forEach((tabButton) => {
      tabButton.classList.toggle('active', tabButton.getAttribute('data-admin-tab') === tabName);
    });

    usersRolesSection.style.display = tabName === 'users-roles' ? 'block' : 'none';
    reportsSection.style.display = tabName === 'reports' ? 'block' : 'none';

    if (tabName === 'users-roles') {
      renderUsersRolesTab();
    } else {
      renderReportsTab();
    }
  };

  const refreshVisibility = () => {
    const user = getCurrentUser();
    const visible = canSeeAdminPanel(user);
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

  window.addEventListener('mateplay:session-changed', () => {
    bootstrapAcl();
    refreshVisibility();
  });

  refreshVisibility();
}
