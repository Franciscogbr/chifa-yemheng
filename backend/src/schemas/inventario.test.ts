import { describe, expect, it } from 'vitest';
import { movimientoQuerySchema, stockQuerySchema } from './inventario.js';

describe('inventario query filters', () => {
  it('does not accept ordering by a removed stock-minimum threshold', () => {
    expect(stockQuerySchema.safeParse({ ordenarPor: 'stock_minimo' }).success).toBe(false);
    expect(stockQuerySchema.parse({ ordenarPor: 'stock_actual' }).ordenarPor).toBe('stock_actual');
  });

  it('accepts inclusive movement date ranges and rejects inverted ranges', () => {
    expect(movimientoQuerySchema.safeParse({ desde: '2026-03-10', hasta: '2026-03-10' }).success).toBe(true);
    expect(movimientoQuerySchema.safeParse({ desde: '2026-03-11', hasta: '2026-03-10' }).success).toBe(false);
  });
});
