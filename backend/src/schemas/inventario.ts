import { z } from 'zod';

const tipoMovimientoSchema = z.enum(['E', 'S', 'A', 'M']);
const recetaCantidadSchema = z.number().positive().max(9_999_999.999).refine(
  (cantidad) => Math.abs(cantidad * 1000 - Math.round(cantidad * 1000)) < 0.000001,
  { message: 'La cantidad admite hasta tres decimales.' },
);

export const movimientoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  productoId: z.coerce.number().int().positive().optional(),
  tipo: tipoMovimientoSchema.optional(),
  desde: z.iso.date().optional(),
  hasta: z.iso.date().optional(),
}).refine((value) => !value.desde || !value.hasta || value.desde <= value.hasta, {
  path: ['hasta'],
  message: 'La fecha hasta debe ser igual o posterior a la fecha desde.',
});

export const movimientoCreateSchema = z.object({
  productoId: z.number().int().positive(),
  tipo: tipoMovimientoSchema,
  cantidad: z.number().positive(),
  costo: z.number().min(0).default(0),
  motivo: z.string().max(200).optional(),
  documento: z.string().max(50).optional(),
  idPedido: z.number().int().positive().optional(),
});

export const recetaQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  productoId: z.coerce.number().int().positive().optional(),
  texto: z.string().max(100).optional(),
  tipo: z.enum(['P', 'B']).optional(),
  estado: z.enum(['A', 'I']).optional(),
});

export const recetaCreateSchema = z.object({
  productoId: z.number().int().positive(),
  insumos: z.array(z.object({
    insumoId: z.number().int().positive(),
    cantidad: recetaCantidadSchema,
  })).min(1).max(100).refine(
    (insumos) => new Set(insumos.map((insumo) => insumo.insumoId)).size === insumos.length,
    { message: 'No se permiten insumos duplicados.' },
  ),
});

export const recetaReplaceSchema = z.object({
  insumos: recetaCreateSchema.shape.insumos,
});

export const recetaEstadoSchema = z.object({
  estado: z.enum(['A', 'I']),
});

export const stockQuerySchema = z.object({
  productoId: z.coerce.number().int().positive().optional(),
  soloBajoStock: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  nombre: z.string().max(100).optional(),
  categoriaId: z.coerce.number().int().positive().optional(),
  unidadId: z.coerce.number().int().positive().optional(),
  stockMinimoDesde: z.coerce.number().min(0).optional(),
  stockMinimoHasta: z.coerce.number().min(0).optional(),
  stockActualDesde: z.coerce.number().min(0).optional(),
  stockActualHasta: z.coerce.number().min(0).optional(),
  ordenarPor: z.enum(['nombre', 'stock_actual', 'stock_minimo']).optional().default('nombre'),
  ordenDireccion: z.enum(['asc', 'desc']).optional().default('asc'),
});

export const recetaCostoQuerySchema = z.object({
  productoId: z.coerce.number().int().positive(),
});

export type MovimientoQuery = z.infer<typeof movimientoQuerySchema>;
export type MovimientoCreate = z.infer<typeof movimientoCreateSchema>;
export type RecetaQuery = z.infer<typeof recetaQuerySchema>;
export type RecetaCreate = z.infer<typeof recetaCreateSchema>;
export type RecetaReplace = z.infer<typeof recetaReplaceSchema>;
export type RecetaEstado = z.infer<typeof recetaEstadoSchema>;
export type StockQuery = z.infer<typeof stockQuerySchema>;
export type RecetaCostoQuery = z.infer<typeof recetaCostoQuerySchema>;
