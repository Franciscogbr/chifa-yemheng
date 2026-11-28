import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import {
  aperturaDeParam,
  aperturaDeVentaParam,
  requireTurnoPropio,
} from '../../../../middlewares/turno-guard.js';
import type { AuthenticatedRequest } from '../../../../middlewares/auth-guard.js';

const mocks = vi.hoisted(() => ({
  aperturaPerteneceAUsuario: vi.fn(),
  aperturaDeVenta: vi.fn(),
}));

vi.mock('../../../../repositories/caja-repository.js', () => ({
  aperturaPerteneceAUsuario: mocks.aperturaPerteneceAUsuario,
  aperturaDeVenta: mocks.aperturaDeVenta,
}));

function crearReq(overrides: Record<string, unknown> = {}): AuthenticatedRequest {
  return {
    params: {},
    user: { sub: 10, tipo: 'CAJERO', roles: ['CAJERO'] },
    ...overrides,
  } as unknown as AuthenticatedRequest;
}

function crearRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response & { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> };
}

describe('Caja blanca - turno-guard (anti-IDOR de cajeros)', () => {
  let next: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mocks.aperturaPerteneceAUsuario.mockReset();
    mocks.aperturaDeVenta.mockReset();
    next = vi.fn();
  });

  it('ADMINISTRADOR tiene acceso global sin consultar la BD', async () => {
    const req = crearReq({ user: { sub: 1, tipo: 'ADMINISTRADOR', roles: ['ADMINISTRADOR'] } });
    const res = crearRes();

    await requireTurnoPropio(() => 99)(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(mocks.aperturaPerteneceAUsuario).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('SUPERVISOR (por arreglo de roles) tiene acceso global', async () => {
    const req = crearReq({ user: { sub: 2, tipo: 'EMPLEADO', roles: ['SUPERVISOR'] } });
    const res = crearRes();

    await requireTurnoPropio(() => 5)(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(mocks.aperturaPerteneceAUsuario).not.toHaveBeenCalled();
  });

  it('CAJERO puede acceder a su propia apertura', async () => {
    mocks.aperturaPerteneceAUsuario.mockResolvedValue(true);
    const req = crearReq();
    const res = crearRes();

    await requireTurnoPropio(() => 7)(req, res, next);

    expect(mocks.aperturaPerteneceAUsuario).toHaveBeenCalledWith(7, 10);
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('CAJERO recibe 403 al intentar acceder a una apertura ajena', async () => {
    mocks.aperturaPerteneceAUsuario.mockResolvedValue(false);
    const req = crearReq();
    const res = crearRes();

    await requireTurnoPropio(() => 7)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'TURNO_NO_AUTORIZADO' });
    expect(next).not.toHaveBeenCalled();
  });

  it('responde 404 cuando la apertura no es válida', async () => {
    const req = crearReq();
    const res = crearRes();

    await requireTurnoPropio(() => null)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'TURNO_NO_ENCONTRADO' });
    expect(mocks.aperturaPerteneceAUsuario).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('responde 503 cuando la verificación de pertenencia falla', async () => {
    mocks.aperturaPerteneceAUsuario.mockRejectedValue(new Error('database unavailable'));
    const req = crearReq();
    const res = crearRes();

    await requireTurnoPropio(() => 7)(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({ error: 'AUTHORIZATION_STATE_UNAVAILABLE' });
    expect(next).not.toHaveBeenCalled();
  });

  describe('resolvers de apertura', () => {
    it('aperturaDeParam prioriza :aperturaId y cae a :id', () => {
      expect(aperturaDeParam({ params: { aperturaId: '3' } } as unknown as Request)).toBe(3);
      expect(aperturaDeParam({ params: { id: '4' } } as unknown as Request)).toBe(4);
      expect(aperturaDeParam({ params: {} } as unknown as Request)).toBeNull();
      expect(aperturaDeParam({ params: { id: 'abc' } } as unknown as Request)).toBeNull();
    });

    it('aperturaDeVentaParam resuelve la apertura de la venta', async () => {
      mocks.aperturaDeVenta.mockResolvedValue(15);

      await expect(
        aperturaDeVentaParam({ params: { id: '20' } } as unknown as Request),
      ).resolves.toBe(15);
      expect(mocks.aperturaDeVenta).toHaveBeenCalledWith(20);
    });

    it('aperturaDeVentaParam retorna null si el id es inválido', async () => {
      await expect(
        aperturaDeVentaParam({ params: { id: 'x' } } as unknown as Request),
      ).resolves.toBeNull();
      expect(mocks.aperturaDeVenta).not.toHaveBeenCalled();
    });
  });
});
