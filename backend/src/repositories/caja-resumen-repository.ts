import { supabase } from '../config/supabase.js';
import {
  resumirMovimientosCajaPorMedio,
  type MovimientoCajaResumenFuente,
  type ResumenMovimientosCaja,
} from '../utils/caja-totales.js';

export interface MovimientoResumen extends ResumenMovimientosCaja {
  saldoInicial: number;
  saldoTeorico: number;
}

/**
 * Resume ingresos y egresos de un turno, separando el efecto sobre el efectivo físico.
 *
 * @param aperturaId id_aperturacaja del turno a resumir.
 */
export async function getMovimientosResumenPorMetodo(
  aperturaId: number,
): Promise<MovimientoResumen> {
  try {
    const { data: turno, error: turnoError } = await supabase
      .from('apertura_caja')
      .select('monto_inicial, monto_sistema')
      .eq('id_aperturacaja', aperturaId)
      .maybeSingle();
    if (turnoError) throw new Error(`DB_RESUMEN_FAIL: ${turnoError.message}`);
    if (!turno) throw new Error('TURNO_NO_EXISTE');

    const rows: Record<string, unknown>[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase
        .from('movimiento_caja')
        .select('monto, afecta_efectivo, tipo_movimiento_caja(n_tipomovimiento), metodo_pago(n_metodopago)')
        .eq('id_aperturacaja', aperturaId)
        .eq('estado', 'A')
        .order('id_movimientocaja', { ascending: true })
        .range(desde, desde + 999);
      if (error) throw new Error(`DB_RESUMEN_FAIL: ${error.message}`);
      const pagina = (data ?? []) as unknown as Record<string, unknown>[];
      rows.push(...pagina);
      if (pagina.length < 1000) break;
    }

    const movimientos: MovimientoCajaResumenFuente[] = rows.map((row) => {
      const medioData = row['metodo_pago'];
      const tipoData = row['tipo_movimiento_caja'];
      const medioRow = (Array.isArray(medioData) ? medioData[0] : medioData) as Record<string, unknown> | null;
      const tipoRow = (Array.isArray(tipoData) ? tipoData[0] : tipoData) as Record<string, unknown> | null;
      return {
        medio: String(medioRow?.['n_metodopago'] ?? 'Otro'),
        monto: Number(row['monto'] ?? 0),
        tipoMovimiento: String(tipoRow?.['n_tipomovimiento'] ?? ''),
        afectaEfectivo: String(row['afecta_efectivo'] ?? 'N') === 'S',
      };
    });

    return {
      ...resumirMovimientosCajaPorMedio(movimientos),
      saldoInicial: Number(turno.monto_inicial ?? 0),
      saldoTeorico: Number(turno.monto_sistema ?? 0),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`NO_SE_PUDO_OBTENER_RESUMEN_MOVIMIENTOS: ${msg}`);
  }
}
