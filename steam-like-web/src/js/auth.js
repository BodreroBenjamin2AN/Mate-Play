import { showStore, updateBalanceUI } from './main.js';

const AUTH_API_BASE = (() => {
  const protocol = window.location.protocol;
  const hostname = window.location.hostname;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';

  if (isLocal) {
    const backendHost = hostname === 'localhost' ? 'localhost' : '127.0.0.1';
    return `${protocol}//${backendHost}:4000/api/auth`;
  }

  return '/api/auth';
})();
const DEMO_USERS_STORAGE_KEY = 'mateplay-demo-users';

let accessToken = null;
let authUser = null;

function getStoredUsers() {
  try {
    return JSON.parse(localStorage.getItem(DEMO_USERS_STORAGE_KEY) || '[]');
  } catch (error) {
    console.error('No se pudieron leer los usuarios locales', error);
    return [];
  }
}

function saveStoredUsers(users) {
  localStorage.setItem(DEMO_USERS_STORAGE_KEY, JSON.stringify(users));
}

function getLoggedUser() {
  return JSON.parse(localStorage.getItem('usuarioLogueado') || 'null');
}

function saveLoggedUser(user) {
  localStorage.setItem('usuarioLogueado', JSON.stringify(user));
}

function registerLocalUser({ email, username, password }) {
  const users = getStoredUsers();
  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedUsername = String(username).trim();

  if (users.some((user) => user.email === normalizedEmail || user.username === normalizedUsername)) {
    return { success: false, message: 'El usuario o email ya están en uso' };
  }

  const newUser = {
    id: Date.now(),
    email: normalizedEmail,
    username: normalizedUsername,
    password: String(password),
    saldo: 0
  };

  users.push(newUser);
  saveStoredUsers(users);

  return {
    success: true,
    user: { id: newUser.id, email: newUser.email, username: newUser.username, saldo: newUser.saldo }
  };
}

