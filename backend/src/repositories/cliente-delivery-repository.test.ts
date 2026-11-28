import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

import {
  crearDeliveryCliente,
  getDeliveriesCliente,
  getDeliveryComprobante,
  getDeliveryUbicacion,
} from './cliente-delivery-repository.js';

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
      p_combos: null,
    });
    expect(delivery).toEqual({ id: 41, pedidoId: 73, estado: 'P', costo: 7.5, costoConfirmado: false });
  });

  it('passes combos atomically via p_combos when provided', async () => {
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id_pedido: 90 }, error: null }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    mocks.from.mockReturnValue(query);
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id_pedidodelivery: 55, situacion: 'P', costo_envio: 6.0 }],
      error: null,
    });

    const delivery = await crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 1 }],
      combos: [{ comboId: 2, cantidad: 1, nota: 'Sin ají' }],
      direccion: 'Av. Lima 500',
      distritoId: 5,
      telefono: '912345678',
      costoEnvio: 6.0,
    }, '127.0.0.1', 1);

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_crear_delivery_cliente', expect.objectContaining({
      p_combos: [{ comboId: 2, cantidad: 1, nota: 'Sin ají' }],
    }));
    expect(delivery).toEqual({ id: 55, pedidoId: 90, estado: 'P', costo: 6.0, costoConfirmado: false });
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

  it.each([
    'DELIVERY_VALIDATION_ERROR',
    'DELIVERY_ITEMS_INVALID',
    'DELIVERY_COMBOS_INVALID',
  ])('preserves the specific validation code %s', async (code) => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: code },
    });

    await expect(crearDeliveryCliente({
      clienteId: 8,
      items: [{ productoId: 3, cantidad: 1 }],
      direccion: 'Av. Central 123',
      distritoId: 5,
      telefono: '987654321',
      costoEnvio: 7.5,
    }, '', 1)).rejects.toMatchObject({ code });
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

describe('getDeliveryUbicacion', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('returns combo lines and the order total even before a sale exists', async () => {
    const deliveryQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id_pedidodelivery: 13,
          id_pedido: 81,
          id_distrito: null,
          distrito: null,
          direccion_entrega: 'Calle 123',
          referencia: null,
          telefono_contacto: null,
          costo_envio: 5,
          costo_envio_confirmado: true,
          situacion: 'P',
          estado_solicitud: 'A',
          f_salida: null,
          f_entrega: null,
          lat_cliente: null,
          lng_cliente: null,
          lat_repartidor: null,
          lng_repartidor: null,
          f_ubicacion: null,
          id_empleado: null,
          repartidor: null,
          pedido: { id_cliente: 8 },
        },
        error: null,
      }),
    };
    deliveryQuery.select.mockReturnValue(deliveryQuery);
    deliveryQuery.eq.mockReturnValue(deliveryQuery);

    const itemsQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      neq: vi.fn(),
      is: vi.fn(),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({
          data: [{
            id_producto: 3,
            cantidad: 2,
            precio_unitario: 10,
            descuento: 0,
            sub_total: 20,
            nota_cocina: null,
            producto: { n_producto: 'Arroz chaufa' },
          }],
          error: null,
        }).then(resolve, reject),
    };
    itemsQuery.select.mockReturnValue(itemsQuery);
    itemsQuery.eq.mockReturnValue(itemsQuery);
    itemsQuery.neq.mockReturnValue(itemsQuery);
    itemsQuery.is.mockReturnValue(itemsQuery);

    const ventaQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    ventaQuery.select.mockReturnValue(ventaQuery);
    ventaQuery.eq.mockReturnValue(ventaQuery);

    const pedidoQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { total: 20 }, error: null }),
    };
    pedidoQuery.select.mockReturnValue(pedidoQuery);
    pedidoQuery.eq.mockReturnValue(pedidoQuery);

    const pagoQuery = {
      select: vi.fn(),
      eq: vi.fn(),
    };
    pagoQuery.select.mockReturnValue(pagoQuery);
    pagoQuery.eq.mockResolvedValue({ data: [], error: null });

    const metodoPagoQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn(),
    };
    metodoPagoQuery.select.mockReturnValue(metodoPagoQuery);
    metodoPagoQuery.eq.mockReturnValue(metodoPagoQuery);

    const comboQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn(),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({
          data: [{
            id_pedido_combo: 91,
            id_combo: 2,
            nombre_combo: 'Combo Navideño',
            cantidad: 1,
            precio_unitario: 35,
            subtotal: 35,
          }],
          error: null,
        }).then(resolve, reject),
    };
    comboQuery.select.mockReturnValue(comboQuery);
    comboQuery.eq.mockReturnValue(comboQuery);
    comboQuery.order.mockReturnValue(comboQuery);

    const readinessQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      neq: vi.fn(),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: [{ estado_preparacion: 'P' }], error: null }).then(resolve, reject),
    };
    readinessQuery.select.mockReturnValue(readinessQuery);
    readinessQuery.eq.mockReturnValue(readinessQuery);
    readinessQuery.neq.mockReturnValue(readinessQuery);

    let detallePedidoCalls = 0;
    mocks.from.mockImplementation((table: string) => {
      if (table === 'pedido_delivery') return deliveryQuery;
      if (table === 'detalle_pedido') {
        detallePedidoCalls += 1;
        return detallePedidoCalls === 1 ? itemsQuery : readinessQuery;
      }
      if (table === 'pedido_combo') return comboQuery;
      if (table === 'pedido') return pedidoQuery;
      if (table === 'venta') return ventaQuery;
      if (table === 'pago_venta') return pagoQuery;
      if (table === 'metodo_pago') return metodoPagoQuery;
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await getDeliveryUbicacion(13, 8);

    expect(itemsQuery.select).toHaveBeenCalledWith(
      'id_producto, cantidad, precio_unitario, descuento, sub_total, nota_cocina, producto:producto!fk_detpedido_producto(n_producto)',
    );
    expect(result?.items).toMatchObject([{ idProducto: 3, nombre: 'Arroz chaufa', cantidad: 2 }]);
    expect(result?.combos).toMatchObject([{
      idPedidoCombo: 91,
      nombre: 'Combo Navideño',
      cantidad: 1,
      precioUnitario: 35,
      subTotal: 35,
    }]);
    expect(result).toMatchObject({
      totalPedido: 20,
      montoPagado: 0,
      montoPorCobrar: 25,
      metodoPago: null,
    });
  });
});

