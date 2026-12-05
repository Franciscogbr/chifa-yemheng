import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  rpcLogin: vi.fn(),
  rpcPermisos: vi.fn(),
  leerEstadoSesion: vi.fn(),
}));

vi.mock('../repositories/auth-repository.js', () => ({
  leerEstadoUsuario: vi.fn(),
  leerEstadoSesion: mocks.leerEstadoSesion,
  rpcCambiarClave: vi.fn(),
  rpcCompletarCambioClaveTemporal: vi.fn(),
  rpcLogin: mocks.rpcLogin,
  rpcPermisos: mocks.rpcPermisos,
  sincronizarClaveAuthPersonal: vi.fn(),
}));

import { env } from '../config/env.js';
import { loginService, tipoPrincipal } from './auth-service.js';

describe('auth-service roles delivery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('normalizes the legacy REPARTIDOR type to DELIVERY in the session', async () => {
    mocks.rpcLogin.mockResolvedValue({
      ok: true,
      id_usuario: 12,
      logeo: 'repartidor',
      tipo_usuario: 'REPARTIDOR',
      empleado: 'Repartidor de prueba',
      cargo: 'REPARTIDOR',
      mensaje: 'Acceso correcto',
    });
    mocks.rpcPermisos.mockResolvedValue([{ clave: 'DELIVERY_VER' }]);
    mocks.leerEstadoSesion.mockResolvedValue({
      authVersion: 1,
      estado: 'A',
      bloqueado: 'N',
      debeCambiarClave: false,
      empleado: { id: 21, estado: 'A', f_cese: null },
    });

    const response = await loginService({ logeo: 'repartidor', clave: 'password' });
    const token = jwt.verify(response.token, env.JWT_SECRET) as jwt.JwtPayload & {
      tipo: string;
      roles: string[];
    };

    expect(response.usuario.tipo).toBe('DELIVERY');
    expect(response.roles).toEqual(['DELIVERY']);
    expect(response.rutaInicial).toBe('/repartidor/mis-entregas');
    expect(token).toMatchObject({ tipo: 'DELIVERY', roles: ['DELIVERY'] });
    expect((token.exp ?? 0) - (token.iat ?? 0)).toBe(12 * 60 * 60);
  });

  it('normalizes legacy role names when choosing the principal type', () => {
    expect(tipoPrincipal([' repartidor '])).toBe('DELIVERY');
  });

  it('sends ALMACENERO directly to inventory', async () => {
    mocks.rpcLogin.mockResolvedValue({
      ok: true,
      id_usuario: 18,
      logeo: 'almacen',
      tipo_usuario: 'ALMACENERO',
      empleado: 'Almacenero de prueba',
      cargo: 'ALMACENERO',
      mensaje: 'Acceso correcto',
    });
    mocks.rpcPermisos.mockResolvedValue([{ clave: 'INV_VER' }]);
    mocks.leerEstadoSesion.mockResolvedValue({
      authVersion: 1,
      estado: 'A',
      bloqueado: 'N',
      debeCambiarClave: false,
      empleado: { id: 27, estado: 'A', f_cese: null },
    });

    const response = await loginService({ logeo: 'almacen', clave: 'password' });

    expect(response.rutaInicial).toBe('/admin/inventario');
  });
});
