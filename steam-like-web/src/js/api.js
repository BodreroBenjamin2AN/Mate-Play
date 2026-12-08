// Base de la API. Servido por el backend (puerto 4000) o en producción: mismo origen.
// Servido con Live Server u otro puerto local: mismo hostname, para que la cookie de sesión sea same-site.
export const API_BASE = (() => {
  const { protocol, hostname, port } = window.location;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  return !isLocal || port === '4000' ? '/api' : `${protocol}//${hostname}:4000/api`;
})();

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