describe('getDeliveryComprobante', () => {
    beforeEach(() => {
      mocks.from.mockReset();
    });

    it('loads the receipt fields from boleta for the customer-owned delivery', async () => {
      const deliveryQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id_pedido: 81 }, error: null }),
      };
      deliveryQuery.select.mockReturnValue(deliveryQuery);
      deliveryQuery.eq.mockReturnValue(deliveryQuery);

      const ventaQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id_venta: 21,
            total: 45,
            total_pagado: 45,
            f_venta: '2026-11-26T17:00:00Z',
            tipodocumento: '03',
          },
          error: null,
        }),
      };
      ventaQuery.select.mockReturnValue(ventaQuery);
      ventaQuery.eq.mockReturnValue(ventaQuery);

      const boletaQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            serie: 'B001',
            numero: '00000042',
            cliente_documento: '12345678',
            cliente_nombre: 'Cliente de prueba',
          },
          error: null,
        }),
      };
      boletaQuery.select.mockReturnValue(boletaQuery);
      boletaQuery.eq.mockReturnValue(boletaQuery);

      const pagosQuery = {
        select: vi.fn(),
        eq: vi.fn(),
      };
      pagosQuery.select.mockReturnValue(pagosQuery);
      pagosQuery.eq
        .mockReturnValueOnce(pagosQuery)
        .mockResolvedValueOnce({ data: [{ id_metodopago: 1, monto: 45 }], error: null });

      const metodoPagoQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { n_metodopago: 'YAPE' }, error: null }),
      };
      metodoPagoQuery.select.mockReturnValue(metodoPagoQuery);
      metodoPagoQuery.eq.mockReturnValue(metodoPagoQuery);

      const detalleQuery = {
        select: vi.fn(),
        eq: vi.fn(),
      };
      detalleQuery.select.mockReturnValue(detalleQuery);
      detalleQuery.eq
        .mockReturnValueOnce(detalleQuery)
        .mockResolvedValueOnce({
          data: [{
            id_producto: 3,
            cantidad: 2,
            precio_unitario: 20,
            descuento: 0,
            sub_total: 40,
            producto: { n_producto: 'Arroz chaufa' },
          }],
          error: null,
        });

      mocks.from.mockImplementation((table: string) => {
        if (table === 'pedido_delivery') return deliveryQuery;
        if (table === 'venta') return ventaQuery;
        if (table === 'boleta') return boletaQuery;
        if (table === 'pago_venta') return pagosQuery;
        if (table === 'metodo_pago') return metodoPagoQuery;
        if (table === 'detalle_pedido') return detalleQuery;
        throw new Error(`Unexpected table: ${table}`);
      });

      const result = await getDeliveryComprobante(13, 8);

      expect(deliveryQuery.select).toHaveBeenCalledWith('id_pedido, pedido!inner(id_cliente)');
      expect(ventaQuery.select).toHaveBeenCalledWith('id_venta, total, total_pagado, f_venta, tipodocumento');
      expect(boletaQuery.select).toHaveBeenCalledWith('serie, numero, cliente_documento, cliente_nombre');
      expect(mocks.from).not.toHaveBeenCalledWith('cliente');
      expect(result).toMatchObject({
        id_venta: 21,
        serie: 'B001',
        numero: '00000042',
        total: 45,
        total_pagado: 45,
        tipo_documento: '03',
        metodo_pago: 'YAPE',
        cliente_documento: '12345678',
        cliente_nombre: 'Cliente de prueba',
        items: [{ idProducto: 3, nombre: 'Arroz chaufa', cantidad: 2, subTotal: 40 }],
    });
    });

    it('loads invoice fields from factura for a customer-owned delivery', async () => {
    const makeSingleQuery = (data: unknown) => {
      const query = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
      };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      return query;
    };
    const makeListQuery = (data: unknown[]) => {
      const query = {
        select: vi.fn(),
        eq: vi.fn(),
        calls: 0,
      };
      query.select.mockReturnValue(query);
      query.eq.mockImplementation(() => {
        query.calls += 1;
        return query.calls === 2 ? Promise.resolve({ data, error: null }) : query;
      });
      return query;
    };
    const deliveryQuery = makeSingleQuery({ id_pedido: 81 });
    const ventaQuery = makeSingleQuery({
      id_venta: 21,
      total: 45,
      total_pagado: 45,
      f_venta: '2026-11-26T17:00:00Z',
      tipodocumento: '01',
    });
    const facturaQuery = makeSingleQuery({ serie: 'F001', numero: '00000042', id_empresa: 8 });
    const empresaQuery = makeSingleQuery({ ruc: '20123456789', razon_social: 'Cliente Empresa SAC' });
    const pagosQuery = makeListQuery([{ id_metodopago: 1, monto: 45 }]);
    const metodoPagoQuery = makeSingleQuery({ n_metodopago: 'YAPE' });
    const detalleQuery = makeListQuery([{
      id_producto: 3,
      cantidad: 2,
      precio_unitario: 20,
      descuento: 0,
      sub_total: 40,
      producto: { n_producto: 'Arroz chaufa' },
    }]);

    mocks.from.mockImplementation((table: string) => {
      if (table === 'pedido_delivery') return deliveryQuery;
      if (table === 'venta') return ventaQuery;
      if (table === 'factura') return facturaQuery;
      if (table === 'empresa') return empresaQuery;
      if (table === 'pago_venta') return pagosQuery;
      if (table === 'metodo_pago') return metodoPagoQuery;
      if (table === 'detalle_pedido') return detalleQuery;
      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(getDeliveryComprobante(13, 8)).resolves.toMatchObject({
      id_venta: 21,
      serie: 'F001',
      numero: '00000042',
      tipo_documento: '01',
      cliente_documento: '20123456789',
      cliente_nombre: 'Cliente Empresa SAC',
      metodo_pago: 'YAPE',
    });
    expect(facturaQuery.select).toHaveBeenCalledWith('serie, numero, id_empresa');
    expect(empresaQuery.select).toHaveBeenCalledWith('ruc, razon_social');
    expect(mocks.from).not.toHaveBeenCalledWith('boleta');
    });

    it('keeps the receipt unavailable when the sale exists but its boleta is not emitted yet', async () => {
      const deliveryQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id_pedido: 81 }, error: null }),
      };
      deliveryQuery.select.mockReturnValue(deliveryQuery);
      deliveryQuery.eq.mockReturnValue(deliveryQuery);

      const ventaQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id_venta: 21 }, error: null }),
      };
      ventaQuery.select.mockReturnValue(ventaQuery);
      ventaQuery.eq.mockReturnValue(ventaQuery);

      const boletaQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      };
      boletaQuery.select.mockReturnValue(boletaQuery);
      boletaQuery.eq.mockReturnValue(boletaQuery);

      mocks.from.mockImplementation((table: string) => {
        if (table === 'pedido_delivery') return deliveryQuery;
        if (table === 'venta') return ventaQuery;
        if (table === 'boleta') return boletaQuery;
        throw new Error(`Unexpected table before a receipt is issued: ${table}`);
      });

      await expect(getDeliveryComprobante(13, 8)).resolves.toBeNull();
      expect(mocks.from).toHaveBeenCalledTimes(3);
    });
});
