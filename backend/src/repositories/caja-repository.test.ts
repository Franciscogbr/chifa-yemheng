import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  not: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
  in: vi.fn(),
  order: vi.fn(),
  limit: vi.fn(),
  range: vi.fn(),
  is: vi.fn(),
  neq: vi.fn(),
  queryResults: {} as Record<string, unknown>,
}));

vi.mock('../config/supabase.js', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

import {
  agruparCombosComprobante,
  buscarComprobanteMesaCliente,
  cobrarAtomicMixto,
  clienteTieneCuentaVenta,
  listarComprobantesCliente,
  listarComprobantesMesaCliente,
  listarComprobantesTurno,
} from './caja-repository.js';

describe('agruparCombosComprobante', () => {
  it('consolida unidades del mismo combo y conserva el importe total', () => {
    const detalles = agruparCombosComprobante([
      {
        id_detalle: 1,
        id_combo: 7,
        es_combo_principal: 'S',
        producto: 'Combo Navideño',
        cantidad: 2,
        precio_unitario: 25,
        sub_total: 50,
        descuento: 0,
      },
      {
        id_detalle: 2,
        id_combo: 7,
        es_combo_principal: 'S',
        producto: 'Combo Navideño',
        cantidad: 1,
        precio_unitario: 25,
        sub_total: 25,
        descuento: 0,
      },
    ]);

    expect(detalles).toHaveLength(1);
    expect(detalles[0]).toMatchObject({
      cantidad: 3,
      precio_unitario: 25,
      sub_total: 75,
    });
  });

  it('no combina combos con precios distintos ni productos sueltos', () => {
    const detalles = agruparCombosComprobante([
      { id_detalle: 1, id_combo: 7, es_combo_principal: 'S', producto: 'Combo Navideño', cantidad: 1, precio_unitario: 25 },
      { id_detalle: 2, id_combo: 7, es_combo_principal: 'S', producto: 'Combo Navideño', cantidad: 1, precio_unitario: 30 },
      { id_detalle: 3, id_producto: 9, producto: 'Chaufa', cantidad: 1, precio_unitario: 15 },
    ]);

    expect(detalles).toHaveLength(3);
  });

  it('muestra la línea principal del combo y omite sus productos componentes', () => {
    const detalles = agruparCombosComprobante([
      {
        id_detalle: 1,
        id_pedido_combo: 7,
        id_combo: 3,
        es_combo_principal: 'S',
        producto: 'Combo Navideño',
        cantidad: 1,
        precio_unitario: 35,
        sub_total: 35,
      },
      {
        id_detalle: 2,
        id_pedido_combo: 7,
        id_combo: 3,
        es_combo_principal: 'N',
        producto: 'Helado frito',
        cantidad: 1,
        precio_unitario: 0,
        sub_total: 0,
      },
      {
        id_detalle: 3,
        id_pedido_combo: 7,
        id_combo: 3,
        es_combo_principal: 'N',
        producto: 'Sopa wantán especial',
        cantidad: 1,
        precio_unitario: 0,
        sub_total: 0,
      },
    ]);

    expect(detalles).toHaveLength(1);
    expect(detalles[0]).toMatchObject({
      producto: 'Combo Navideño',
      precio_unitario: 35,
      sub_total: 35,
    });
  });

  it('omite componentes identificados por combo aunque no tengan id_pedido_combo', () => {
    const detalles = agruparCombosComprobante([
      {
        id_detalle: 1,
        id_combo: 3,
        es_combo_principal: 'S',
        producto: 'Combo Navideño',
        cantidad: 1,
        precio_unitario: 35,
        sub_total: 35,
      },
      {
        id_detalle: 2,
        id_combo: 3,
        es_combo_principal: 'N',
        producto: 'Helado frito',
        cantidad: 1,
        precio_unitario: 0,
        sub_total: 0,
      },
      {
        id_detalle: 3,
        id_producto: 9,
        producto: 'Wantán frito',
        cantidad: 1,
        precio_unitario: 12,
        sub_total: 12,
      },
    ]);

    expect(detalles).toHaveLength(2);
    expect(detalles.map((detalle) => detalle['producto'])).toEqual([
      'Combo Navideño',
      'Wantán frito',
    ]);
  });

  it('reconstruye componentes de boletas antiguas desde el combo del pedido', () => {
    const detalles = agruparCombosComprobante([
      {
        id_detalle: 1,
        id_producto: null,
        id_combo: 3,
        es_combo_principal: 'S',
        producto: 'Combo Navideño',
        cantidad: 1,
        precio_unitario: 35,
        sub_total: 35,
      },
      {
        id_detalle: 2,
        id_producto: 9,
        producto: 'Helado frito',
        cantidad: 1,
        precio_unitario: 0,
        sub_total: 0,
      },
      {
        id_detalle: 3,
        id_producto: 10,
        producto: 'Chaufa',
        cantidad: 2,
        precio_unitario: 0,
        sub_total: 0,
      },
      {
        id_detalle: 4,
        id_producto: 11,
        producto: 'Wantán frito',
        cantidad: 1,
        precio_unitario: 12,
        sub_total: 12,
      },
    ], new Map([
      [9, 1],
      [10, 1],
    ]));

    expect(detalles).toHaveLength(3);
    expect(detalles.map((detalle) => detalle['producto'])).toEqual([
      'Combo Navideño',
      'Chaufa',
      'Wantán frito',
    ]);
    expect(detalles[1]).toMatchObject({ cantidad: 1, sub_total: 0 });
  });
});

function crearQueryBuilder(tabla: string) {
  const queryBuilder = {
    select: mocks.select,
    eq: mocks.eq,
    maybeSingle: mocks.maybeSingle,
    not: mocks.not,
    insert: mocks.insert,
    in: mocks.in,
    order: mocks.order,
    limit: mocks.limit,
    is: mocks.is,
    neq: mocks.neq,
    range: vi.fn((desde: number, hasta: number) => {
      mocks.range(desde, hasta);
      return Promise.resolve(mocks.queryResults[tabla]);
    }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(mocks.queryResults[tabla]).then(resolve, reject),
  };
  mocks.select.mockReturnValue(queryBuilder);
  mocks.eq.mockReturnValue(queryBuilder);
  mocks.not.mockReturnValue(queryBuilder);
  mocks.in.mockReturnValue(queryBuilder);
  mocks.order.mockReturnValue(queryBuilder);
  mocks.limit.mockReturnValue(queryBuilder);
  mocks.is.mockReturnValue(queryBuilder);
  mocks.neq.mockReturnValue(queryBuilder);
  return queryBuilder;
}

describe('cobrarAtomicMixto factura por RUC', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryResults = {
      detalle_pedido: { data: [], error: null },
      pedido_combo: { data: [], error: null },
    };
    mocks.from.mockImplementation((tabla: string) => crearQueryBuilder(tabla));
    mocks.insert.mockResolvedValue({ error: null });
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id_empresa: 8 }, error: null })
      .mockResolvedValueOnce({ data: { id_cliente: 21 }, error: null });
    mocks.rpc.mockResolvedValue({
      data: [{ id_venta: 40, serie: 'F001', numero: '00000001', total: 20, vuelto: 0 }],
      error: null,
    });

  });

  it('resuelve el ID interno desde el RUC en vez de enviar el RUC como cliente', async () => {
    await cobrarAtomicMixto({
      pedidoId: 14,
      usuarioId: 3,
      aperturaId: 2,
      tipoDocumento: '01',
      clienteId: 20123456789,
      empresa: {
        razonSocial: 'Empresa de prueba',
        direccion: '',
        ruc: '20123456789',
      },
      pagos: [],
      aportes: undefined,
    });

    expect(mocks.from).toHaveBeenNthCalledWith(1, 'empresa');
    expect(mocks.eq).toHaveBeenNthCalledWith(1, 'ruc', '20123456789');
    expect(mocks.from).toHaveBeenNthCalledWith(2, 'cliente');
    expect(mocks.eq).toHaveBeenNthCalledWith(2, 'id_empresa', 8);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_cobrar_pedido_mixto_atomic', expect.objectContaining({
      p_cliente: 21,
    }));
  });

  it('guarda el combo sin enviar la columna sub_total generada por la base', async () => {
    mocks.queryResults.detalle_pedido = { data: [], error: null };
    mocks.queryResults.pedido_combo = {
      data: [{
        id_pedido_combo: 7,
        id_combo: 3,
        nombre_combo: 'Combo de prueba',
        cantidad: 1,
        precio_unitario: 35,
        subtotal: 35,
      }],
      error: null,
    };

    await cobrarAtomicMixto({
      pedidoId: 14,
      usuarioId: 3,
      aperturaId: 2,
      tipoDocumento: '03',
      clienteId: null,
      pagos: [],
      aportes: undefined,
    });

    expect(mocks.insert).toHaveBeenCalledWith([{
      id_venta: 40,
      id_producto: null,
      cantidad: 1,
      precio: 35,
      descuento: 0,
      id_pedido_combo: 7,
      id_combo: 3,
      nombre_combo: 'Combo de prueba',
      es_combo_principal: 'S',
    }]);
  });

  it('lista boletas y facturas de cliente con el número fiscal y paginación', async () => {
    mocks.queryResults = {
      venta: {
        data: [{
          id_venta: 31,
          f_venta: '2026-11-18T18:00:00',
          tipodocumento: '03',
          total: 45.5,
          anulada: 'N',
        }],
        count: 1,
        error: null,
      },
      boleta: {
        data: [{ id_venta: 31, serie: 'B001', numero: '00000042' }],
        error: null,
      },
      factura: { data: [], error: null },
    };

    await expect(listarComprobantesCliente(9, 20, 20)).resolves.toEqual({
      data: [{
        idVenta: 31,
        fecha: '2026-11-18T18:00:00',
        tipoDocumento: '03',
        serie: 'B001',
        numero: '00000042',
        total: 45.5,
        anulada: false,
      }],
      total: 1,
      offset: 20,
      limit: 20,
    });

    expect(mocks.from).toHaveBeenNthCalledWith(1, 'venta');
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 9);
    expect(mocks.range).toHaveBeenCalledWith(20, 39);
  });

  it('lista todos los comprobantes del cliente para un pedido específico', async () => {
    mocks.queryResults = {
      cuenta_participante: { data: [], error: null },
      venta: {
        data: [
          { id_venta: 32, f_venta: '2026-11-29T20:00:00', tipodocumento: '03', total: 12, anulada: 'N' },
          { id_venta: 31, f_venta: '2026-11-29T19:00:00', tipodocumento: '01', total: 33.5, anulada: 'N' },
        ],
        error: null,
      },
      boleta: { data: [{ id_venta: 32, serie: 'B001', numero: '00000032' }], error: null },
      factura: { data: [{ id_venta: 31, serie: 'F001', numero: '00000031' }], error: null },
    };

    await expect(listarComprobantesMesaCliente(42, 59)).resolves.toEqual([
      {
        idVenta: 32,
        fecha: '2026-11-29T20:00:00',
        tipoDocumento: '03',
        serie: 'B001',
        numero: '00000032',
        total: 12,
        anulada: false,
      },
      {
        idVenta: 31,
        fecha: '2026-11-29T19:00:00',
        tipoDocumento: '01',
        serie: 'F001',
        numero: '00000031',
        total: 33.5,
        anulada: false,
      },
    ]);

    expect(mocks.eq).toHaveBeenCalledWith('id_pedido', 59);
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 42);
  });

  it('limita el historial de caja al turno indicado', async () => {
    mocks.queryResults.venta = { data: [], count: 0, error: null };

    await expect(listarComprobantesTurno(7, 0, 10)).resolves.toEqual({
      data: [],
      total: 0,
      offset: 0,
      limit: 10,
    });

    expect(mocks.eq).toHaveBeenCalledWith('id_aperturacaja', 7);
  });
});

