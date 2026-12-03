export interface MovimientoMedio {
  medio: string;
  monto: number;
  tipoMovimiento: string;
}

export interface TotalPorMedio {
  medio: string;
  total: number;
}

export interface MovimientoCajaTotal {
  monto: number;
  tipoMovimiento: string;
  afectaEfectivo: boolean;
}

export interface TotalesEfectivoCaja {
  ingresos: number;
  egresos: number;
}

export interface MovimientoCajaResumenFuente extends MovimientoCajaTotal {
  medio: string;
}

export interface MovimientoCajaResumenItem {
  medio: string;
  cantidad: number;
  ingresos: number;
  egresos: number;
  ingresosEfectivo: number;
  egresosEfectivo: number;
  netoEfectivo: number;
}

export interface ResumenMovimientosCaja {
  movimientos: MovimientoCajaResumenItem[];
  totalMovimientos: number;
  totalIngresosEfectivo: number;
  totalEgresosEfectivo: number;
}

function signoMovimiento(tipoMovimiento: string): 1 | -1 {
  const tipo = tipoMovimiento.trim().toUpperCase();
  if (tipo.includes('INGRESO')) return 1;
  if (tipo.includes('EGRESO')) return -1;
  throw new Error('MOVIMIENTO_CAJA_INVALIDO');
}

function redondearMonto(monto: number): number {
  return Math.round(monto * 100) / 100;
}

export function resumirTotalesEfectivo(movimientos: MovimientoCajaTotal[]): TotalesEfectivoCaja {
  let ingresos = 0;
  let egresos = 0;

  for (const movimiento of movimientos) {
    const signo = signoMovimiento(movimiento.tipoMovimiento);
    if (!Number.isFinite(movimiento.monto) || movimiento.monto < 0) {
      throw new Error('MOVIMIENTO_CAJA_INVALIDO');
    }
    if (!movimiento.afectaEfectivo) continue;
    if (signo > 0) ingresos += movimiento.monto;
    else egresos += movimiento.monto;
  }

  return {
    ingresos: redondearMonto(ingresos),
    egresos: redondearMonto(egresos),
  };
}

export function resumirMovimientosCajaPorMedio(
  movimientos: MovimientoCajaResumenFuente[],
): ResumenMovimientosCaja {
  const porMedio = new Map<string, MovimientoCajaResumenItem>();

  for (const movimiento of movimientos) {
    const signo = signoMovimiento(movimiento.tipoMovimiento);
    if (!Number.isFinite(movimiento.monto) || movimiento.monto < 0) {
      throw new Error('MOVIMIENTO_CAJA_INVALIDO');
    }

    const item = porMedio.get(movimiento.medio) ?? {
      medio: movimiento.medio,
      cantidad: 0,
      ingresos: 0,
      egresos: 0,
      ingresosEfectivo: 0,
      egresosEfectivo: 0,
      netoEfectivo: 0,
    };
    item.cantidad += 1;
    if (signo > 0) {
      item.ingresos += movimiento.monto;
      if (movimiento.afectaEfectivo) item.ingresosEfectivo += movimiento.monto;
    } else {
      item.egresos += movimiento.monto;
      if (movimiento.afectaEfectivo) item.egresosEfectivo += movimiento.monto;
    }
    item.netoEfectivo = item.ingresosEfectivo - item.egresosEfectivo;
    porMedio.set(movimiento.medio, item);
  }

  const items = Array.from(porMedio.values()).map((item) => ({
    ...item,
    ingresos: redondearMonto(item.ingresos),
    egresos: redondearMonto(item.egresos),
    ingresosEfectivo: redondearMonto(item.ingresosEfectivo),
    egresosEfectivo: redondearMonto(item.egresosEfectivo),
    netoEfectivo: redondearMonto(item.netoEfectivo),
  }));
  const totalesEfectivo = resumirTotalesEfectivo(movimientos);

  return {
    movimientos: items,
    totalMovimientos: movimientos.length,
    totalIngresosEfectivo: totalesEfectivo.ingresos,
    totalEgresosEfectivo: totalesEfectivo.egresos,
  };
}

export function resumirMovimientosPorMedio(movimientos: MovimientoMedio[]): TotalPorMedio[] {
  const totales = new Map<string, number>();

  for (const movimiento of movimientos) {
    const tipo = movimiento.tipoMovimiento.toUpperCase();
    const signo = tipo.includes('INGRESO') ? 1 : tipo.includes('EGRESO') ? -1 : null;
    if (signo === null || !Number.isFinite(movimiento.monto)) {
      throw new Error('MOVIMIENTO_CAJA_INVALIDO');
    }

    totales.set(
      movimiento.medio,
      (totales.get(movimiento.medio) ?? 0) + signo * movimiento.monto,
    );
  }

  return Array.from(totales, ([medio, total]) => ({ medio, total }));
}
