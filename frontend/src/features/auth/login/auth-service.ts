import { api } from '../../../services/api';
import { API_URL } from '../../../lib/api-url';
import { STAFF_PERMISSIONS_KEY, STAFF_TOKEN_KEY, STAFF_USER_KEY } from '../../../lib/auth-session';
import type { LoginErrorCode, LoginForm, LoginResponse } from './login-types';

export class AuthRequestError extends Error {
  readonly requestId: string;
  constructor(message: string, requestId: string) {
    super(message);
    this.requestId = requestId;
    this.name = 'AuthRequestError';
  }
}

export async function loginRequest(input: LoginForm): Promise<LoginResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error('NETWORK_ERROR');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const code = (body.error ?? 'NETWORK_ERROR') as LoginErrorCode;
    throw new Error(code);
  }
  return (await res.json()) as LoginResponse;
}

export async function cambiarClaveRequest(actual: string, nueva: string): Promise<void> {
  const requestId = crypto.randomUUID();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  try {
    let res: Response;
    try {
      res = await fetch(`${API_URL}/auth/clave`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${leerToken() ?? ''}`,
          'X-Request-ID': requestId,
        },
        body: JSON.stringify({ actual, nueva }),
        signal: controller.signal,
      });
    } catch {
      throw new AuthRequestError(controller.signal.aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR', requestId);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new AuthRequestError(body.error ?? 'NETWORK_ERROR', requestId);
    }
  } finally {
    window.clearTimeout(timeout);
  }
}

async function passwordCodeRequest(path: string, payload: Record<string, string>): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(leerToken() ? { Authorization: `Bearer ${leerToken()}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'NETWORK_ERROR');
  }
}

export function solicitarRecuperacionClave(logeo: string): Promise<void> {
  return passwordCodeRequest('/auth/password-recovery/request', { logeo });
}

export function completarRecuperacionClave(logeo: string, token: string, nueva: string): Promise<void> {
  return passwordCodeRequest('/auth/password-recovery/complete', { logeo, token, nueva });
}

export function solicitarCambioClavePorCodigo(logeo: string): Promise<void> {
  return passwordCodeRequest('/auth/password-change/request', { logeo });
}

export function completarCambioClavePorCodigo(token: string, nueva: string): Promise<void> {
  return passwordCodeRequest('/auth/password-change/complete', { token, nueva });
}

export function guardarSesion(data: LoginResponse): void {
  localStorage.setItem(STAFF_TOKEN_KEY, data.token);
  localStorage.setItem(STAFF_USER_KEY, JSON.stringify(data.usuario));
  localStorage.setItem(STAFF_PERMISSIONS_KEY, JSON.stringify(data.permisos ?? []));
}

export function limpiarSesion(): void {
  localStorage.removeItem(STAFF_TOKEN_KEY);
  localStorage.removeItem(STAFF_USER_KEY);
  localStorage.removeItem(STAFF_PERMISSIONS_KEY);
}

export function leerToken(): string | null {
  return localStorage.getItem(STAFF_TOKEN_KEY);
}

export function leerPermisos(): string[] {
  const raw = localStorage.getItem(STAFF_PERMISSIONS_KEY);
  if (!raw) {
    return [];
  }
  try {
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? (arr as string[]) : [];
  } catch {
    return [];
  }
}

export function leerUsuario(): LoginResponse['usuario'] | null {
  const raw = localStorage.getItem(STAFF_USER_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as LoginResponse['usuario'];
  } catch {
    return null;
  }
}

export { api };
