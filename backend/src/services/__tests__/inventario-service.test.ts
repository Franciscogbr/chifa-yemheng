import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listarRecetas: vi.fn(),
  obtenerProducto: vi.fn(),
}));

vi.mock('../../repositories/inventario-repository.js', () => ({
  listarRecetas: mocks.listarRecetas,
}));

vi.mock('../../repositories/productos-repository.js', () => ({
  obtenerProducto: mocks.obtenerProducto,
}));

import { getCostoRecetaService } from '../inventario-service.js';

describe('getCostoRecetaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calculates cost from active recipe ingredients only', async () => {
    mocks.listarRecetas.mockResolvedValue({
      data: [{
        productoId: 10,
        producto: 'Arroz chaufa',
        estado: 'A',
        insumos: [
          { insumoId: 1, cantidad: 0.2, estado: 'A' },
          { insumoId: 2, cantidad: 0.1, estado: 'I' },
        ],
      }],
    });
    mocks.obtenerProducto.mockResolvedValue({
      id: 1,
      nombre: 'Pollo',
      unidad: 'kg',
      costo: 10,
    });

    const result = await getCostoRecetaService({ productoId: 10 });

    expect(result.costoTotal).toBe(2);
    expect(result.detalles).toEqual([{
      insumoId: 1,
      insumo: 'Pollo',
      cantidad: 0.2,
      unidad: 'kg',
      costoUnitario: 10,
      subtotal: 2,
    }]);
    expect(mocks.obtenerProducto).toHaveBeenCalledTimes(1);
  });
});