describe('buscarComprobanteMesaCliente', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryResults = {};
    mocks.from.mockImplementation((tabla: string) => crearQueryBuilder(tabla));
  });

  it('solo devuelve comprobantes emitidos del cliente para la mesa indicada', async () => {
    mocks.maybeSingle.mockReset().mockResolvedValue({
      data: { id_venta: 31, total: 45.5 },
      error: null,
    });

    await expect(buscarComprobanteMesaCliente(42, 3)).resolves.toEqual({
      idVenta: 31,
      total: 45.5,
    });

    expect(mocks.from).toHaveBeenCalledWith('venta');
    expect(mocks.select).toHaveBeenCalledWith('id_venta, total, pedido:pedido!inner(id_mesa)');
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 42);
    expect(mocks.eq).toHaveBeenCalledWith('pedido.id_mesa', 3);
    expect(mocks.eq).toHaveBeenCalledWith('anulada', 'N');
    expect(mocks.limit).toHaveBeenCalledWith(1);
  });

  it('resuelve la boleta del pedido guardado, no una venta posterior de la misma mesa', async () => {
    mocks.maybeSingle.mockReset().mockResolvedValue({
      data: { id_venta: 38, total: 26 },
      error: null,
    });

    await expect(buscarComprobanteMesaCliente(42, 3, 59)).resolves.toEqual({
      idVenta: 38,
      total: 26,
    });

    expect(mocks.select).toHaveBeenCalledWith('id_venta, total');
    expect(mocks.eq).toHaveBeenCalledWith('id_pedido', 59);
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 42);
    expect(mocks.eq).not.toHaveBeenCalledWith('pedido.id_mesa', 3);
  });

  it('recupera el comprobante cuando el cliente figura como participante de la cuenta', async () => {
    mocks.maybeSingle.mockReset()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id_venta: 31 }, error: null })
      .mockResolvedValueOnce({ data: { id_venta: 31, total: 45.5 }, error: null });

    await expect(buscarComprobanteMesaCliente(42, 3)).resolves.toEqual({
      idVenta: 31,
      total: 45.5,
    });

    expect(mocks.from).toHaveBeenCalledWith('cuenta_participante');
    expect(mocks.select).toHaveBeenCalledWith('id_venta, pedido:pedido!inner(id_mesa)');
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 42);
    expect(mocks.eq).toHaveBeenCalledWith('pedido.id_mesa', 3);
    expect(mocks.eq).toHaveBeenCalledWith('id_venta', 31);
  });
});

describe('clienteTieneCuentaVenta', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockImplementation((tabla: string) => crearQueryBuilder(tabla));
  });

  it('solo confirma la asociación entre la venta y el cliente indicado', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: 12 }, error: null });

    await expect(clienteTieneCuentaVenta(31, 42)).resolves.toBe(true);

    expect(mocks.from).toHaveBeenCalledWith('cuenta_participante');
    expect(mocks.select).toHaveBeenCalledWith('id');
    expect(mocks.eq).toHaveBeenCalledWith('id_venta', 31);
    expect(mocks.eq).toHaveBeenCalledWith('id_cliente', 42);
  });
});
