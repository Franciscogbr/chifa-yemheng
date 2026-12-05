import { describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

import {
  abrirOUnirseComandaQR,
  configurarModoPagoMesa,
  elegirCanalReservaCliente,
  elegirCanalReservaClientePorMesa,
  obtenerAtencionReservaCliente,
  listarPedidos,
  listarPedidosCocina,
  listarPedidosPorCobrar,
  registrarParticipanteMesa,
  unirseComandaReservaQr,
} from './pedidos-repository.js';

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.from.mockReset();
});

describe('listarPedidos de mesa', () => {
  it('incluye los detalles activos e inactivos para decidir si la mesa puede liberarse', async () => {
    const crearConsulta = (result: { data: unknown[]; error: null; count?: number }) => {
      const query = {
        select: vi.fn(),
        eq: vi.fn(),
        in: vi.fn(),
        order: vi.fn(),
        range: vi.fn(),
        then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.in.mockReturnValue(query);
      query.order.mockReturnValue(query);
      query.range.mockReturnValue(query);
      return query;
    };
    const consultas = {
      pedido: crearConsulta({
        data: [{
          id_pedido: 7,
          numero_pedido: 'PED-007',
          id_cliente: null,
          id_mesa: 3,
          id_tipopedido: 1,
          canal_origen: 'PRESENCIAL',
          modo_pago_mesa: 'POR_CONSUMO',
          id_estadopedido: 1,
          id_usuario: 2,
          id_empleado: null,
          f_pedido: '2026-11-23T12:00:00',
          f_cierre: null,
          n_comensales: 2,
          subtotal: 0,
          descuento: 0,
          servicio: 0,
          igv: 0,
          total: 0,
          facturado: 'N',
          anulado: 'N',
          motivo_anulacion: null,
          observacion: null,
          estado: 'A',
          tipo_pedido: { n_tipopedido: 'Mesa' },
          estado_pedido: { descripcion: 'ABIERTO' },
          mesa: { numero: '3' },
        }],
        error: null,
        count: 1,
      }),
      pedido_participante: crearConsulta({ data: [], error: null }),
      detalle_pedido: crearConsulta({
        data: [
          {
            id_detallepedido: 10,
            id_pedido: 7,
            id_producto: 2,
            cantidad: 1,
            precio_unitario: 12,
            descuento: 0,
            sub_total: 12,
            nota_cocina: null,
            estado_preparacion: 'P',
            es_cortesia: 'N',
            f_solicitud: '2026-11-23T12:01:00',
            f_atencion: null,
            f_entrega_mozo: null,
            id_usuario_entrega: null,
            id_cliente: null,
            estado: 'A',
            id_pedido_combo: null,
            id_combo: null,
            nombre_combo_snapshot: null,
            combo_numero_unidad: null,
            producto: { n_producto: 'Plato activo' },
          },
          {
            id_detallepedido: 11,
            id_pedido: 7,
            id_producto: 3,
            cantidad: 1,
            precio_unitario: 8,
            descuento: 0,
            sub_total: 8,
            nota_cocina: null,
            estado_preparacion: 'P',
            es_cortesia: 'N',
            f_solicitud: '2026-11-23T12:02:00',
            f_atencion: null,
            f_entrega_mozo: null,
            id_usuario_entrega: null,
            id_cliente: null,
            estado: 'I',
            id_pedido_combo: null,
            id_combo: null,
            nombre_combo_snapshot: null,
            combo_numero_unidad: null,
            producto: { n_producto: 'Plato inactivo' },
          },
        ],
        error: null,
      }),
      pedido_combo: crearConsulta({ data: [], error: null }),
      pedido_delivery: crearConsulta({ data: [], error: null }),
    };
    mocks.from.mockImplementation((table: string) => consultas[table as keyof typeof consultas]);

    const result = await listarPedidos({ page: 1, limit: 20, mesa: 3 });

    expect(result.data[0]?.detalles?.map((detalle) => [detalle.producto, detalle.estadoRegistro])).toEqual([
      ['Plato activo', 'A'],
      ['Plato inactivo', 'I'],
    ]);
  });

  describe('listarPedidosCocina', () => {
    it('no envía solicitudes delivery pendientes o rechazadas al KDS', async () => {
      const crearConsulta = (result: { data: unknown[]; error: null }) => {
        const query = {
          select: vi.fn(),
          eq: vi.fn(),
          in: vi.fn(),
          order: vi.fn(),
          then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve(result).then(resolve, reject),
        };
        query.select.mockReturnValue(query);
        query.eq.mockReturnValue(query);
        query.in.mockReturnValue(query);
        query.order.mockReturnValue(query);
        return query;
      };
      const pedidos = [10, 11, 12].map((id) => ({
        id_pedido: id,
        numero_pedido: `PED-${id}`,
        id_cliente: null,
        id_mesa: null,
        id_tipopedido: 3,
        canal_origen: 'WEB' as const,
        modo_pago_mesa: 'CUENTA_UNICA' as const,
        id_estadopedido: 1,
        id_usuario: 1,
        id_empleado: null,
        f_pedido: '2026-11-24T12:00:00',
        f_cierre: null,
        n_comensales: 1,
        subtotal: 10,
        descuento: 0,
        servicio: 0,
        igv: 0,
        total: 10,
        facturado: 'N' as const,
        anulado: 'N' as const,
        motivo_anulacion: null,
        observacion: null,
        estado: 'A' as const,
        tipo_pedido: { n_tipopedido: 'Delivery' },
        estado_pedido: { descripcion: 'ABIERTO' },
        mesa: null,
        detalle_pedido: [],
      }));
      const consultaPedidos = crearConsulta({ data: pedidos, error: null });
      const consultaDelivery = crearConsulta({
        data: [{ id_pedido: 11 }, { id_pedido: 12 }],
        error: null,
      });
      const consultaParticipantes = crearConsulta({
        data: [{
          id_pedido: 10,
          id_cliente: 21,
          es_organizador: true,
          pedido_finalizado: false,
          fecha_salida: null,
          cliente: {
            es_comensal_temporal: false,
            persona: { nombre: 'Ana', ap_paterno: 'Torres', ap_materno: null },
          },
        }],
        error: null,
      });
      mocks.from.mockImplementation((table: string) => (
        table === 'pedido'
          ? consultaPedidos
          : table === 'pedido_delivery'
            ? consultaDelivery
            : consultaParticipantes
      ));

      const result = await listarPedidosCocina();

      expect(result.map((pedido) => pedido.id)).toEqual([10]);
      expect(result[0]?.participantes?.[0]?.nombre).toBe('Ana Torres');
      expect(consultaDelivery.in).toHaveBeenCalledWith('estado_solicitud', ['P', 'R']);
      expect(consultaPedidos.select).toHaveBeenCalledWith(
        expect.stringContaining('producto:producto!fk_detpedido_producto(n_producto)'),
      );
    });
  });
});

describe('obtenerAtencionReservaCliente', () => {
  it('solo consulta reservas del cliente autenticado y devuelve espera de mozo', async () => {
    const reservaQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id_reserva: 17, id_mesa: 9, situacion: 'A', canal_atencion: 'MOZO' },
        error: null,
      }),
    };
    reservaQuery.select.mockReturnValue(reservaQuery);
    reservaQuery.eq.mockReturnValue(reservaQuery);

    const pedidoQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    pedidoQuery.select.mockReturnValue(pedidoQuery);
    pedidoQuery.eq.mockReturnValue(pedidoQuery);
    pedidoQuery.order.mockReturnValue(pedidoQuery);
    pedidoQuery.limit.mockReturnValue(pedidoQuery);
    mocks.from.mockImplementation((table: string) =>
      table === 'reserva' ? reservaQuery : pedidoQuery,
    );

    await expect(obtenerAtencionReservaCliente(17, 42)).resolves.toEqual({
      reservaId: 17,
      mesaId: 9,
      estado: 'ESPERANDO_MOZO',
      pedidoId: null,
    });

    expect(reservaQuery.eq).toHaveBeenNthCalledWith(1, 'id_reserva', 17);
    expect(reservaQuery.eq).toHaveBeenNthCalledWith(2, 'id_cliente', 42);
  });

  it('devuelve el pedido asociado cuando el mozo ya tomó la solicitud', async () => {
    const reservaQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id_reserva: 17, id_mesa: 9, situacion: 'A', canal_atencion: 'MOZO' },
        error: null,
      }),
    };
    const pedidoQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id_pedido: 83 },
        error: null,
      }),
    };
    mocks.from.mockImplementation((table: string) =>
      table === 'reserva' ? reservaQuery : pedidoQuery,
    );

    await expect(obtenerAtencionReservaCliente(17, 42)).resolves.toMatchObject({
      estado: 'PEDIDO_TOMADO',
      pedidoId: 83,
    });
  });
});