function loginLocalUser({ identifier, password }) {
  const users = getStoredUsers();
  const normalizedIdentifier = String(identifier).trim().toLowerCase();
  const matchingUser = users.find((user) => {
    const email = String(user.email || '').toLowerCase();
    const username = String(user.username || '').toLowerCase();
    return email === normalizedIdentifier || username === normalizedIdentifier;
  });

  if (!matchingUser || String(matchingUser.password) !== String(password)) {
    return { success: false, message: 'Credenciales inválidas' };
  }

  return {
    success: true,
    user: {
      id: matchingUser.id,
      email: matchingUser.email,
      username: matchingUser.username,
      saldo: Number(matchingUser.saldo || 0)
    }
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getAuthActionsElement() {
  return document.getElementById('auth-actions');
}

function renderAuthActions(user) {
  const container = getAuthActionsElement();
  if (!container) return;

  if (user) {
    container.innerHTML = `
      <div class="user-section auth-logged-in" aria-live="polite">
        <span class="user-name">Hola, ${escapeHtml(user.username)}</span>
        <button class="button" id="btn-logout">Cerrar sesión</button>
      </div>
    `;
    document.getElementById('btn-logout').addEventListener('click', logoutUser);
  } else {
    container.innerHTML = `
      <button class="button button-secondary" id="btn-login">Iniciar sesión</button>
      <button class="button" id="btn-register">Registrarse</button>
    `;
    document.getElementById('btn-login').addEventListener('click', renderLoginForm);
    document.getElementById('btn-register').addEventListener('click', renderRegisterForm);
  }
}

function showFormMessage(message, type = 'error') {
  const alert = document.querySelector('.auth-form-alert');
  if (!alert) return;
  alert.textContent = message;
  alert.className = `auth-form-alert auth-form-alert-${type} auth-form-alert-visible`;
}

function clearFormMessage() {
  const alert = document.querySelector('.auth-form-alert');
  if (!alert) return;
  alert.textContent = '';
  alert.className = 'auth-form-alert auth-form-alert-hidden';
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateUsername(username) {
  return /^[a-zA-Z0-9_-]{3,30}$/.test(username);
}

function validatePassword(password) {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/.test(password);
}

function renderLoginForm(event) {
  if (event) event.preventDefault();
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <section class="auth-section">
      <div class="card auth-card">
        <h2>Iniciar sesión</h2>
        <p>Accede a tu cuenta Mate-Play para continuar.</p>
        <div class="auth-form-alert auth-form-alert-hidden" role="alert"></div>
        <form id="login-form" novalidate>
          <label for="login-identifier">Usuario o Email</label>
          <input id="login-identifier" name="identifier" type="text" autocomplete="username" required>
          <label for="login-password">Contraseña</label>
          <input id="login-password" name="password" type="password" autocomplete="current-password" required>
          <button class="button" type="submit">Entrar</button>
        </form>
        <p class="auth-link">¿Olvidaste tu contraseña? <a href="#" id="open-recovery">Recuperar aquí</a></p>
        <p class="auth-switch">¿No tienes cuenta? <a href="#" id="switch-to-register">Regístrate</a></p>
      </div>
    </section>
  `;

  document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);
  document.getElementById('switch-to-register').addEventListener('click', renderRegisterForm);
  document.getElementById('open-recovery').addEventListener('click', (e) => {
    e.preventDefault();
    const modal = document.getElementById('password-recovery-modal');
    if (modal) modal.style.display = 'flex';
  });
}

function renderRegisterForm(event) {
  if (event) event.preventDefault();
  const main = document.getElementById('main-content');
  if (!main) return;

  main.innerHTML = `
    <section class="auth-section">
      <div class="card auth-card">
        <h2>Crear cuenta</h2>
        <p>Regístrate con un email válido y una contraseña fuerte.</p>
        <div class="auth-form-alert auth-form-alert-hidden" role="alert"></div>
        <form id="register-form" novalidate>
          <label for="register-email">Email</label>
          <input id="register-email" name="email" type="email" autocomplete="email" required>
          <label for="register-username">Usuario</label>
          <input id="register-username" name="username" type="text" autocomplete="username" required>
          <label for="register-password">Contraseña</label>
          <input id="register-password" name="password" type="password" autocomplete="new-password" required>
          <p class="auth-password-hint">Mínimo 12 caracteres, mayúsculas, minúsculas, números y símbolos.</p>
          <button class="button" type="submit">Registrarse</button>
        </form>
        <p class="auth-switch">¿Ya tienes cuenta? <a href="#" id="switch-to-login">Inicia sesión</a></p>
      </div>
    </section>
  `;

  document.getElementById('register-form').addEventListener('submit', handleRegisterSubmit);
  document.getElementById('switch-to-login').addEventListener('click', renderLoginForm);
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  clearFormMessage();

  const identifier = document.getElementById('login-identifier').value.trim();
  const password = document.getElementById('login-password').value;

  if (identifier.length < 3 || password.length === 0) {
    return showFormMessage('Completa todos los campos correctamente.');
  }

  try {
    const response = await fetch(`${AUTH_API_BASE}/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });

    const data = await response.json();
    if (!response.ok) {
      return showFormMessage(data.error || 'Credenciales inválidas');
    }

    accessToken = data.accessToken;
    authUser = data.user;
    authUser.saldo = Number(authUser.saldo || 0);
    saveLoggedUser(authUser);
    renderAuthActions(authUser);
    updateBalanceUI();
    showStore();
  } catch (error) {
    const localResult = loginLocalUser({ identifier, password });
    if (localResult.success) {
      accessToken = 'local-demo-token';
      authUser = localResult.user;
      saveLoggedUser(authUser);
      renderAuthActions(authUser);
      showFormMessage('Inicio de sesión correcto en modo local.', 'success');
      showStore();
      return;
    }

    console.error(error);
    showFormMessage('No se pudo conectar con el servidor. Intenta más tarde o regístrate en modo local.');
  }
}

