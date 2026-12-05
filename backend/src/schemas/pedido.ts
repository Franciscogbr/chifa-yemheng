import { z } from 'zod';

const estadoPreparacionSchema = z.enum(['P', 'L', 'A']);

export const ubicacionPedidoQrSchema = z.object({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  precisionMetros: z.number().min(0),
}).strict();

export const pedidoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  estado: z.string().max(20).optional(),
  mesa: z.coerce.number().int().positive().optional(),
  fecha: z.string().optional(),
});

export const pedidoAbrirSchema = z.object({
  tipo: z.number().int().positive(),
  mesa: z.number().int().positive().optional(),
  reservaId: z.number().int().positive().optional(),
  cliente: z.number().int().positive().optional(),
  empleado: z.number().int().positive().optional(),
  comensales: z.number().int().min(1).max(99).optional().default(1),
  obs: z.string().max(200).optional().default(''),
  nombresCuentas: z.array(z.string().trim().min(1).max(80)).max(99).optional().default([]),
}).superRefine((pedido, ctx) => {
  if (pedido.nombresCuentas.length > 0 && pedido.mesa === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['mesa'],
      message: 'Las cuentas separadas requieren una mesa presencial',
    });
  }
  if (pedido.mesa === undefined && pedido.reservaId === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['mesa'],
      message: 'Debe indicar una mesa o una reserva',
    });
  }
});

export const detalleAddSchema = z.object({
  producto: z.number().int().positive(),
  cantidad: z.number().positive(),
  nota: z.string().max(150).optional().default(''),
  descuento: z.number().min(0).optional().default(0),
  cliente: z.number().int().positive().optional(),
});

export const comboPedidoAddSchema = z.object({
  combo: z.number().int().positive(),
  cantidad: z.number().int().positive(),
  nota: z.string().max(150).optional().default(''),
  cliente: z.number().int().positive().optional(),
});

export const pedidoAnularSchema = z.object({
  motivo: z.string().min(1).max(200),
});

export const preparacionUpdateSchema = z.object({
  estado: estadoPreparacionSchema,
});

export const comandaQuerySchema = z.object({
  mesaId: z.coerce.number().int().positive(),
  pedidoId: z.coerce.number().int().positive().optional(),
});

export const cuentaSchema = z.object({
  mesaId: z.number().int().positive(),
});

export const finalizarPedidoSchema = cuentaSchema;

export const detalleTandaSchema = z.object({
  producto: z.number().int().positive(),
  cantidad: z.number().positive(),
  nota: z.string().max(150).optional().default(''),
  descuento: z.number().min(0).optional().default(0),
});

export const tandaSchema = z.object({
  mesa: z.number().int().positive().optional(),
  reservaId: z.number().int().positive().optional(),
  comensales: z.number().int().min(1).max(99).optional().default(1),
  obs: z.string().max(200).optional().default(''),
  detalles: z.array(detalleTandaSchema).max(100).default([]),
  combos: z.array(z.object({
    combo: z.number().int().positive(),
    cantidad: z.number().int().positive(),
    nota: z.string().max(150).optional().default(''),
  })).max(100).default([]),
}).superRefine((value, context) => {
  if ((value.mesa == null) === (value.reservaId == null)) {
    context.addIssue({
      code: 'custom',
      path: ['mesa'],
      message: 'Debe indicar una mesa o una reserva, pero no ambas',
    });
  }
  if (value.detalles.length + value.combos.length === 0) {
    context.addIssue({
      code: 'custom',
      path: ['detalles'],
      message: 'Debe incluir al menos un plato o combo',
    });
  }
  if (value.detalles.length + value.combos.length > 100) {
    context.addIssue({
      code: 'custom',
      path: ['detalles'],
      message: 'La tanda no puede superar 100 elementos',
    });
  }
});

export const modoPagoMesaSchema = z.object({
  modo: z.enum(['CUENTA_UNICA', 'POR_CONSUMO']),
});

export const comboTandaSchema = z.object({
  mesa: z.number().int().positive().optional(),
  reservaId: z.number().int().positive().optional(),
  combo: z.number().int().positive(),
  cantidad: z.number().int().positive(),
  nota: z.string().max(150).optional().default(''),
}).refine((value) => value.mesa != null || value.reservaId != null, {
  message: 'Debe indicar una mesa o una reserva',
});

export const reservaAtencionClienteSchema = z.object({
  mesaId: z.number().int().positive(),
  reservaId: z.number().int().positive().optional(),
  canal: z.enum(['QR', 'MOZO']),
});

export const reservaUnirseQrSchema = z.object({
  mesaId: z.number().int().positive(),
}).strict();

export const joinSettingSchema = z.object({
  aceptaParticipantes: z.boolean(),
});

export type PedidoQuery = z.infer<typeof pedidoQuerySchema>;
export type JoinSetting = z.infer<typeof joinSettingSchema>;
export type PedidoAbrir = z.infer<typeof pedidoAbrirSchema>;
export type DetalleAdd = z.infer<typeof detalleAddSchema>;
export type ComboPedidoAdd = z.infer<typeof comboPedidoAddSchema>;
export type PedidoAnular = z.infer<typeof pedidoAnularSchema>;
export type PreparacionUpdate = z.infer<typeof preparacionUpdateSchema>;
export type ComandaQuery = z.infer<typeof comandaQuerySchema>;
export type Cuenta = z.infer<typeof cuentaSchema>;
export type ModoPagoMesaInput = z.infer<typeof modoPagoMesaSchema>;
export type ReservaAtencionCliente = z.infer<typeof reservaAtencionClienteSchema>;
export type ComboTanda = z.infer<typeof comboTandaSchema>;