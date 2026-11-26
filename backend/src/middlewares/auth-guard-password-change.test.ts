import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { authGuard } from './auth-guard.js';
import { env } from '../config/env.js';

const mocks = vi.hoisted(() => ({
  leerEstadoSesion: vi.fn(),
}));

vi.mock('../repositories/auth-repository.js', () => ({
  leerEstadoSesion: mocks.leerEstadoSesion,
}));

const payload = {
  sub: 8,
  logeo: 'usuario',
  tipo: 'MOZO',
  roles: ['MOZO'],
  permisos: [],
  authVersion: 0,
  debeCambiarClave: true,
};

function request(path: string, method: string, baseUrl: string) {
  return {
    headers: { authorization: `Bearer ${jwt.sign(payload, 'password-change-test-secret')}` },
    path,
    method,
    baseUrl,
  };
}

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
}

describe('authGuard con cambio de clave obligatorio', () => {
  beforeEach(() => {
    mocks.leerEstadoSesion.mockReset();
    mocks.leerEstadoSesion.mockResolvedValue({
      authVersion: 0,
      estado: 'A',
      bloqueado: 'N',
      debeCambiarClave: true,
      empleado: { id: 8, estado: 'A', f_cese: null },
    });
    vi.spyOn(env, 'JWT_SECRET', 'get').mockReturnValue('password-change-test-secret');
  });

  it('rechaza rutas del sistema hasta completar el cambio', async () => {
    const res = response();
    const next = vi.fn();

    await authGuard(request('/usuarios', 'GET', '/api/v1/seguridad') as never, res as never, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'PASSWORD_CHANGE_REQUIRED' });
    expect(next).not.toHaveBeenCalled();
  });

  it('permite exclusivamente el endpoint de cambio de clave', async () => {
    const res = response();
    const next = vi.fn();

    await authGuard(request('/clave', 'PATCH', '/api/v1/auth') as never, res as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });
});
