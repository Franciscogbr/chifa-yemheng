import { describe, expect, it } from 'vitest';
import { productoCreateSchema, productoQuerySchema, productoUpdateSchema } from './producto.js';

const insumo = {
  nombre: 'Insumo de prueba',
  categoriaId: 1,
  unidadId: 1,
  tipo: 'I',
  clasificacion: 'VEGETALES',
  precio: 0,
  disponible: false,
};

describe('esquema de producto por tipo', () => {
  it('permite clasificar Insumos y rechaza clasificación en otros tipos', () => {
    expect(productoCreateSchema.safeParse(insumo).success).toBe(true);
    expect(
      productoCreateSchema.safeParse({ ...insumo, tipo: 'B', clasificacion: 'BEBIDAS' }).success,
    ).toBe(false);
  });

  it('rechaza tiempo de cocción en Bebidas tanto al crear como al editar', () => {
    expect(productoCreateSchema.safeParse({ ...insumo, tipo: 'B', clasificacion: null, tiempo: 5 }).success)
      .toBe(false);
    expect(productoUpdateSchema.safeParse({ tipo: 'B', tiempo: 5 }).success).toBe(false);
  });

  it('requiere tipo Insumo para filtrar por clasificación', () => {
    expect(productoQuerySchema.safeParse({ clasificacion: 'VEGETALES', tipo: 'I' }).success).toBe(true);
    expect(productoQuerySchema.safeParse({ clasificacion: 'VEGETALES', tipo: 'P' }).success).toBe(false);
  });

  it('reserva el filtro carta para productos activos y seleccionables', () => {
    expect(productoQuerySchema.safeParse({ carta: 'S' }).success).toBe(true);
    expect(productoQuerySchema.safeParse({ carta: 'S', estado: 'I' }).success).toBe(false);
    expect(productoQuerySchema.safeParse({ carta: 'S', tipo: 'I' }).success).toBe(false);
  });
});
