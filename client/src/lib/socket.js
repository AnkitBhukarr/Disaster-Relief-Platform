import { io } from 'socket.io-client';

const BASE = import.meta.env.VITE_API_URL || undefined;

let socket = null;

// Reconnect after login/logout so the server re-reads the session cookie and assigns rooms.
export function getSocket() {
  if (!socket) socket = io(BASE, { withCredentials: true, transports: ['websocket', 'polling'] });
  return socket;
}

export function resetSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  return getSocket();
}