describe('registrarParticipanteMesa (S1, S4)', () => {
  it('rechaza la unión cuando el organizador cerró el ingreso', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES' },
    });

    await expect(
      registrarParticipanteMesa(9, 2),
    ).rejects.toMatchObject({ code: 'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES' });

    expect(mocks.rpc).toHaveBeenCalledWith('fn_registrar_participante_comanda', {
      p_pedido: 9,
      p_cliente: 2,
    });
  });

  it('registra al participante y retorna organizador, membresía y modo', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ organizador_cliente_id: 1, es_organizador: false, modo_pago_mesa: 'POR_CONSUMO' }],
      error: null,
    });

    const result = await registrarParticipanteMesa(9, 2);

    expect(result).toEqual({
      organizadorClienteId: 1,
      esOrganizador: false,
      modoPagoMesa: 'POR_CONSUMO',
    });
  });
});

describe('unirseComandaReservaQr', () => {
  it('joins the active reservation order for the authenticated customer', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id_reserva: 17, id_pedido: 83 }],
      error: null,
    });

    await expect(unirseComandaReservaQr(9, 42)).resolves.toEqual({
      reservaId: 17,
      pedidoId: 83,
    });
    expect(mocks.rpc).toHaveBeenCalledWith('fn_unirse_comanda_reserva_qr', {
      p_mesa: 9,
      p_cliente: 42,
    });
  });

  it('returns a conflict when the reservation has no joinable QR order', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'RESERVA_COMANDA_NO_DISPONIBLE' },
    });

    await expect(unirseComandaReservaQr(9, 42)).rejects.toMatchObject({
      code: 'RESERVA_COMANDA_NO_DISPONIBLE',
    });
  });
});

