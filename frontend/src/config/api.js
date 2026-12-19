/**
 * Configuración centralizada de conexión con el backend.
 *
 * - En desarrollo local (sin VITE_API_URL): usa rutas relativas (/api, /uploads)
 *   resueltas automáticamente por el proxy de Vite hacia http://localhost:3000.
 * - En producción (Vercel): definir VITE_API_URL con la URL pública del backend,
 *   por ejemplo https://rutasegura-api.onrender.com (sin barra final).
 */

function limpiarUrlBase(valor) {
  return String(valor || '').trim().replace(/\/+$/, '');
}

export const API_BASE_URL = limpiarUrlBase(import.meta.env.VITE_API_URL);
export const SOCKET_BASE_URL = limpiarUrlBase(
  import.meta.env.VITE_SOCKET_URL || API_BASE_URL
);

/**
 * Construye una URL completa hacia un endpoint del backend.
 * @param {string} ruta Ruta que inicia con /api/...
 */
export function apiUrl(ruta) {
  const normalizada = ruta.startsWith('/') ? ruta : `/${ruta}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizada}` : normalizada;
}

/**
 * Resuelve la URL de una foto o archivo subido al backend (/uploads/...).
 * Respeta URLs absolutas (http/https/blob/data) sin modificarlas.
 * @param {string|null|undefined} ruta
 */
export function mediaUrl(ruta) {
  if (!ruta) return null;
  if (/^(https?:|blob:|data:)/i.test(ruta)) return ruta;
  const normalizada = ruta.startsWith('/') ? ruta : `/${ruta}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizada}` : normalizada;
}
