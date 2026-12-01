import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  ilike: vi.fn(),
  gte: vi.fn(),
  lte: vi.fn(),
  lt: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  rpc: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import { getStockInsumos } from './inventario-repository.js';
import { actualizarEstadoReceta, guardarRecetaCompleta, listarMovimientos, listarRecetas } from './inventario-repository.js';
import { movimientoQuerySchema, recetaCreateSchema, recetaQuerySchema, stockQuerySchema } from '../schemas/inventario.js';

const rows = [
  {
    id_producto: 1,
    n_producto: 'Arroz',
    tipo_producto: 'I',
    controla_stock: 'S',
    id_categoriaproducto: 8,
    stock_actual: 2,
    id_unidad: 4,
    unidad_medida: { n_unidad: 'kg' },
    categoria_producto: { n_categoriaproducto: 'Granos' },
  },
  {
    id_producto: 2,
    n_producto: 'Aceite',
    tipo_producto: 'I',
    controla_stock: 'S',
    id_categoriaproducto: 9,
    stock_actual: 5,
    id_unidad: 6,
    unidad_medida: { n_unidad: 'L' },
    categoria_producto: { n_categoriaproducto: 'Abarrotes' },
  },
];

const queryBuilder = {
  select: mocks.select,
  eq: mocks.eq,
  ilike: mocks.ilike,
  gte: mocks.gte,
  lte: mocks.lte,
  lt: mocks.lt,
  order: mocks.order,
  range: mocks.range,
  then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    mocks.execute().then(resolve, reject),
};

describe('getStockInsumos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue(queryBuilder);
    mocks.select.mockReturnValue(queryBuilder);
    mocks.eq.mockReturnValue(queryBuilder);
    mocks.ilike.mockReturnValue(queryBuilder);
    mocks.gte.mockReturnValue(queryBuilder);
    mocks.lte.mockReturnValue(queryBuilder);
    mocks.lt.mockReturnValue(queryBuilder);
    mocks.order.mockReturnValue(queryBuilder);
    mocks.range.mockReturnValue(queryBuilder);
    mocks.execute.mockResolvedValue({ data: rows, error: null, count: rows.length });
  });

  it('returns controlled stock without a minimum-threshold status', async () => {
    const stock = await getStockInsumos(stockQuerySchema.parse({}));

    expect(stock.map((item) => item.idProducto)).toEqual([1, 2]);
    expect(stock[1]).toMatchObject({
      categoriaId: 9,
      unidadId: 6,
      controlaStock: true,
      stockActual: 5,
    });
    expect(stock[1]).not.toHaveProperty('stockMinimo');
    expect(mocks.eq).toHaveBeenCalledWith('controla_stock', 'S');
    expect(mocks.select.mock.calls[0]?.[0]).not.toContain('stock_minimo');
    expect(mocks.select.mock.calls[0]?.[0]).toContain(
      'categoria_producto!fk_producto_categoria(n_categoriaproducto)',
    );
  });

  it('includes uncontrolled ingredients only when explicitly requested', async () => {
    mocks.execute.mockResolvedValue({
      data: [
        ...rows,
        { ...rows[1], id_producto: 3, n_producto: 'Sillao', controla_stock: 'N' },
      ],
      error: null,
    });

    const stock = await getStockInsumos(stockQuerySchema.parse({ incluirSinControl: 'true' }));

    expect(stock).toHaveLength(3);
    expect(stock[2]).toMatchObject({ producto: 'Sillao', controlaStock: false });
    expect(stock[2]).not.toHaveProperty('estadoBajoStock');
    expect(mocks.eq).not.toHaveBeenCalledWith('controla_stock', 'S');
  });

  it('passes an inclusive movement date range to the database', async () => {
    await listarMovimientos(movimientoQuerySchema.parse({
      desde: '2026-03-10',
      hasta: '2026-03-10',
    }));

    expect(mocks.gte).toHaveBeenCalledWith('f_movimiento', '2026-03-10T00:00:00');
    expect(mocks.lt).toHaveBeenCalledWith('f_movimiento', '2026-03-11T00:00:00');
  });
});