describe('apertura QR segura para mesas reservadas', () => {
  it('exige continuar con el ID de la reserva en una mesa reservada', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'RESERVA_REQUIERE_ID' },
    });

    await expect(abrirOUnirseComandaQR({
      tipo: 1,
      usuario: 1,
      mesa: 9,
      cliente: 42,
      comensales: 2,
      obs: '',
    })).rejects.toMatchObject({ code: 'RESERVA_REQUIERE_ID' });

    expect(mocks.rpc).toHaveBeenCalledWith('fn_abrir_o_unirse_comanda_cliente_seguro', {
      p_tipo: 1,
      p_usuario: 1,
      p_mesa: 9,
      p_cliente: 42,
      p_comensales: 2,
      p_obs: '',
    });
  });
});

describe('elección del canal en una reserva', () => {
  it('envía reserva, mesa verificada y cliente al RPC', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id_reserva: 17, id_mesa: 9 }],
      error: null,
    });

    await expect(elegirCanalReservaCliente(17, 9, 42, 'QR')).resolves.toEqual({
      reservaId: 17,
      mesaId: 9,
    });
    expect(mocks.rpc).toHaveBeenCalledWith('fn_elegir_canal_reserva_cliente', {
      p_reserva: 17,
      p_cliente: 42,
      p_mesa: 9,
      p_canal: 'QR',
    });
  });

  it('propaga el rechazo cuando el QR no corresponde a la mesa reservada', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'RESERVA_MESA_NO_COINCIDE' },
    });

    await expect(elegirCanalReservaCliente(17, 8, 42, 'QR'))
      .rejects.toMatchObject({ code: 'RESERVA_MESA_NO_COINCIDE' });
  });
});

