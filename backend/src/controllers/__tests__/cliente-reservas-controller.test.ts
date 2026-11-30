import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  verify: vi.fn(),
  capacidadMaximaMesaActiva: vi.fn(),
  disponibilidad: vi.fn(),
  obtenerConfiguracion: vi.fn(),
  registrarAdelanto: vi.fn(),
}));

vi.mock('../../config/supabase.js', () => ({
  supabase: { from: mocks.from },
}));

vi.mock('jsonwebtoken', () => ({
  default: { verify: mocks.verify },
}));

vi.mock('../../services/reservas-service.js', () => ({
  capacidadMaximaMesaActivaService: mocks.capacidadMaximaMesaActiva,
  disponibilidadService: mocks.disponibilidad,
  obtenerConfiguracionReservasService: mocks.obtenerConfiguracion,
  registrarAdelantoReservaService: mocks.registrarAdelanto,
}));

import {
  getClienteReservaDisponibilidad,
  getMisReservasCli,
  postClienteReserva,
} from '../cliente-reservas-controller.js';

function queryResult(result: { data: unknown; error: { message: string } | null }) {
  const query: Record<string, any> = {};
  for (const method of ['select', 'eq', 'order', 'in']) {
    query[method] = vi.fn(() => query);
  }
  query.then = (resolve: (value: typeof result) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
}

function makeRequest(body?: unknown): Request {
  return { headers: { authorization: 'Bearer cliente-token' }, body } as unknown as Request;
}

function makeResponse(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('getMisReservasCli', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockReturnValue({ sub: 42, rol: 'CLIENTE' });
  });

  it('marks paid reservation orders as closed in the customer response', async () => {
    const reservasQuery = queryResult({
      data: [
        {
          id_reserva: 17,
          id_mesa: 3,
          f_reserva: '2026-11-19T07:15:00',
          n_personas: 2,
          situacion: 'A',
          mesa: { numero: '03' },
        },
        {
          id_reserva: 18,
          id_mesa: 4,
          f_reserva: '2026-11-19T08:00:00',
          n_personas: 2,
          situacion: 'A',
          mesa: { numero: '04' },
        },
      ],
      error: null,
    });
    const pedidosQuery = queryResult({
      data: [
        { id_reserva: 17, id_pedido: 71, facturado: 'S' },
        { id_reserva: 18, id_pedido: 72, facturado: 'N' },
      ],
      error: null,
    });
    mocks.from.mockImplementation((table: string) => table === 'reserva' ? reservasQuery : pedidosQuery);

    const response = makeResponse();
    await getMisReservasCli(makeRequest(), response);

    expect(response.json).toHaveBeenCalledWith([
      expect.objectContaining({ id_reserva: 17, pedido_id: 71, pedido_cerrado: true }),
      expect.objectContaining({ id_reserva: 18, pedido_id: 72, pedido_cerrado: false }),
    ]);
  });
});

describe('postClienteReserva', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockReturnValue({ sub: 42, rol: 'CLIENTE', email: 'cliente@test.local' });
    mocks.capacidadMaximaMesaActiva.mockResolvedValue(8);
    mocks.disponibilidad.mockResolvedValue([]);
    mocks.obtenerConfiguracion.mockResolvedValue({ toleranciaLlegadaMinutos: 20 });
    mocks.registrarAdelanto.mockResolvedValue(undefined);
  });

  it('rejects a reservation request when no suitable table is available', async () => {
    const clienteQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id_cliente: 42 }, error: null }),
    };
    const reservaQuery = { insert: vi.fn() };
    mocks.from.mockImplementation((table: string) => (table === 'cliente' ? clienteQuery : reservaQuery));

    const response = makeResponse();
    await postClienteReserva(makeRequest({
      fecha: '2099-12-31',
      hora: '23:30',
      comensales: 2,
      mesaId: 7,
      adelanto: 0,
    }), response);

    expect(mocks.disponibilidad).toHaveBeenCalledWith({
      fecha: '2099-12-31',
      hora: '23:30',
      comensales: 2,
    });
    expect(reservaQuery.insert).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({ error: 'MESA_NO_DISPONIBLE' });
  });

  it('creates an automatically confirmed reservation with the current arrival tolerance', async () => {
    mocks.disponibilidad.mockResolvedValue([{ mesaId: 7, disponible: true }]);
    const clienteQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id_cliente: 42 }, error: null }),
    };
    const reservaQuery = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { id_reserva: 91, situacion: 'C' }, error: null }),
    };
    mocks.from.mockImplementation((table: string) => (table === 'cliente' ? clienteQuery : reservaQuery));

    const response = makeResponse();
    await postClienteReserva(makeRequest({
      fecha: '2099-12-31',
      hora: '23:30',
      comensales: 2,
      mesaId: 7,
      adelanto: 0,
    }), response);

    expect(reservaQuery.insert).toHaveBeenCalledWith(expect.objectContaining({
      id_mesa: 7,
      f_reserva: '2099-12-31T23:30:00',
      situacion: 'C',
      tolerancia_llegada_minutos: 20,
    }));
    expect(mocks.registrarAdelanto).toHaveBeenCalledWith(0, 'cliente@test.local', expect.any(String));
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it('requires the customer to choose a table before creating the reservation', async () => {
    const clienteQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id_cliente: 42 }, error: null }),
    };
    const reservaQuery = { insert: vi.fn() };
    mocks.from.mockImplementation((table: string) => (table === 'cliente' ? clienteQuery : reservaQuery));

    const response = makeResponse();
    await postClienteReserva(makeRequest({
      fecha: '2099-12-31',
      hora: '23:30',
      comensales: 2,
    }), response);

    expect(mocks.disponibilidad).not.toHaveBeenCalled();
    expect(reservaQuery.insert).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: 'MESA_NO_SELECCIONADA' });
  });

  it('returns the table options with availability for the customer selection modal', async () => {
    const mesas = [{ mesaId: 7, numero: '7', capacidad: 4, ambiente: 'Salón', disponible: true }];
    mocks.disponibilidad.mockResolvedValue(mesas);
    const response = makeResponse();
    const request = {
      query: { fecha: '2099-12-31', hora: '23:30', comensales: '2' },
    } as unknown as Request;

    await getClienteReservaDisponibilidad(request, response);

    expect(response.json).toHaveBeenCalledWith({
      capacidadMaxima: 8,
      disponible: true,
      mesas,
    });
  });
});
