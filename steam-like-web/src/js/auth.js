import { showStore, updateBalanceUI } from './main.js';
import { API_BASE, escapeHtml } from './api.js';

const AUTH_API_BASE = `${API_BASE}/auth`;

const LOGGED_USER_KEY = 'usuarioLogueado';
const PASSWORD_HINT = 'Mínimo 12 caracteres, mayúsculas, minúsculas, números y símbolos.';

// Datos que versiones anteriores guardaban en el navegador (usuarios con contraseñas, roles, juegos,
// compras, reseñas). Hoy viven en el servidor: las copias locales sólo exponen datos y se borran.
const LEGACY_KEYS = [
  'mateplay-demo-users',
  'mateplay-roles',
  'mateplay-store-games',
  'mateplay-sales',
  'mateplay-game-ratings',
  'mateplay-mod-downloads'
];
const LEGACY_PREFIX = 'acquiredGames-';

let accessToken = null;
let authUser = null;

function notifySessionChanged(user) {
  window.dispatchEvent(new CustomEvent('mateplay:session-changed', {
    detail: { user: user || null }
  }));
}

function purgeLegacyStorage() {
  LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  Object.keys(localStorage)
    .filter((key) => key.startsWith(LEGACY_PREFIX))
    .forEach((key) => localStorage.removeItem(key));
}

// Copia local de la sesión para que las pantallas la lean sin esperar al servidor. No decide nada:
// cada acción vuelve a validarse en la API.
function cacheSessionUser(serverUser) {
  localStorage.setItem(LOGGED_USER_KEY, JSON.stringify(serverUser));
  return serverUser;
}

export function updateSessionBalance(saldo) {
  if (!authUser) return;
  authUser = cacheSessionUser({ ...authUser, saldo: Number(saldo) });
  updateBalanceUI();
}

function applySession(data) {
  accessToken = data.accessToken;
  authUser = cacheSessionUser(data.user);
  renderAuthActions(authUser);
  notifySessionChanged(authUser);
  updateBalanceUI();
}

// Con una contraseña temporal el servidor rechaza todo salvo el cambio: se lleva al usuario directo al formulario.
function continueAfterLogin() {
  if (authUser?.debeCambiarPassword) {
    renderChangePasswordForm();
    showFormMessage('Tu contraseña fue restablecida por un administrador. Elige una nueva para continuar.', 'error');
    return;
  }
  showStore();
}

function clearSession() {
  accessToken = null;
  authUser = null;
  localStorage.removeItem(LOGGED_USER_KEY);
  renderAuthActions(null);
  notifySessionChanged(null);
  updateBalanceUI();
}

