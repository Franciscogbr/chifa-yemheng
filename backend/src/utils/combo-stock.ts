type Numeric = number | string;

export interface ComboStockProducto {
  id_producto: number;
  tipo_producto: string;
  estado: string;
  categoria_estado: string | null;
  estado_receta: string | null;
  disponible: string;
  controla_stock: string;
  stock_actual: Numeric;
}

export interface ComboStockReceta {
  id_producto: number;
  id_insumo: number;
  cantidad: Numeric;
}

export interface ComboStockReserva {
  id_insumo: number;
  cantidad: Numeric;
}

export function calcularUnidadesDisponiblesCombo(
  componentes: Array<{ idProducto: number; cantidad: number }>,
  productos: ComboStockProducto[],
  recetas: ComboStockReceta[],
  reservas: ComboStockReserva[],
): number | null {
  if (componentes.length === 0) return 0;

  const productosPorId = new Map(productos.map((producto) => [producto.id_producto, producto]));
  const recetasPorProducto = new Map<number, ComboStockReceta[]>();
  const reservadosPorInsumo = new Map<number, number>();
  const necesidades = new Map<number, number>();

  for (const receta of recetas) {
    const actuales = recetasPorProducto.get(receta.id_producto) ?? [];
    actuales.push(receta);
    recetasPorProducto.set(receta.id_producto, actuales);
  }
  for (const reserva of reservas) {
    reservadosPorInsumo.set(
      reserva.id_insumo,
      (reservadosPorInsumo.get(reserva.id_insumo) ?? 0) + Number(reserva.cantidad),
    );
  }

  for (const componente of componentes) {
    const producto = productosPorId.get(componente.idProducto);
    if (
      !producto ||
      producto.estado !== 'A' ||
      producto.categoria_estado !== 'A' ||
      producto.disponible !== 'S'
    ) return 0;
    if (producto.tipo_producto !== 'P' && producto.tipo_producto !== 'B') return 0;

    const receta = producto.estado_receta === 'A'
      ? recetasPorProducto.get(componente.idProducto) ?? []
      : [];
    if (receta.length === 0) {
      if (producto.tipo_producto === 'P') return 0;
      if (producto.controla_stock === 'S') {
        necesidades.set(
          producto.id_producto,
          (necesidades.get(producto.id_producto) ?? 0) +
            Math.round(componente.cantidad * 1000) / 1000,
        );
      }
      continue;
    }

    for (const ingrediente of receta) {
      const productoInsumo = productosPorId.get(ingrediente.id_insumo);
      if (!productoInsumo || productoInsumo.estado !== 'A' || productoInsumo.tipo_producto !== 'I') {
        return 0;
      }
      if (productoInsumo.controla_stock === 'S') {
        necesidades.set(
          ingrediente.id_insumo,
          (necesidades.get(ingrediente.id_insumo) ?? 0) +
            Math.round(Number(ingrediente.cantidad) * componente.cantidad * 1000) / 1000,
        );
      }
    }
  }

  if (necesidades.size === 0) return null;

  let unidadesDisponibles = Number.POSITIVE_INFINITY;
  for (const [idInsumo, cantidadPorCombo] of necesidades) {
    const producto = productosPorId.get(idInsumo);
    if (!producto || cantidadPorCombo <= 0) return 0;
    const stockLibre = Number(producto.stock_actual) - (reservadosPorInsumo.get(idInsumo) ?? 0);
    const unidadesInsumo = Math.floor(Math.max(0, stockLibre) / cantidadPorCombo + 1e-9);
    unidadesDisponibles = Math.min(unidadesDisponibles, unidadesInsumo);
  }

  return Number.isFinite(unidadesDisponibles) ? unidadesDisponibles : null;
}
