import { afterEach, describe, expect, it, vi } from 'vitest';
import { comboComponenteSchema, comboCreateSchema } from './combo.js';

const comboBase = {
  nombre: 'Combo prueba',
  precio: 20,
  fechaInicio: '2026-11-30T00:00:00-05:00',
  fechaFin: '2026-11-30T23:59:00-05:00',
  estado: 'A' as const,
  componentes: [{ productoId: 1, cantidad: 1 }],
};

afterEach(() => {
  vi.useRealTimers();
});

describe('comboComponenteSchema', () => {
  it('accepts positive integer quantities', () => {
    expect(comboComponenteSchema.safeParse({ productoId: 1, cantidad: 1 }).success).toBe(true);
    expect(comboComponenteSchema.safeParse({ productoId: 1, cantidad: 3 }).success).toBe(true);
  });

  it('rejects fractional and non-positive quantities', () => {
    expect(comboComponenteSchema.safeParse({ productoId: 1, cantidad: 1.5 }).success).toBe(false);
    expect(comboComponenteSchema.safeParse({ productoId: 1, cantidad: 0 }).success).toBe(false);
  });
});

describe('comboCreateSchema date validation', () => {
  it('allows activating a combo starting today in Lima', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00-05:00'));

    expect(comboCreateSchema.safeParse(comboBase).success).toBe(true);
  });

  it('requires a start date for active combos and rejects starts before today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00-05:00'));

    expect(comboCreateSchema.safeParse({ ...comboBase, fechaInicio: undefined }).success).toBe(false);
    expect(comboCreateSchema.safeParse({
      ...comboBase,
      fechaInicio: '2026-11-29T23:59:00-05:00',
    }).success).toBe(false);
    expect(comboCreateSchema.safeParse({
      ...comboBase,
      estado: 'I',
      fechaInicio: '2026-11-29T23:59:00-05:00',
    }).success).toBe(false);
  });

  it('rejects end dates earlier than the start and expired active combos', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00-05:00'));

    expect(comboCreateSchema.safeParse({
      ...comboBase,
      fechaFin: '2026-11-29T23:59:00-05:00',
    }).success).toBe(false);
    expect(comboCreateSchema.safeParse({
      ...comboBase,
      fechaFin: '2026-11-30T11:59:00-05:00',
    }).success).toBe(false);
  });
});