async function handleRegisterSubmit(event) {
  event.preventDefault();
  clearFormMessage();

  const email = document.getElementById('register-email').value.trim();
  const username = document.getElementById('register-username').value.trim();
  const password = document.getElementById('register-password').value;

  if (!validateEmail(email)) {
    return showFormMessage('Ingresa un email válido.');
  }
  if (!validateUsername(username)) {
    return showFormMessage('El usuario debe tener 3-30 caracteres y sólo incluir letras, números, guiones o guiones bajos.');
  }
  if (!validatePassword(password)) {
    return showFormMessage('La contraseña debe tener mínimo 12 caracteres, mayúsculas, minúsculas, números y símbolos.');
  }

  try {
    const response = await fetch(`${AUTH_API_BASE}/register`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password })
    });

    const data = await response.json();
    if (!response.ok) {
      const message = data.error || (Array.isArray(data.details) ? data.details.map(err => err.message).join(' ') : 'Error de registro.');
      return showFormMessage(message);
    }

    accessToken = data.accessToken;
    authUser = data.user;
    authUser.saldo = Number(authUser.saldo || 0);
    saveLoggedUser(authUser);
    renderAuthActions(authUser);
    updateBalanceUI();
    showStore();
  } catch (error) {
    const localResult = registerLocalUser({ email, username, password });
    if (localResult.success) {
      accessToken = 'local-demo-token';
      authUser = localResult.user;
      saveLoggedUser(authUser);
      renderAuthActions(authUser);
      showFormMessage('Registro completado en modo local.', 'success');
      showStore();
      return;
    }

    console.error(error);
    showFormMessage(localResult.message || 'No se pudo conectar con el servidor. Intenta más tarde.');
  }
}

async function fetchWithAuth(url, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response = await fetch(url, { ...options, headers, credentials: 'include' });

  if (response.status === 401 && url !== `${AUTH_API_BASE}/refresh-token`) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.Authorization = `Bearer ${accessToken}`;
      response = await fetch(url, { ...options, headers, credentials: 'include' });
    }
  }

  return response;
}

async function refreshAccessToken() {
  try {
    const response = await fetch(`${AUTH_API_BASE}/refresh-token`, {
      method: 'POST',
      credentials: 'include'
    });
    if (!response.ok) {
      accessToken = null;
      authUser = null;
      renderAuthActions(null);
      return false;
    }

    const data = await response.json();
    accessToken = data.accessToken;
    return true;
  } catch (error) {
    console.error('Refresh access token failed', error);
    accessToken = null;
    authUser = null;
    renderAuthActions(null);
    return false;
  }
}

async function loadAuthenticatedUser() {
  if (!accessToken) {
    return false;
  }

  try {
    const response = await fetchWithAuth(`${AUTH_API_BASE}/me`, {
      method: 'GET'
    });
    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    authUser = data.user;
    renderAuthActions(authUser);
    return true;
  } catch (error) {
    console.error('Load authenticated user failed', error);
    return false;
  }
}

async function restoreSession() {
  const storedUser = getLoggedUser();
  if (storedUser) {
    authUser = storedUser;
    renderAuthActions(authUser);
    updateBalanceUI();
    return;
  }

  try {
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      renderAuthActions(null);
      return;
    }
    await loadAuthenticatedUser();
  } catch (error) {
    console.error('Restore session failed', error);
    renderAuthActions(null);
  }
}

async function logoutUser() {
  try {
    await fetch(`${AUTH_API_BASE}/logout`, {
      method: 'POST',
      credentials: 'include'
    });
  } catch (error) {
    console.error('Logout error', error);
  }
  accessToken = null;
  authUser = null;
  localStorage.removeItem('usuarioLogueado');
  renderAuthActions(null);
  showStore();
}

function initAuthUI() {
  renderAuthActions(null);
}

document.addEventListener('DOMContentLoaded', () => {
  initAuthUI();
  restoreSession();
});

window.addEventListener('openLoginModal', () => {
  renderLoginForm();
});

export { accessToken, authUser, fetchWithAuth, loadAuthenticatedUser };
