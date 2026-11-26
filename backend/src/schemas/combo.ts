import { z } from 'zod';

function fechaEnLima(fecha: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(fecha));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values['year']}-${values['month']}-${values['day']}`;
}

export const comboComponenteSchema = z.object({
  productoId: z.number().int().positive(),
  cantidad: z.number().int().positive(),
});

export const comboCreateSchema = z.object({
  nombre: z.string().trim().min(1).max(100),
  descripcion: z.string().trim().max(500).optional().nullable(),
  precio: z.number().positive(),
  imagenUrl: z.string().url().optional().nullable(),
  nota: z.string().trim().max(500).optional().nullable(),
  fechaInicio: z.string().datetime({ offset: true }).optional().nullable(),
  fechaFin: z.string().datetime({ offset: true }).optional().nullable(),
  estado: z.enum(['A', 'I']).default('A'),
  componentes: z.array(comboComponenteSchema).min(1).max(50),
}).superRefine((value, context) => {
  if (value.fechaFin && value.fechaInicio && new Date(value.fechaFin) < new Date(value.fechaInicio)) {
    context.addIssue({
      code: 'custom',
      message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
      path: ['fechaFin'],
    });
  }

  if (value.estado !== 'A') return;
  if (!value.fechaInicio) {
    context.addIssue({
      code: 'custom',
      message: 'Ingresa una fecha de inicio para activar el combo.',
      path: ['fechaInicio'],
    });
    return;
  }

  if (fechaEnLima(value.fechaInicio) < fechaEnLima(new Date())) {
    context.addIssue({
      code: 'custom',
      message: 'La fecha de inicio debe ser hoy o una fecha futura para activar el combo.',
      path: ['fechaInicio'],
    });
  }
  if (value.fechaFin && new Date(value.fechaFin) < new Date()) {
    context.addIssue({
      code: 'custom',
      message: 'No se puede activar un combo cuya fecha de fin ya pasó.',
      path: ['fechaFin'],
    });
  }
});

export type ComboCreate = z.infer<typeof comboCreateSchema>;
