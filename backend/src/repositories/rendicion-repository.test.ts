import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import {
  avisarEntregaEfectivo,
  listarPendientesRendicion,
  registrarRendicion,
} from './rendicion-repository.js';

function queryResult(data: unknown, error: unknown = null) {
  const query: Record<string, unknown> = {};
  const chain = vi.fn(() => query);
  for (const method of ['select', 'eq', 'in', 'ilike', 'order', 'gte', 'lt', 'range', 'update']) {
    query[method] = chain;
  }
  query.maybeSingle = vi.fn().mockResolvedValue({ data, error });
  query.single = vi.fn().mockResolvedValue({ data, error });
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error, count: Array.isArray(data) ? data.length : null }).then(resolve, reject);
  return query;
}

describe('rendición de delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('suma solo los pagos en efectivo y no vuelve a sumar el costo de envío', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'pedido_delivery') {
        return queryResult([{
          id_pedidodelivery: 41,
          id_pedido: 72,
          direccion_entrega: 'Av. Central 123',
          f_entrega: '2026-11-26T10:00:00Z',
          f_no_rendido: null,
          motivo_no_rendido: null,
          costo_envio: 3.5,
          pedido: {
            cliente: { persona: { nombre: 'Ana', ap_paterno: 'Rojas' } },
            venta: [{
              id_venta: 99,
              pago_venta: [
                { monto: 18.5, metodo_pago: { n_metodopago: 'Efectivo', afecta_efectivo: 'S' } },
                { monto: 7, metodo_pago: { n_metodopago: 'Yape', afecta_efectivo: 'N' } },
              ],
            }],
          },
        }]);
      }
      return queryResult([]);
    });

    const pendientes = await listarPendientesRendicion(12);

    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({
      pedidoId: 72,
      total: 18.5,
      metodoPago: 'Efectivo',
      estadoRendicion: 'P',
    });
  });

  it('registra el lote con una sola llamada transaccional y rechaza pedidos repetidos', async () => {
    mocks.rpc.mockResolvedValue({
      data: { id: 8, estado: 'Rendido', diferencia: 0, totalEsperado: 18.5 },
      error: null,
    });

    await expect(registrarRendicion(
      { repartidorId: 12, pedidoIds: [72], montoEntregado: 18.5 },
      4,
      'cajero',
      '127.0.0.1',
    )).resolves.toEqual({
      id: 8,
      estado: 'Rendido',
      diferencia: 0,
      totalEsperado: 18.5,
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_registrar_rendicion_delivery', expect.objectContaining({
      p_id_empleado: 12,
      p_pedido_ids: [72],
      p_monto_entregado: 18.5,
      p_id_usuario: 4,
    }));

    await expect(registrarRendicion(
      { repartidorId: 12, pedidoIds: [72, 72], montoEntregado: 18.5 },
      4,
      'cajero',
    )).rejects.toThrow('VALIDATION_ERROR');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it('conserva la diferencia y observación cuando Caja recibe un monto distinto', async () => {
    mocks.rpc.mockResolvedValue({
      data: { id: 9, estado: 'Observado', diferencia: -5, totalEsperado: 23.5 },
      error: null,
    });

    await expect(registrarRendicion(
      {
        repartidorId: 12,
        pedidoIds: [72],
        montoEntregado: 18.5,
        observaciones: 'Faltan S/ 5 por aclarar',
      },
      4,
      'cajero',
    )).resolves.toMatchObject({ estado: 'Observado', diferencia: -5 });
    expect(mocks.rpc).toHaveBeenCalledWith('fn_registrar_rendicion_delivery', expect.objectContaining({
      p_monto_entregado: 18.5,
      p_observaciones: 'Faltan S/ 5 por aclarar',
    }));
  });

  it('envía el aviso del repartidor mediante su RPC atómico', async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });

    await expect(avisarEntregaEfectivo(41, 12, 8, 'repartidor', '127.0.0.1')).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledWith('fn_avisar_entrega_efectivo_delivery', {
      p_id_pedidodelivery: 41,
      p_id_empleado: 12,
      p_id_usuario: 8,
      p_logeo: 'repartidor',
      p_pc: '127.0.0.1',
    });
  });
});
