import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  builders: {} as Record<string, object>,
}));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from },
}));

import { comprobantesEmitidos, mapPagoDetalleReporte } from './reportes-repository.js';

function makeBuilder(table: string) {
  const builder = {
    select: vi.fn(),
    order: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    gte: vi.fn(),
    lte: vi.fn(),
    range: vi.fn(),
  };

  for (const method of [builder.select, builder.order, builder.eq, builder.in, builder.gte, builder.lte]) {
    method.mockReturnValue(builder);
  }
  builder.range.mockResolvedValue({ data: tableData[table] ?? [], error: null });
  return builder;
}

let tableData: Record<string, unknown[]>;

describe('comprobantesEmitidos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tableData = {
      vw_reportes_comprobantes: [
        { id_venta: 1, tipo_documento: '03', cliente_nombre: 'Ana Persona' },
        { id_venta: 2, tipo_documento: '01' },
        { id_venta: 3, tipo_documento: '03' },
      ],
      boleta: [{ id_venta: 1, cliente_nombre: ' Ana Persona ' }],
      factura: [{ id_venta: 2, id_empresa: 8 }],
      empresa: [{ id_empresa: 8, razon_social: 'Empresa Cliente S.A.C.' }],
    };
    mocks.builders = Object.fromEntries(
      Object.keys(tableData).map((table) => [table, makeBuilder(table)]),
    );
    mocks.from.mockImplementation((table: string) => mocks.builders[table]);
  });

  it('incluye al destinatario según el tipo de comprobante y usa un texto legible si no existe', async () => {
    const result = await comprobantesEmitidos({});

    expect(result.map((row) => row.clienteNombre)).toEqual([
      'Ana Persona',
      'Empresa Cliente S.A.C.',
      'Sin nombre registrado',
    ]);
  });
});

describe('mapPagoDetalleReporte', () => {
  const pago = {
    id_pago: 144,
    id_venta: 500,
    monto: 18.5,
    referencia: 'OP123',
    f_pago: '2026-12-05T00:00:00.000Z',
    metodo_pago: { n_metodopago: 'Yape' },
    venta: {
      f_venta: '2026-12-05T00:00:00.000Z',
      tipodocumento: '03',
      id_aperturacaja: 7,
    },
  };

  it('resuelve las relaciones PostgREST cuando llegan como objetos', () => {
    expect(mapPagoDetalleReporte(pago)).toMatchObject({
      metodoPago: 'Yape',
      tipoDocumento: '03',
      aperturaId: 7,
    });
  });

  it('mantiene compatibilidad si las relaciones llegan como arreglos', () => {
    expect(mapPagoDetalleReporte({
      ...pago,
      metodo_pago: [pago.metodo_pago],
      venta: [pago.venta],
    })).toMatchObject({
      metodoPago: 'Yape',
      tipoDocumento: '03',
      aperturaId: 7,
    });
  });
});
