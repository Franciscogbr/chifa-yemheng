import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import {
  actualizarConfiguracionReservas,
  anularReserva,
  atenderReserva,
  capacidadMaximaMesaActiva,
  crearReserva,
  listarReservas,
  obtenerConfiguracionReservas,
  verificarDisponibilidad,
} from './reservas-repository.js';

function queryResult(result: { data: unknown; error: { message: string } | null }) {
  const query: Record<string, any> = {};
  for (const method of ['select', 'eq', 'order', 'limit', 'gte', 'lte', 'range', 'in', 'update']) {
    query[method] = vi.fn(() => query);
  }
  query.maybeSingle = vi.fn().mockResolvedValue(result);
  query.then = (resolve: (value: typeof result) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
}

beforeEach(() => {
  mocks.from.mockReset();
  mocks.rpc.mockReset();
});

describe('listarReservas', () => {
  it('marks reservations with an associated order in one batch query', async () => {
    const reservasQuery = queryResult({
      data: [
        {
          id_reserva: 17,
          id_cliente: 42,
          cliente: null,
          id_mesa: 9,
          mesa: { numero: '9' },
          f_reserva: '2026-11-20T18:00:00',
          n_personas: 2,
          observacion: null,
          situacion: 'A',
          adelanto: 0,
          feccre: '2026-11-19T17:00:00',
        },
        {
          id_reserva: 18,
          id_cliente: 43,
          cliente: null,
          id_mesa: 10,
          mesa: { numero: '10' },
          f_reserva: '2026-11-20T19:00:00',
          n_personas: 3,
          observacion: null,
          situacion: 'A',
          adelanto: 0,
          feccre: '2026-11-19T17:00:00',
        },
      ],
      error: null,
    });
    const pedidosQuery = queryResult({
      data: [
        { id_reserva: 17, facturado: 'N', anulado: 'N', estado: 'A' },
        { id_reserva: 18, facturado: 'S', anulado: 'N', estado: 'A' },
      ],
      error: null,
    });
    mocks.from.mockImplementation((table: string) => table === 'reserva' ? reservasQuery : pedidosQuery);

    await expect(listarReservas({ page: 1, limit: 20 }))
      .resolves.toMatchObject({
        data: [
          { id: 17, tienePedido: true, pedidoAbierto: true },
          { id: 18, tienePedido: true, pedidoAbierto: false },
        ],
      });

    expect(mocks.from).toHaveBeenNthCalledWith(2, 'pedido');
    expect(pedidosQuery.in).toHaveBeenCalledWith('id_reserva', [17, 18]);
  });

  it('marks a reservation with an annulled order as no longer in service', async () => {
    const reservasQuery = queryResult({
      data: [{
        id_reserva: 17,
        id_cliente: 42,
        cliente: null,
        id_mesa: 9,
        mesa: { numero: '9' },
        f_reserva: '2026-11-20T18:00:00',
        n_personas: 2,
        observacion: null,
        situacion: 'A',
        adelanto: 0,
        feccre: '2026-11-19T17:00:00',
      }],
      error: null,
    });
    const pedidosQuery = queryResult({
      data: [{ id_reserva: 17, facturado: 'N', anulado: 'S', estado: 'A' }],
      error: null,
    });
    mocks.from.mockImplementation((table: string) => table === 'reserva' ? reservasQuery : pedidosQuery);

    await expect(listarReservas({ page: 1, limit: 20 }))
      .resolves.toMatchObject({
        data: [{ id: 17, tienePedido: true, pedidoAbierto: false }],
      });
  });
});

describe('capacidadMaximaMesaActiva', () => {
  it('uses the largest active table capacity', async () => {
    const query = queryResult({
      data: { capacidad: 12 },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(capacidadMaximaMesaActiva()).resolves.toBe(12);
    expect(mocks.from).toHaveBeenCalledWith('mesa');
    expect(query.eq).toHaveBeenCalledWith('estado', 'A');
    expect(query.order).toHaveBeenCalledWith('capacidad', { ascending: false });
    expect(query.limit).toHaveBeenCalledWith(1);
  });

  it('returns zero when there are no active tables', async () => {
    mocks.from.mockReturnValue(queryResult({ data: null, error: null }));

    await expect(capacidadMaximaMesaActiva()).resolves.toBe(0);
  });
});

describe('configuración de reservas', () => {
  it('loads the configured lateness tolerance', async () => {
    const query = queryResult({
      data: { tolerancia_llegada_minutos: 20 },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(obtenerConfiguracionReservas()).resolves.toEqual({
      toleranciaLlegadaMinutos: 20,
    });
    expect(mocks.from).toHaveBeenCalledWith('reserva_configuracion');
    expect(query.eq).toHaveBeenCalledWith('id', 1);
  });

  it('updates the global tolerance without affecting reservation snapshots', async () => {
    const query = queryResult({
      data: { tolerancia_llegada_minutos: 30 },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(actualizarConfiguracionReservas(
      { toleranciaLlegadaMinutos: 30 },
      'admin',
    )).resolves.toEqual({ toleranciaLlegadaMinutos: 30 });
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({
      tolerancia_llegada_minutos: 30,
      actualizado_por: 'admin',
    }));
  });
});

describe('crearReserva', () => {
  it('creates a confirmed reservation with the configured arrival tolerance', async () => {
    const reservasDisponibilidad = queryResult({ data: [], error: null });
    const mesasDisponibilidad = queryResult({
      data: [{
        id_mesa: 7,
        numero: '7',
        capacidad: 4,
        estado: 'A',
        id_estadomesa: 1,
        ambiente: null,
      }],
      error: null,
    });
    const configuracionQuery = queryResult({
      data: { tolerancia_llegada_minutos: 20 },
      error: null,
    });
    const reservaInsert = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: {
          id_reserva: 91,
          id_cliente: 42,
          cliente: null,
          id_mesa: 7,
          mesa: { numero: '7' },
          f_reserva: '2099-12-31T23:30:00',
          n_personas: 2,
          observacion: null,
          situacion: 'C',
          adelanto: 0,
          feccre: '2026-11-30T12:00:00',
          tolerancia_llegada_minutos: 20,
        },
        error: null,
      }),
    };
    mocks.from
      .mockReturnValueOnce(reservasDisponibilidad)
      .mockReturnValueOnce(mesasDisponibilidad)
      .mockReturnValueOnce(configuracionQuery)
      .mockReturnValueOnce(reservaInsert);

    await expect(crearReserva({
      clienteId: 42,
      mesaId: 7,
      origen: 'PERSONAL',
      fecha: '2099-12-31',
      hora: '23:30',
      comensales: 2,
    }, 3, 'admin')).resolves.toMatchObject({
      id: 91,
      estado: 'C',
      toleranciaLlegadaMinutos: 20,
    });

    expect(reservaInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      id_mesa: 7,
      situacion: 'C',
      tolerancia_llegada_minutos: 20,
      adelanto: 0,
    }));
  });
});

describe('verificarDisponibilidad', () => {
  it('marks only the matching table occupied at the requested time', async () => {
    const reservas = queryResult({
      data: [{
        id_reserva: 31,
        id_mesa: 4,
        f_reserva: '2026-11-20T18:00:00',
        n_personas: 2,
        situacion: 'C',
      }],
      error: null,
    });
    const pedidos = queryResult({ data: [], error: null });
    const mesas = queryResult({
      data: [
        { id_mesa: 4, numero: '4', capacidad: 4, estado: 'A', id_estadomesa: 1, ambiente: null },
        { id_mesa: 5, numero: '5', capacidad: 6, estado: 'A', id_estadomesa: 1, ambiente: null },
      ],
      error: null,
    });
    mocks.from.mockImplementation((table: string) =>
      table === 'reserva' ? reservas : table === 'pedido' ? pedidos : mesas);

    await expect(verificarDisponibilidad({
      fecha: '2026-11-20',
      hora: '18:00',
      comensales: 2,
    })).resolves.toMatchObject([
      { mesaId: 4, disponible: false },
      { mesaId: 5, disponible: true },
    ]);
  });

  it('respects the 135-minute table-protection interval', async () => {
    const reservas = queryResult({
      data: [{
        id_reserva: 31,
        id_mesa: 4,
        f_reserva: '2026-11-20T17:46:00',
        n_personas: 2,
        situacion: 'C',
      }],
      error: null,
    });
    const pedidos = queryResult({ data: [], error: null });
    const mesas = queryResult({
      data: [{ id_mesa: 4, numero: '4', capacidad: 4, estado: 'A', id_estadomesa: 1, ambiente: null }],
      error: null,
    });
    mocks.from.mockImplementation((table: string) =>
      table === 'reserva' ? reservas : table === 'pedido' ? pedidos : mesas);

    await expect(verificarDisponibilidad({
      fecha: '2026-11-20',
      hora: '20:00',
      comensales: 2,
    })).resolves.toMatchObject([{ mesaId: 4, disponible: false }]);
  });
});

describe('atenderReserva', () => {
  it('registra la llegada sin asignar un canal de atención', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{
        id_reserva: 17,
        id_cliente: 42,
        id_mesa: 9,
        f_reserva: '2026-11-13T18:00:00',
        n_personas: 2,
        situacion: 'A',
        adelanto: 0,
        feccre: '2026-11-13T17:00:00',
        f_llegada: '2026-11-13T18:00:00',
        canal_atencion: null,
        cliente: null,
        mesa: { numero: '9' },
      }],
      error: null,
    });

    await expect(atenderReserva(17, 'empleado', 'terminal'))
      .resolves.toMatchObject({ id: 17, estado: 'A', canalAtencion: null });
    expect(mocks.rpc).toHaveBeenCalledWith('fn_registrar_llegada_reserva', {
      p_reserva: 17,
      p_canal: null,
      p_usuario: 'empleado',
      p_pc: 'terminal',
    });
  });
});

