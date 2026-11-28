import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from },
}));

import { listarLineasDelivery } from './delivery-order-lines.js';

function crearQuery(table: string, data: unknown[]) {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    neq: vi.fn(),
    is: vi.fn(),
    order: vi.fn(),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data, error: null }).then(resolve, reject),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.neq.mockReturnValue(query);
  query.is.mockReturnValue(query);
  query.order.mockReturnValue(query);
  return { table, query };
}

describe('listarLineasDelivery', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('separa los combos de sus componentes con precio cero', async () => {
    const itemsQuery = crearQuery('detalle_pedido', [{
      id_producto: 22,
      cantidad: 1,
      precio_unitario: 14,
      descuento: 0,
      sub_total: 14,
      nota_cocina: null,
      producto: { n_producto: 'Arroz chaufa' },
    }]);
    const combosQuery = crearQuery('pedido_combo', [{
      id_pedido_combo: 81,
      id_combo: 4,
      nombre_combo: 'Combo Navideño',
      cantidad: 1,
      precio_unitario: 35,
      subtotal: 35,
    }]);
    mocks.from.mockImplementation((table: string) => (
      table === 'detalle_pedido' ? itemsQuery.query : combosQuery.query
    ));

    await expect(listarLineasDelivery(13)).resolves.toEqual({
      items: [{
        idProducto: 22,
        nombre: 'Arroz chaufa',
        cantidad: 1,
        precioUnitario: 14,
        descuento: 0,
        subTotal: 14,
        nota: null,
      }],
      combos: [{
        idPedidoCombo: 81,
        idCombo: 4,
        nombre: 'Combo Navideño',
        cantidad: 1,
        precioUnitario: 35,
        subTotal: 35,
      }],
    });

    expect(itemsQuery.query.is).toHaveBeenCalledWith('id_pedido_combo', null);
    expect(itemsQuery.query.select).toHaveBeenCalledWith(
      expect.stringContaining('producto:producto!fk_detpedido_producto(n_producto)'),
    );
    expect(combosQuery.query.eq).toHaveBeenCalledWith('estado', 'A');
  });
});