describe('elección desde el QR de una mesa reservada', () => {
  function reservaMesaQuery(data: unknown) {
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      gte: vi.fn(),
      lte: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    };
    for (const method of [
      query.select,
      query.eq,
      query.in,
      query.gte,
      query.lte,
      query.order,
      query.limit,
    ]) {
      method.mockReturnValue(query);
    }
    return query;
  }

  function pedidoReservaQuery(data: unknown) {
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    };
    for (const method of [query.select, query.eq, query.order, query.limit]) {
      method.mockReturnValue(query);
    }
    return query;
  }

  it('no permite activar por QR una reserva antes de que el empleado registre su llegada', async () => {
    const query = reservaMesaQuery({
      id_reserva: 17,
      situacion: 'C',
      f_llegada: null,
    });
    mocks.from.mockReturnValueOnce(query);

    await expect(elegirCanalReservaClientePorMesa(9, 42, 'QR'))
      .rejects.toMatchObject({ code: 'RESERVA_NO_ATENDIDA' });

    expect(query.eq).toHaveBeenCalledWith('id_cliente', 42);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('no registra la llegada desde el canal de mozo si el empleado aún no atendió la reserva', async () => {
    const query = reservaMesaQuery({
      id_reserva: 17,
      situacion: 'C',
      f_llegada: null,
    });
    mocks.from.mockReturnValueOnce(query);

    await expect(elegirCanalReservaClientePorMesa(9, 42, 'MOZO'))
      .rejects.toMatchObject({ code: 'RESERVA_NO_ATENDIDA' });

    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('ignora una reserva cuyo último pedido ya fue facturado', async () => {
    const query = reservaMesaQuery({
      id_reserva: 17,
      situacion: 'A',
      f_llegada: '2026-11-13T16:00:00',
    });
    const pedidoQuery = pedidoReservaQuery({ facturado: 'S' });
    mocks.from.mockReturnValueOnce(query).mockReturnValueOnce(pedidoQuery);

    await expect(elegirCanalReservaClientePorMesa(9, 42, 'QR')).resolves.toBeNull();
    expect(pedidoQuery.eq).toHaveBeenCalledWith('id_reserva', 17);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('mantiene el QR genérico cuando la mesa no tiene una reserva del cliente', async () => {
    const query = reservaMesaQuery(null);
    mocks.from.mockReturnValueOnce(query);

    await expect(elegirCanalReservaClientePorMesa(9, 42, 'QR')).resolves.toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('configurarModoPagoMesa (S4)', () => {
  it('rechaza el cambio de modo una vez bloqueado por el primer cobro', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'MODO_PAGO_BLOQUEADO' },
    });

    await expect(
      configurarModoPagoMesa(9, 1, 'POR_CONSUMO'),
    ).rejects.toMatchObject({ code: 'MODO_PAGO_BLOQUEADO' });

    expect(mocks.rpc).toHaveBeenCalledWith('fn_configurar_modo_pago_comanda', {
      p_pedido: 9,
      p_cliente: 1,
      p_modo: 'POR_CONSUMO',
    });
  });

  describe('listarPedidosPorCobrar con combos', () => {
    it('excluye de caja pedidos de mesas que ya están libres', async () => {
      const pedido = {
        id_pedido: 14,
        numero_pedido: 'PED-014',
        id_cliente: null,
        id_mesa: 4,
        id_tipopedido: 1,
        canal_origen: 'QR',
        modo_pago_mesa: 'POR_CONSUMO',
        id_estadopedido: 1,
        id_usuario: 2,
        id_empleado: null,
        f_pedido: '2026-11-29T12:00:00',
        f_cierre: null,
        n_comensales: 1,
        subtotal: 20,
        descuento: 0,
        servicio: 0,
        igv: 0,
        total: 20,
        facturado: 'N',
        anulado: 'N',
        motivo_anulacion: null,
        observacion: null,
        estado: 'A',
        tipo_pedido: { n_tipopedido: 'Mesa' },
        estado_pedido: { descripcion: 'ABIERTO' },
        mesa: { numero: '04' },
        detalle_pedido: [{
          id_detallepedido: 18,
          id_pedido: 14,
          id_producto: 3,
          cantidad: 1,
          precio_unitario: 20,
          descuento: 0,
          sub_total: 20,
          nota_cocina: null,
          estado_preparacion: 'L',
          es_cortesia: 'N',
          f_solicitud: '2026-11-29T12:00:00',
          f_atencion: null,
          f_entrega_mozo: null,
          id_usuario_entrega: null,
          id_cliente: 7,
          id_cuenta: 9,
          estado: 'A',
          id_pedido_combo: null,
          id_combo: null,
          nombre_combo_snapshot: null,
          combo_numero_unidad: null,
          producto: { n_producto: 'Chaufa' },
        }],
      };
      const rows: Record<string, unknown[]> = {
        pedido: [pedido],
        pedido_delivery: [],
        mesa: [{ id_mesa: 4, estado_mesa: { descripcion: 'LIBRE' } }],
        cuenta_participante: [],
      };
      mocks.from.mockImplementation((table: string) => {
        const query = {
          select: vi.fn(),
          eq: vi.fn(),
          in: vi.fn(),
          not: vi.fn(),
          order: vi.fn(),
          then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject),
        };
        query.select.mockReturnValue(query);
        query.eq.mockReturnValue(query);
        query.in.mockReturnValue(query);
        query.not.mockReturnValue(query);
        query.order.mockReturnValue(query);
        return query;
      });

      await expect(listarPedidosPorCobrar()).resolves.toEqual([]);
    });

    it('incluye nombre, cantidad y precio promocional de cada combo activo', async () => {
      const rows: Record<string, unknown[]> = {
        pedido: [{
          id_pedido: 14,
          numero_pedido: 'PED-014',
          id_cliente: null,
          id_mesa: 4,
          id_tipopedido: 1,
          canal_origen: 'PRESENCIAL',
          modo_pago_mesa: 'CUENTA_UNICA',
          id_estadopedido: 1,
          id_usuario: 2,
          id_empleado: null,
          f_pedido: '2026-11-22T18:00:00',
          f_cierre: null,
          n_comensales: 2,
          subtotal: 35,
          descuento: 0,
          servicio: 0,
          igv: 0,
          total: 35,
          facturado: 'N',
          anulado: 'N',
          motivo_anulacion: null,
          observacion: null,
          estado: 'A',
          tipo_pedido: { n_tipopedido: 'Mesa' },
          estado_pedido: { descripcion: 'POR COBRAR' },
          mesa: { numero: '04' },
          detalle_pedido: [{
            id_detallepedido: 18,
            id_pedido: 14,
            id_producto: 3,
            cantidad: 1,
            precio_unitario: 0,
            descuento: 0,
            sub_total: 0,
            nota_cocina: null,
            estado_preparacion: 'P',
            es_cortesia: 'N',
            f_solicitud: '2026-11-22T18:00:00',
            f_atencion: null,
            f_entrega_mozo: null,
            id_usuario_entrega: null,
            id_cliente: null,
            estado: 'A',
            id_pedido_combo: 7,
            id_combo: 3,
            nombre_combo_snapshot: 'Combo Especial',
            combo_numero_unidad: 1,
            producto: { n_producto: 'Chaufa' },
          }],
        }],
        mesa: [{ id_mesa: 4, estado_mesa: { descripcion: 'POR COBRAR' } }],
        pedido_participante: [],
        pedido_combo: [{
          id_pedido_combo: 7,
          id_pedido: 14,
          id_cliente: 7,
          nombre_combo: 'Combo Especial',
          cantidad: 2,
          precio_unitario: 18.5,
          subtotal: 37,
        }],
      };

      mocks.from.mockImplementation((table: string) => {
        const query = {
          select: vi.fn(),
          eq: vi.fn(),
          in: vi.fn(),
          not: vi.fn(),
          order: vi.fn(),
          then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject),
        };
        query.select.mockReturnValue(query);
        query.eq.mockReturnValue(query);
        query.in.mockReturnValue(query);
        query.not.mockReturnValue(query);
        query.order.mockReturnValue(query);
        return query;
      });

      const pedidos = await listarPedidosPorCobrar();

      expect(pedidos[0]?.combos).toEqual([{
        id: 7,
        nombre: 'Combo Especial',
        cantidad: 2,
        precioUnitario: 18.5,
        subTotal: 37,
        clienteId: 7,
        cuentaId: null,
        cuentaClienteId: null,
      }]);
    });

    it('cobra solo las cuentas solicitadas aunque la mesa figure por cobrar', async () => {
      const rows: Record<string, unknown[]> = {
        pedido: [{
          id_pedido: 14,
          numero_pedido: 'PED-014',
          id_cliente: null,
          id_mesa: 4,
          id_tipopedido: 1,
          canal_origen: 'PRESENCIAL',
          modo_pago_mesa: 'POR_CONSUMO',
          id_estadopedido: 1,
          id_usuario: 2,
          id_empleado: null,
          f_pedido: '2026-11-23T12:00:00',
          f_cierre: null,
          n_comensales: 2,
          subtotal: 30,
          descuento: 0,
          servicio: 0,
          igv: 0,
          total: 30,
          facturado: 'N',
          anulado: 'N',
          motivo_anulacion: null,
          observacion: null,
          estado: 'A',
          tipo_pedido: { n_tipopedido: 'Mesa' },
          estado_pedido: { descripcion: 'POR COBRAR' },
          mesa: { numero: '04' },
          detalle_pedido: [],
        }],
        mesa: [{ id_mesa: 4, estado_mesa: { descripcion: 'POR COBRAR' } }],
        cuenta_participante: [{ id_pedido: 14, id_cliente: 101 }],
        pedido_participante: [
          {
            id_pedido: 14,
            id_cliente: 101,
            es_organizador: true,
            cliente: { es_comensal_temporal: false, persona: { nombre: 'Ana', ap_paterno: null, ap_materno: null } },
          },
          {
            id_pedido: 14,
            id_cliente: 102,
            es_organizador: false,
            cliente: { es_comensal_temporal: false, persona: { nombre: 'Luis', ap_paterno: null, ap_materno: null } },
          },
        ],
        pedido_combo: [],
      };

      mocks.from.mockImplementation((table: string) => {
        const query = {
          select: vi.fn(),
          eq: vi.fn(),
          in: vi.fn(),
          not: vi.fn(),
          order: vi.fn(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve, reject),
        };
        query.select.mockReturnValue(query);
        query.eq.mockReturnValue(query);
        query.in.mockReturnValue(query);
        query.not.mockReturnValue(query);
        query.order.mockReturnValue(query);
        return query;
      });
      mocks.rpc.mockImplementation((_name: string, args: { p_cliente: number }) => Promise.resolve({
        data: [{
          id_cuenta: args.p_cliente,
          estado_cuenta: 'ABIERTA',
          consumo_abierto: args.p_cliente === 101 ? 12 : 18,
          monto_pagado: 0,
          platos: [],
        }],
        error: null,
      }));

      const pedidos = await listarPedidosPorCobrar();

      expect(pedidos).toHaveLength(1);
      expect(pedidos[0]?.total).toBe(30);
      expect(pedidos[0]?.participantes?.map(({ clienteId }) => clienteId)).toEqual([101, 102]);
    });
  });

  it('retorna el nuevo modo cuando el cambio es permitido', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: 'POR_CONSUMO',
      error: null,
    });

    const result = await configurarModoPagoMesa(9, 1, 'POR_CONSUMO');

    expect(result).toBe('POR_CONSUMO');
  });

  it('envuelve errores inesperados del RPC como PedidoError genérico', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'NO_ES_ORGANIZADOR' },
    });

    await expect(
      configurarModoPagoMesa(9, 2, 'CUENTA_UNICA'),
    ).rejects.toMatchObject({ code: 'NO_ES_ORGANIZADOR' });
  });
});

