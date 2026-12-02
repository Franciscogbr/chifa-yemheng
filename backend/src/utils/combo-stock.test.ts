import { describe, expect, it } from 'vitest';
import { calcularUnidadesDisponiblesCombo } from './combo-stock.js';

const producto = (
  id_producto: number,
  tipo_producto: string,
  stock_actual: number,
  controla_stock = 'S',
  estado_receta: string | null = tipo_producto === 'I' ? null : 'A',
) => ({
  id_producto,
  tipo_producto,
  estado: 'A',
  categoria_estado: 'A',
  estado_receta,
  disponible: 'S',
  controla_stock,
  stock_actual,
});

describe('calcularUnidadesDisponiblesCombo', () => {
  it('suma el consumo de un insumo compartido y descuenta reservas pendientes', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [
        { idProducto: 10, cantidad: 1 },
        { idProducto: 11, cantidad: 1 },
      ],
      [
        producto(10, 'P', 0),
        producto(11, 'P', 0),
        producto(20, 'I', 10),
      ],
      [
        { id_producto: 10, id_insumo: 20, cantidad: 2 },
        { id_producto: 11, id_insumo: 20, cantidad: 3 },
      ],
      [{ id_insumo: 20, cantidad: 1 }],
    );

    expect(unidades).toBe(1);
  });

  it('marca como no disponible un plato sin receta', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [producto(10, 'P', 0)],
      [],
      [],
    );

    expect(unidades).toBe(0);
  });

  it('does not use a disabled recipe when calculating combo availability', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [producto(10, 'P', 0, 'N', 'I'), producto(20, 'I', 10)],
      [{ id_producto: 10, id_insumo: 20, cantidad: 1 }],
      [],
    );

    expect(unidades).toBe(0);
  });

  it('marks a combo unavailable when a component category is disabled', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [{ ...producto(10, 'B', 0), categoria_estado: 'I' }],
      [],
      [],
    );

    expect(unidades).toBe(0);
  });

  it('devuelve cero cuando el stock libre no alcanza para un combo', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [producto(10, 'P', 0), producto(20, 'I', 2)],
      [{ id_producto: 10, id_insumo: 20, cantidad: 2 }],
      [{ id_insumo: 20, cantidad: 1 }],
    );

    expect(unidades).toBe(0);
  });

  it('usa el mismo redondeo de tres decimales que la reserva SQL', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [producto(10, 'P', 0), producto(20, 'I', 0.333)],
      [{ id_producto: 10, id_insumo: 20, cantidad: 0.3334 }],
      [],
    );

    expect(unidades).toBe(1);
  });

  it('no limita combos cuyos componentes no controlan stock', () => {
    const unidades = calcularUnidadesDisponiblesCombo(
      [{ idProducto: 10, cantidad: 1 }],
      [producto(10, 'B', 0, 'N')],
      [],
      [],
    );

    expect(unidades).toBeNull();
  });
});
