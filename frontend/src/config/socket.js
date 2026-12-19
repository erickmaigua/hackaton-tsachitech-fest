import { io } from 'socket.io-client';
import { SOCKET_BASE_URL } from './api';

/**
 * Crea una instancia de Socket.IO configurada para entorno local (proxy Vite)
 * y producción remota (Vercel -> servidor externo con CORS y reconexión).
 */
export function crearSocket() {
  const opciones = {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
    timeout: 10000
  };

  return SOCKET_BASE_URL ? io(SOCKET_BASE_URL, opciones) : io(opciones);
}