describe('recetas agrupadas por producto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue(queryBuilder);
    mocks.select.mockReturnValue(queryBuilder);
    mocks.eq.mockReturnValue(queryBuilder);
    mocks.order.mockReturnValue(queryBuilder);
    mocks.range.mockReturnValue(queryBuilder);
  });

  it('paginates complete product groups instead of splitting ingredient rows', async () => {
    mocks.execute.mockResolvedValue({
      data: [
        {
          id_receta: 10,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado' },
          id_insumo: 20,
          insumo: { n_producto: 'Fideo', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.2,
          estado: 'A',
        },
        {
          id_receta: 9,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado' },
          id_insumo: 21,
          insumo: { n_producto: 'Mariscos', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.15,
          estado: 'A',
        },
        {
          id_receta: 8,
          id_producto: 3,
          producto: { n_producto: 'Arroz chaufa' },
          id_insumo: 22,
          insumo: { n_producto: 'Arroz', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.18,
          estado: 'I',
        },
      ],
      error: null,
    });

    const result = await listarRecetas(recetaQuerySchema.parse({ page: 1, limit: 1 }));

    expect(result.total).toBe(2);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      productoId: 3,
      producto: 'Arroz chaufa',
      estado: 'I',
      insumos: [{ insumoId: 22, cantidad: 0.18 }],
    });
    expect(mocks.range).toHaveBeenCalledWith(0, 999);

    mocks.execute.mockResolvedValueOnce({
      data: [
        {
          id_receta: 10,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado' },
          id_insumo: 20,
          insumo: { n_producto: 'Fideo', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.2,
          estado: 'A',
        },
        {
          id_receta: 9,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado' },
          id_insumo: 21,
          insumo: { n_producto: 'Mariscos', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.15,
          estado: 'A',
        },
      ],
      error: null,
    });
    const completeGroup = await listarRecetas(recetaQuerySchema.parse({ page: 1, limit: 1, productoId: 2 }));
    expect(completeGroup.data[0]?.insumos).toHaveLength(2);
  });

  it('uses the recipe header state independently from ingredient states', async () => {
    const mixedRecipe = [
      {
        id_receta: 10,
        id_producto: 2,
        producto: { n_producto: 'Tallarin saltado', tipo_producto: 'P', estado_receta: 'A' },
        id_insumo: 20,
        insumo: { n_producto: 'Fideo', unidad_medida: { n_unidad: 'kg' } },
        cantidad: 0.2,
        estado: 'A',
      },
      {
        id_receta: 9,
        id_producto: 2,
        producto: { n_producto: 'Tallarin saltado', tipo_producto: 'P', estado_receta: 'A' },
        id_insumo: 21,
        insumo: { n_producto: 'Sillao', unidad_medida: { n_unidad: 'L' } },
        cantidad: 0.03,
        estado: 'I',
      },
    ];

    mocks.execute.mockResolvedValueOnce({ data: mixedRecipe, error: null });
    const activeRecipes = await listarRecetas(recetaQuerySchema.parse({
      page: 1,
      limit: 20,
      estado: 'A',
    }));

    expect(activeRecipes.data[0]).toMatchObject({
      estado: 'A',
      insumos: [{ estado: 'A' }, { estado: 'I' }],
    });

    mocks.execute.mockResolvedValueOnce({ data: mixedRecipe, error: null });
    const inactiveRecipes = await listarRecetas(recetaQuerySchema.parse({
      page: 1,
      limit: 20,
      estado: 'I',
    }));
    expect(inactiveRecipes.data).toEqual([]);
  });

  it('updates the recipe header without changing ingredient states', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: 2, error: null });
    mocks.execute.mockResolvedValueOnce({
      data: [
        {
          id_receta: 10,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado', tipo_producto: 'P', estado_receta: 'I' },
          id_insumo: 20,
          insumo: { n_producto: 'Fideo', unidad_medida: { n_unidad: 'kg' } },
          cantidad: 0.2,
          estado: 'A',
        },
        {
          id_receta: 9,
          id_producto: 2,
          producto: { n_producto: 'Tallarin saltado', tipo_producto: 'P', estado_receta: 'I' },
          id_insumo: 21,
          insumo: { n_producto: 'Sillao', unidad_medida: { n_unidad: 'L' } },
          cantidad: 0.03,
          estado: 'I',
        },
      ],
      error: null,
    });

    const result = await actualizarEstadoReceta(2, { estado: 'I' }, 'admin', 'pc');

    expect(mocks.rpc).toHaveBeenCalledWith('fn_actualizar_estado_receta', {
      p_producto: 2,
      p_estado: 'I',
      p_usumod: 'admin',
      p_pc: 'pc',
    });
    expect(result?.estado).toBe('I');
    expect(result?.insumos.map((insumo) => insumo.estado)).toEqual(['A', 'I']);
  });

  it('filters recipes by product type and searches product names only', async () => {
    const recetaRows = [
      {
        id_receta: 2,
        id_producto: 2,
        producto: { n_producto: 'Limonada', tipo_producto: 'B' },
        id_insumo: 20,
        insumo: { n_producto: 'Azúcar', unidad_medida: { n_unidad: 'kg' } },
        cantidad: 0.1,
        estado: 'A',
      },
      {
        id_receta: 1,
        id_producto: 1,
        producto: { n_producto: 'Arroz chaufa', tipo_producto: 'P' },
        id_insumo: 21,
        insumo: { n_producto: 'Limón', unidad_medida: { n_unidad: 'kg' } },
        cantidad: 0.2,
        estado: 'A',
      },
    ];

    mocks.execute.mockResolvedValueOnce({ data: recetaRows, error: null });
    const bebidas = await listarRecetas(recetaQuerySchema.parse({
      page: 1,
      limit: 20,
      tipo: 'B',
      texto: 'limo',
    }));
    expect(bebidas.data.map((receta) => receta.producto)).toEqual(['Limonada']);
    expect(bebidas.total).toBe(1);

    mocks.execute.mockResolvedValueOnce({ data: recetaRows, error: null });
    const porInsumo = await listarRecetas(recetaQuerySchema.parse({
      page: 1,
      limit: 20,
      texto: 'azúcar',
    }));
    expect(porInsumo.data).toEqual([]);
    expect(porInsumo.total).toBe(0);
  });

  it('rejects empty or duplicate ingredient compositions', () => {
    expect(recetaCreateSchema.safeParse({ productoId: 1, insumos: [] }).success).toBe(false);
    expect(recetaCreateSchema.safeParse({
      productoId: 1,
      insumos: [{ insumoId: 2, cantidad: 1 }, { insumoId: 2, cantidad: 0.5 }],
    }).success).toBe(false);
    expect(recetaCreateSchema.safeParse({
      productoId: 1,
      insumos: [{ insumoId: 2, cantidad: 0.0001 }],
    }).success).toBe(false);
  });

  it('saves the full composition through the atomic database function', async () => {
    mocks.rpc.mockResolvedValue({ data: 2, error: null });

    const productoId = await guardarRecetaCompleta({
      productoId: 2,
      insumos: [{ insumoId: 20, cantidad: 0.25 }, { insumoId: 21, cantidad: 0.1 }],
    }, 'gerente', '192.168.1.1', true);

    expect(productoId).toBe(2);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_reemplazar_receta_completa', {
      p_producto: 2,
      p_insumos: [{ insumoId: 20, cantidad: 0.25 }, { insumoId: 21, cantidad: 0.1 }],
      p_usucre: 'gerente',
      p_pc: '192.168.1.1',
      p_solo_nueva: true,
    });
  });
});