describe('presencia en Caja', () => {
  it('incluye una comanda QR activa aunque su participante todavía no tenga consumo', async () => {
    const crearConsulta = (result: { data: unknown[]; error: null }) => {
      const query = {
        select: vi.fn(),
        eq: vi.fn(),
        in: vi.fn(),
        not: vi.fn(),
        order: vi.fn(),
        then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.in.mockReturnValue(query);
      query.not.mockReturnValue(query);
      query.order.mockReturnValue(query);
      return query;
    };
    const consultas = {
      pedido: crearConsulta({
        data: [{
          id_pedido: 71,
          numero_pedido: 'PED-071',
          id_cliente: 8,
          id_mesa: 4,
          id_tipopedido: 1,
          canal_origen: 'QR',
          modo_pago_mesa: 'POR_CONSUMO',
          id_estadopedido: 1,
          id_usuario: 1,
          id_empleado: null,
          f_pedido: '2026-11-30T12:00:00',
          f_cierre: null,
          n_comensales: 1,
          subtotal: 0,
          descuento: 0,
          servicio: 0,
          igv: 0,
          total: 0,
          facturado: 'N',
          anulado: 'N',
          motivo_anulacion: null,
          observacion: null,
          estado: 'A',
          tipo_pedido: { n_tipopedido: 'Mesa' },
          estado_pedido: { descripcion: 'ABIERTO' },
          mesa: { numero: '4' },
          detalle_pedido: [],
        }],
        error: null,
      }),
      pedido_delivery: crearConsulta({ data: [], error: null }),
      mesa: crearConsulta({
        data: [{ id_mesa: 4, estado_mesa: { descripcion: 'OCUPADA' } }],
        error: null,
      }),
      cuenta_participante: crearConsulta({ data: [], error: null }),
      pedido_participante: crearConsulta({
        data: [{
          id_pedido: 71,
          id_cliente: 8,
          es_organizador: true,
          pedido_finalizado: false,
          fecha_salida: null,
          cliente: {
            es_comensal_temporal: false,
            persona: { nombre: 'Ana', ap_paterno: 'Li', ap_materno: null },
          },
        }],
        error: null,
      }),
      pedido_combo: crearConsulta({ data: [], error: null }),
    };
    mocks.from.mockImplementation((table: string) => consultas[table as keyof typeof consultas]);
    mocks.rpc.mockResolvedValue({ data: null, error: null });

    const pedidos = await listarPedidosPorCobrar();

    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]?.participantes).toEqual([
      expect.objectContaining({
        clienteId: 8,
        presente: true,
        consumoEstimado: 0,
        cuentaPagada: false,
      }),
    ]);
  });
});
