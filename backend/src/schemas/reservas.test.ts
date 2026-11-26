import { describe, expect, it } from 'vitest';
import { configuracionReservasSchema, reservaQuerySchema } from './reservas.js';

describe('configuracionReservasSchema', () => {
  it.each([0, 15, 60])('accepts a tolerance of %i minutes', (toleranciaLlegadaMinutos) => {
    expect(configuracionReservasSchema.safeParse({ toleranciaLlegadaMinutos }).success).toBe(true);
  });

  it.each([-1, 61, 15.5])('rejects an invalid tolerance of %s minutes', (toleranciaLlegadaMinutos) => {
    expect(configuracionReservasSchema.safeParse({ toleranciaLlegadaMinutos }).success).toBe(false);
  });
});

describe('reservaQuerySchema', () => {
  it('accepts absent reservations as a filter', () => {
    expect(reservaQuerySchema.safeParse({ estado: 'N' }).success).toBe(true);
  });
});
