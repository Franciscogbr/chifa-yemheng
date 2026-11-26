import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

import { crearDeliveryCliente, getDeliveriesCliente } from './cliente-delivery-repository.js';

describe('crearDeliveryCliente', () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.from.mockReset();
  });

  it('creates the order and delivery through one atomic RPC', async () => {
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id_pedido: 73 }, error: null }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    mocks.from.mockReturnValue(query);
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id_pedidodelivery: 41, situacion: 'P', costo_envio: 7.5 }],
      error: null,
    });

    const delivery = await crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 2, nota: 'Sin cebolla' }],
      direccion: 'Av. Central 123',
      distritoId: 5,
      referencia: 'Frente al parque',
      telefono: '987654321',
      costoEnvio: 7.5,
      latCliente: -12.04,
      lngCliente: -77.03,
    }, '127.0.0.1', 1);

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_crear_delivery_cliente', {
      p_cliente: 8,
      p_usuario: 1,
      p_distrito: 5,
      p_direccion: 'Av. Central 123',
      p_referencia: 'Frente al parque',
      p_telefono: '987654321',
      p_costo_envio: 7.5,
      p_lat_cliente: -12.04,
      p_lng_cliente: -77.03,
      p_items: [{ productoId: 3, cantidad: 2, nota: 'Sin cebolla' }],
      p_pc: '127.0.0.1',
    });
    expect(delivery).toEqual({ id: 41, pedidoId: 73, estado: 'P', costo: 7.5, costoConfirmado: false });
  });

  it('returns a business error when an item is unavailable', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Producto no disponible.' },
    });

    await expect(crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 1 }],
      direccion: 'Av. Central 123',
      distritoId: 5,
      telefono: '987654321',
      costoEnvio: 7.5,
    }, '', 1)).rejects.toMatchObject({ code: 'PRODUCTO_NO_DISPONIBLE' });
  });

  it('identifies when the autoservice database user is not ready', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'AUTOSERVICIO_USER_NOT_READY' },
    });

    await expect(crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 1 }],
      direccion: 'Av. Central 123',
      distritoId: 5,
      telefono: '987654321',
      costoEnvio: 7.5,
    }, '', 1)).rejects.toMatchObject({ code: 'AUTOSERVICIO_USER_NOT_READY' });
  });

  it('returns a conflict when the customer already has an active delivery', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "uq_pedido_delivery_cliente_activo"',
      },
    });

    await expect(crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 1 }],
      direccion: 'Av. Central 123',
      distritoId: 5,
      telefono: '987654321',
      costoEnvio: 7.5,
    }, '', 1)).rejects.toMatchObject({ code: 'DELIVERY_ACTIVE_EXISTS' });
  });

  it('separates the open delivery from rejected and completed orders', async () => {
    const row = (id: number, situacion: string, estado_solicitud: string) => ({
      id_pedidodelivery: id,
      id_pedido: id + 100,
      id_distrito: null,
      distrito: null,
      direccion_entrega: 'Av. Central 123',
      referencia: null,
      telefono_contacto: '987654321',
      id_empleado: null,
      repartidor: null,
      costo_envio: 5,
      costo_envio_confirmado: true,
      situacion,
      estado_solicitud,
      feccre: '2026-11-24T12:00:00Z',
      lat_cliente: null,
      lng_cliente: null,
      lat_repartidor: null,
      lng_repartidor: null,
      f_ubicacion: null,
      f_salida: null,
      f_entrega: null,
      pedido: { id_cliente: 8, total: 40 },
    });
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn().mockResolvedValue({
        data: [
          row(1, 'P', 'P'),
          row(2, 'P', 'R'),
          row(3, 'E', 'A'),
        ],
        error: null,
      }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    mocks.from.mockReturnValue(query);

    const result = await getDeliveriesCliente(8);

    expect(result.activo).toMatchObject({ id: 1, estadoSolicitud: 'P', totalPedido: 40 });
    expect(result.historial.map((delivery) => delivery.id)).toEqual([2, 3]);
  });
});
