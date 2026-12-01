import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  obtenerService: vi.fn(),
}));

vi.mock('../../services/mesas-service.js', () => ({
  actualizarAmbienteService: vi.fn(),
  actualizarService: vi.fn(),
  ambientesService: vi.fn(),
  cambiarEstadoAmbienteService: vi.fn(),
  cambiarEstadoService: vi.fn(),
  clientesMesaService: vi.fn(),
  crearAmbienteService: vi.fn(),
  crearService: vi.fn(),
  listarService: vi.fn(),
  obtenerPorQrService: vi.fn(),
  obtenerService: mocks.obtenerService,
  ocupacionService: vi.fn(),
}));

vi.mock('../../config/supabase.js', () => ({ supabase: {} }));

import { getMesa } from '../mesas-controller.js';

function makeResponse(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('getMesa', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['NaN', 'abc', '1.5', '0', '-1', '9007199254740992'])(
    'rejects invalid mesa id %s before querying the repository',
    async (id) => {
      const response = makeResponse();
      const request = { params: { id } } as unknown as Request;

      await getMesa(request, response);

      expect(response.status).toHaveBeenCalledWith(400);
      expect(response.json).toHaveBeenCalledWith({ error: 'VALIDATION_ERROR' });
      expect(mocks.obtenerService).not.toHaveBeenCalled();
    },
  );
});
