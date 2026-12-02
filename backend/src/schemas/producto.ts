import { z } from 'zod';

const tipoSchema = z.enum(['P', 'B', 'I']);
const estadoSchema = z.enum(['A', 'I']);

export const productoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  nombre: z.string().max(50).optional(),
  categoria: z.coerce.number().int().optional(),
  clasificacion: z.string().max(30).optional(),
  estado: estadoSchema.optional(),
  disponible: z.enum(['S', 'N']).optional(),
  carta: z.enum(['S', 'N']).optional(),
  tipo: tipoSchema.optional(),
}).superRefine((query, context) => {
  if (query.clasificacion && query.tipo !== 'I') {
    context.addIssue({
      code: 'custom',
      path: ['clasificacion'],
      message: 'La clasificación solo se filtra para Insumos.',
    });
  }
  if (query.carta === 'S' && (query.estado === 'I' || query.disponible === 'N' || query.tipo === 'I')) {
    context.addIssue({
      code: 'custom',
      path: ['carta'],
      message: 'La carta solo incluye productos pedibles.',
    });
  }
});

const productoFieldsSchema = z.object({
  nombre: z.string().min(1).max(50),
  categoriaId: z.number().int().positive(),
  unidadId: z.number().int().positive(),
  tipo: tipoSchema.default('P'),
  clasificacion: z.string().max(30).nullable().optional(),
  precio: z.number().min(0),
  costo: z.number().min(0).default(0),
  stock: z.number().min(0).default(0),
  controlaStock: z.boolean().default(false),
  tiempo: z.number().int().min(0).optional(),
  disponible: z.boolean().default(true),
  imagen: z.string().max(200).optional().default(''),
  detalle: z.string().max(150).optional().default(''),
  afectoIgv: z.boolean().default(true),
  estado: estadoSchema.default('A'),
});

function validarCamposPorTipo(
  producto: { tipo?: 'P' | 'B' | 'I'; clasificacion?: string | null; tiempo?: number },
  context: z.RefinementCtx,
): void {
  if (producto.tipo && producto.tipo !== 'I' && producto.clasificacion) {
    context.addIssue({
      code: 'custom',
      path: ['clasificacion'],
      message: 'La clasificación solo aplica a Insumos.',
    });
  }
  if (producto.tipo && producto.tipo !== 'P' && producto.tiempo && producto.tiempo > 0) {
    context.addIssue({
      code: 'custom',
      path: ['tiempo'],
      message: 'El tiempo de cocción solo aplica a Preparados.',
    });
  }
}

export const productoCreateSchema = productoFieldsSchema.superRefine(validarCamposPorTipo);

const productoUpdateFieldsSchema = productoFieldsSchema.partial().omit({
  categoriaId: true,
  unidadId: true,
}).extend({
  categoriaId: z.number().int().positive().optional(),
  unidadId: z.number().int().positive().optional(),
});

export const productoUpdateSchema = productoUpdateFieldsSchema.superRefine(validarCamposPorTipo);

export const productoEstadoSchema = z.object({
  estado: estadoSchema,
});

export type ProductoQuery = z.infer<typeof productoQuerySchema>;
export type ProductoCreate = z.infer<typeof productoCreateSchema>;
export type ProductoUpdate = z.infer<typeof productoUpdateSchema>;
export type ProductoEstado = z.infer<typeof productoEstadoSchema>;