describe('anularReserva', () => {
  it('uses the atomic cancellation for the selected reservation and its client', async () => {
    const reservaQuery = queryResult({
      data: { id_cliente: 42 },
      error: null,
    });
    mocks.from.mockReturnValueOnce(reservaQuery);
    mocks.rpc.mockResolvedValueOnce({
      data: [{
        id_reserva: 17,
        id_cliente: 42,
        id_mesa: 9,
        f_reserva: '2026-11-20T18:00:00',
        n_personas: 2,
        situacion: 'X',
        adelanto: 0,
        feccre: '2026-11-19T17:00:00',
        cliente: null,
        mesa: { numero: '9' },
      }],
      error: null,
    });

    await expect(anularReserva(17, 'empleado', 'terminal'))
      .resolves.toMatchObject({ id: 17, clienteId: 42, mesaId: 9, estado: 'X' });

    expect(reservaQuery.eq).toHaveBeenCalledWith('id_reserva', 17);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_cancelar_reserva_cliente', {
      p_reserva: 17,
      p_cliente: 42,
      p_usuario: 'empleado',
      p_pc: 'terminal',
    });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('surfaces a conflict when the selected reservation has an associated order', async () => {
    mocks.from.mockReturnValueOnce(queryResult({
      data: { id_cliente: 42 },
      error: null,
    }));
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'RESERVA_CON_PEDIDO' },
    });

    await expect(anularReserva(17, 'empleado', 'terminal'))
      .rejects.toThrow('RESERVA_CON_PEDIDO');
  });
});
