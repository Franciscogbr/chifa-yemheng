import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getParametrosNegocio: vi.fn(),
}));

vi.mock('../repositories/delivery-repository.js', () => ({
  getParametrosNegocio: mocks.getParametrosNegocio,
}));

import { qrOrderLocationGuard } from './qr-order-location-guard.js';

function makeRequest(body: unknown): Request {
  return { body } as Request;
}

function makeResponse(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

const local = { latLocal: -12.0464, lngLocal: -77.0428, radioPedidoQrMetros: 40 };

function latitudADistancia(metros: number): number {
  const desplazamientoEnRadianes = metros / 6_371_000;
  return local.latLocal + (desplazamientoEnRadianes * 180) / Math.PI;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getParametrosNegocio.mockResolvedValue(local);
});

describe('qrOrderLocationGuard', () => {
  it('requires a location before QR order operations', async () => {
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({}), response, next);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: 'UBICACION_REQUERIDA' });
    expect(mocks.getParametrosNegocio).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('allows a verified location inside the configured 40-meter radius', async () => {
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: latitudADistancia(38.9), longitud: local.lngLocal, precisionMetros: 1 },
    }), response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).not.toHaveBeenCalled();
  });

  it('blocks a location just beyond the configured 40-meter radius', async () => {
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: latitudADistancia(40.1), longitud: local.lngLocal, precisionMetros: 0 },
    }), response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith({ error: 'FUERA_DE_RANGO_QR' });
    expect(next).not.toHaveBeenCalled();
  });

  it('uses the configured QR radius instead of the default', async () => {
    mocks.getParametrosNegocio.mockResolvedValue({ ...local, radioPedidoQrMetros: 100 });
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: latitudADistancia(99), longitud: local.lngLocal, precisionMetros: 0 },
    }), response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).not.toHaveBeenCalled();
  });

  it('blocks locations whose reported accuracy cannot confirm the radius', async () => {
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: local.latLocal, longitud: local.lngLocal, precisionMetros: 41 },
    }), response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith({ error: 'UBICACION_IMPRECISA' });
    expect(next).not.toHaveBeenCalled();
  });

  it('fails closed until the local coordinates are configured', async () => {
    mocks.getParametrosNegocio.mockResolvedValue({
      latLocal: null,
      lngLocal: null,
    });
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: local.latLocal, longitud: local.lngLocal, precisionMetros: 10 },
    }), response, next);

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({ error: 'UBICACION_LOCAL_NO_CONFIGURADA' });
    expect(next).not.toHaveBeenCalled();
  });

  it('fails closed when the QR radius is missing or invalid', async () => {
    mocks.getParametrosNegocio.mockResolvedValue({ ...local, radioPedidoQrMetros: null });
    const response = makeResponse();
    const next = vi.fn() as NextFunction;

    await qrOrderLocationGuard(makeRequest({
      ubicacion: { latitud: local.latLocal, longitud: local.lngLocal, precisionMetros: 1 },
    }), response, next);

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({ error: 'RADIO_PEDIDO_QR_NO_CONFIGURADO' });
    expect(next).not.toHaveBeenCalled();
  });
});
