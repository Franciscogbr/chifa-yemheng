export const APP_SESSION_STARTED_KEY = 'chifa.app.session-started';
export const STAFF_TOKEN_KEY = 'chifa.token';
export const STAFF_USER_KEY = 'chifa.user';
export const STAFF_PERMISSIONS_KEY = 'chifa.permisos';
export const CLIENT_TOKEN_KEY = 'chifa.cliente.token';
export const CLIENT_USER_KEY = 'chifa.cliente.user';

const AUTH_STORAGE_KEYS = [
  STAFF_TOKEN_KEY,
  STAFF_USER_KEY,
  STAFF_PERMISSIONS_KEY,
  CLIENT_TOKEN_KEY,
  CLIENT_USER_KEY,
];

export function clearPersistedAuthOnNewTab(): void {
  if (sessionStorage.getItem(APP_SESSION_STARTED_KEY) === '1') return;

  sessionStorage.setItem(APP_SESSION_STARTED_KEY, '1');
  for (const key of AUTH_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
  sessionStorage.removeItem('chifa.cliente.modo');
  sessionStorage.removeItem('chifa.cliente.mesa.qr-validado');
}