function renderAuthActions(user) {
  const container = document.getElementById('auth-actions');
  if (!container) return;

  if (user) {
    const roleBadge = user.role ? ` <span class="user-role-badge">${escapeHtml(user.role)}</span>` : '';
    container.innerHTML = `
      <div class="user-section auth-logged-in" aria-live="polite">
        <span class="user-name"><span class="label-long">Hola,&nbsp;</span>${escapeHtml(user.username)}${roleBadge}</span>
        <button class="button button-secondary" id="btn-change-password"><span class="label-long">Cambiar contraseña</span><span class="label-short">Contraseña</span></button>
        <button class="button" id="btn-logout"><span class="label-long">Cerrar sesión</span><span class="label-short">Salir</span></button>
      </div>
    `;
    document.getElementById('btn-logout').addEventListener('click', logoutUser);
    document.getElementById('btn-change-password').addEventListener('click', renderChangePasswordForm);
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
  return password.length <= 128 && /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/.test(password);
}

function setSubmitting(form, submitting) {
  const button = form?.querySelector('button[type="submit"]');
  if (button) button.disabled = submitting;
}

async function postJson(path, body, { auth = false } = {}) {
  const options = {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
  const response = auth
    ? await fetchWithAuth(`${AUTH_API_BASE}${path}`, options)
    : await fetch(`${AUTH_API_BASE}${path}`, options);
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

function errorMessageFrom(data, fallback) {
  if (Array.isArray(data?.details) && data.details.length > 0) {
    return data.details.map((detail) => detail.message).join(' ');
  }
  return data?.error || fallback;
}

const OFFLINE_MESSAGE = 'No se pudo conectar con el servidor. Verifica que el backend esté iniciado (npm start en backend/).';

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
          <p class="auth-password-hint">${PASSWORD_HINT}</p>
          <button class="button" type="submit">Registrarse</button>
        </form>
        <p class="auth-switch">¿Ya tienes cuenta? <a href="#" id="switch-to-login">Inicia sesión</a></p>
      </div>
    </section>
  `;

  document.getElementById('register-form').addEventListener('submit', handleRegisterSubmit);
  document.getElementById('switch-to-login').addEventListener('click', renderLoginForm);
}

function renderChangePasswordForm(event) {
  if (event) event.preventDefault();
  const main = document.getElementById('main-content');
  if (!main || !authUser) return;

  main.innerHTML = `
    <section class="auth-section">
      <div class="card auth-card">
        <h2>Cambiar contraseña</h2>
        <p>Al cambiarla se cierran tus sesiones en otros dispositivos.</p>
        <div class="auth-form-alert auth-form-alert-hidden" role="alert"></div>
        <form id="change-password-form" novalidate>
          <input type="text" name="username" autocomplete="username" value="${escapeHtml(authUser.username)}" hidden>
          <label for="current-password">Contraseña actual</label>
          <input id="current-password" type="password" autocomplete="current-password" required>
          <label for="new-password">Nueva contraseña</label>
          <input id="new-password" type="password" autocomplete="new-password" required>
          <label for="confirm-password">Repite la nueva contraseña</label>
          <input id="confirm-password" type="password" autocomplete="new-password" required>
          <p class="auth-password-hint">${PASSWORD_HINT}</p>
          <button class="button" type="submit">Guardar</button>
        </form>
      </div>
    </section>
  `;

  document.getElementById('change-password-form').addEventListener('submit', handleChangePasswordSubmit);
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  clearFormMessage();

  const identifier = document.getElementById('login-identifier').value.trim();
  const password = document.getElementById('login-password').value;

  if (identifier.length < 3 || password.length === 0) {
    return showFormMessage('Completa todos los campos correctamente.');
  }

  setSubmitting(event.target, true);
  try {
    const { ok, data } = await postJson('/login', { identifier, password });
    if (!ok) {
      return showFormMessage(errorMessageFrom(data, 'Credenciales inválidas'));
    }
    applySession(data);
    continueAfterLogin();
  } catch {
    showFormMessage(OFFLINE_MESSAGE);
  } finally {
    setSubmitting(event.target, false);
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
    return showFormMessage(`La contraseña no es segura. ${PASSWORD_HINT}`);
  }

  setSubmitting(event.target, true);
  try {
    const { ok, data } = await postJson('/register', { email, username, password });
    if (!ok) {
      return showFormMessage(errorMessageFrom(data, 'Error de registro.'));
    }
    applySession(data);
    showStore();
  } catch {
    showFormMessage(OFFLINE_MESSAGE);
  } finally {
    setSubmitting(event.target, false);
  }
}

async function handleChangePasswordSubmit(event) {
  event.preventDefault();
  clearFormMessage();

  const currentPassword = document.getElementById('current-password').value;
  const newPassword = document.getElementById('new-password').value;
  const confirmation = document.getElementById('confirm-password').value;

  if (!currentPassword) {
    return showFormMessage('Ingresa tu contraseña actual.');
  }
  if (!validatePassword(newPassword)) {
    return showFormMessage(`La nueva contraseña no es segura. ${PASSWORD_HINT}`);
  }
  if (newPassword !== confirmation) {
    return showFormMessage('Las contraseñas nuevas no coinciden.');
  }

  setSubmitting(event.target, true);
  try {
    const { ok, data } = await postJson('/change-password', { currentPassword, newPassword }, { auth: true });
    if (!ok) {
      return showFormMessage(errorMessageFrom(data, 'No se pudo cambiar la contraseña.'));
    }
    applySession(data);
    event.target.reset();
    showFormMessage('Contraseña actualizada.', 'success');
  } catch {
    showFormMessage(OFFLINE_MESSAGE);
  } finally {
    setSubmitting(event.target, false);
  }
}

async function fetchWithAuth(url, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let response = await fetch(url, { ...options, headers, credentials: 'include' });

  if (response.status === 401 && url !== `${AUTH_API_BASE}/refresh-token`) {
    const refreshed = await refreshSession();
    if (refreshed) {
      headers.Authorization = `Bearer ${accessToken}`;
      response = await fetch(url, { ...options, headers, credentials: 'include' });
    }
  }

  return response;
}

// Pide un access token nuevo con la cookie httpOnly. Si falla, la sesión local no vale.
async function refreshSession() {
  try {
    const response = await fetch(`${AUTH_API_BASE}/refresh-token`, {
      method: 'POST',
      credentials: 'include'
    });
    if (!response.ok) {
      clearSession();
      return false;
    }
    applySession(await response.json());
    return true;
  } catch {
    clearSession();
    return false;
  }
}

async function loadAuthenticatedUser() {
  if (!accessToken) return false;

  const response = await fetchWithAuth(`${AUTH_API_BASE}/me`, { method: 'GET' });
  if (!response.ok) return false;

  const data = await response.json();
  authUser = cacheSessionUser(data.user);
  renderAuthActions(authUser);
  notifySessionChanged(authUser);
  return true;
}

async function logoutUser() {
  try {
    await fetch(`${AUTH_API_BASE}/logout`, {
      method: 'POST',
      credentials: 'include'
    });
  } catch {
    // Sin servidor igual se cierra la sesión local; la cookie vence sola.
  }
  clearSession();
  showStore();
}

document.addEventListener('DOMContentLoaded', async () => {
  purgeLegacyStorage();
  renderAuthActions(null);
  if (await refreshSession()) {
    if (authUser?.debeCambiarPassword) continueAfterLogin();
  }
});

window.addEventListener('openLoginModal', () => {
  renderLoginForm();
});

// Llamada a la API con sesión. Devuelve el JSON o lanza un Error con el mensaje del servidor.
async function apiRequest(method, path, body) {
  const response = await fetchWithAuth(`${API_BASE}${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'No se pudo completar la acción.');
  }
  return data;
}

export { accessToken, authUser, apiRequest, fetchWithAuth, loadAuthenticatedUser };
