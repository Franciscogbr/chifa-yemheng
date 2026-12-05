import { useCallback, useEffect, useState } from 'react';
import { Loading } from '../../../components/ui';
import {
  registrarArqueo,
  type ArqueoResultado,
  verMovimientosResumen,
  type MovimientoResumen,
} from '../staff-service';

const fmt = (n: number) => `S/ ${n.toFixed(2)}`;

interface Props {
  cajaId: number;
  aperturaId: number;
  cajaNombre: string;
  onHecho: (msg: string) => void;
  onBlocked: (codigo: string) => void;
}

export function CajaArqueo({ cajaId, aperturaId, cajaNombre, onHecho, onBlocked }: Props) {
  const [resumen, setResumen] = useState<MovimientoResumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [observacion, setObservacion] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ArqueoResultado | null>(null);

  useEffect(() => {
    setCargando(true);
    setError(null);
    void verMovimientosResumen(aperturaId)
      .then((r) => {
        setResumen(r);
        setCargando(false);
      })
      .catch((e) => {
        setError((e as Error).message);
        setCargando(false);
      });
  }, [aperturaId]);

  const totalTransacciones = resumen?.totalMovimientos ?? 0;
  const totalIngresos = resumen?.movimientos.reduce((total, movimiento) => total + movimiento.ingresos, 0) ?? 0;
  const totalEgresos = resumen?.movimientos.reduce((total, movimiento) => total + movimiento.egresos, 0) ?? 0;
  const netoEfectivo = (resumen?.totalIngresosEfectivo ?? 0) - (resumen?.totalEgresosEfectivo ?? 0);
  const saldoEfectivoCalculado = (resumen?.saldoInicial ?? 0) + netoEfectivo;
  const diferenciaSaldoTeorico = (resumen?.saldoTeorico ?? 0) - saldoEfectivoCalculado;

  const enviar = useCallback(async () => {
    setError(null);
    setEnviando(true);
    try {
      const r = await registrarArqueo({
        cajaId,
        denominaciones: [],
        observacion,
      });
      setResultado(r);
      onHecho(
        r.resultado === 'CUADRADA'
          ? `Arqueo cuadrado. ${cajaNombre} quedó cerrada.`
          : `${cajaNombre} quedó cerrada con arqueo ${r.resultado.toLowerCase()} (${fmt(r.diferencia)}).`,
      );
    } catch (e) {
      if (e instanceof Error && e.message === 'PEDIDOS_POR_COBRAR') {
        onBlocked(e.message);
      } else {
        setError(e instanceof Error ? e.message : 'No se pudo registrar el arqueo.');
      }
    } finally {
      setEnviando(false);
    }
  }, [cajaId, cajaNombre, observacion, onHecho, onBlocked]);

  if (resultado) {
    return (
      <div className="caja-validaciones y-panel y-panel-card" aria-label="Arqueo registrado">
        <h2 style={{ margin: 0, fontFamily: 'var(--font-d)', fontSize: 22 }}>Arqueo registrado</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>
          Sistema {fmt(resultado.sistema)} · Contado {fmt(resultado.declarado)} ·{' '}
          <b style={{ color: resultado.diferencia === 0 ? 'var(--color-success)' : 'var(--text)' }}>
            {resultado.resultado} {fmt(resultado.diferencia)}
          </b>
        </p>
        <ul style={{ color: 'var(--text-muted)', fontSize: 13, margin: '8px 0 0', paddingLeft: 18 }}>
          <li>El turno quedó cerrado; no requiere aprobación adicional.</li>
        </ul>
      </div>
    );
  }

  return (
    <div className="caja-validaciones y-panel y-panel-card" aria-label="Arqueo del turno">
      <div className="caja-section-heading">
        <h2>Arqueo automático del turno · {cajaNombre}</h2>
        <span className="caja-count">🧾</span>
      </div>

      {cargando ? (
        <Loading text="Cargando movimientos del turno…" compact />
      ) : error ? (
        <div className="y-chip bad" style={{ marginTop: 10 }}>
          {error}
        </div>
      ) : (
        <>
          <table
            style={{ width: '100%', borderCollapse: 'collapse', marginTop: 10, fontSize: 13 }}
          >
            <thead>
              <tr
                style={{
                  textAlign: 'left',
                  color: 'var(--text-muted)',
                  fontSize: 11,
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <th style={{ padding: '8px 4px' }}>Concepto / medio</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>Transacciones</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>Ingresos</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>Egresos</th>
                <th style={{ padding: '8px 4px', textAlign: 'right' }}>Neto del medio</th>
              </tr>
            </thead>
            <tbody>
              {resumen?.movimientos.map((m) => (
                <tr
                  key={m.medio}
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <td style={{ padding: '8px 4px' }}>{m.medio}</td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                    {m.cantidad}
                  </td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                    {fmt(m.ingresos)}
                  </td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                    {fmt(m.egresos)}
                  </td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                    {fmt(m.ingresos - m.egresos)}
                  </td>
                </tr>
              ))}
              {resumen?.movimientos.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    style={{ padding: '8px 4px', color: 'var(--text-muted)' }}
                  >
                    No hay movimientos registrados en este turno.
                  </td>
                </tr>
              )}
              <tr
                style={{
                  fontWeight: 'bold',
                  borderTop: '2px solid var(--border)',
                }}
              >
                <td style={{ padding: '8px 4px' }}>Total de movimientos</td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                  {totalTransacciones}
                </td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>{fmt(totalIngresos)}</td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>{fmt(totalEgresos)}</td>
                <td style={{ padding: '8px 4px', textAlign: 'right' }}>{fmt(totalIngresos - totalEgresos)}</td>
              </tr>
            </tbody>
          </table>
          <section
            aria-label="Resumen del efectivo físico"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 12,
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: 'var(--surface-subtle, #f8fafc)',
              border: '1px solid var(--border)',
            }}
          >
            <div>
              <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: 11 }}>Saldo inicial en efectivo</span>
              <strong>{fmt(resumen?.saldoInicial ?? 0)}</strong>
            </div>
            <div>
              <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: 11 }}>Neto de movimientos en efectivo</span>
              <strong>{fmt(netoEfectivo)}</strong>
            </div>
            <div>
              <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: 11 }}>Saldo teórico final de caja</span>
              <strong>{fmt(resumen?.saldoTeorico ?? 0)}</strong>
            </div>
          </section>
          <p style={{ color: 'var(--text-muted)', fontSize: 12, margin: '8px 0 0' }}>
            El saldo final se calcula con el saldo inicial más el neto en efectivo. Los demás medios se incluyen en el total de movimientos, pero no alteran el efectivo físico.
          </p>
          {Math.abs(diferenciaSaldoTeorico) >= 0.01 && (
            <p role="alert" style={{ color: '#b42318', fontSize: 12, margin: '8px 0 0' }}>
              El saldo teórico reportado ({fmt(resumen?.saldoTeorico ?? 0)}) no coincide con el cálculo del arqueo ({fmt(saldoEfectivoCalculado)}). Actualiza el resumen antes de cerrar.
            </p>
          )}

          <label
            style={{
              display: 'grid',
              gap: 5,
              marginTop: 14,
              fontSize: 11,
              color: 'var(--text-muted)',
            }}
          >
            Observación (opcional)
            <textarea
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              rows={2}
              maxLength={200}
              className="input"
              placeholder="Ej: observación del arqueo automático"
            />
          </label>

          <button
            className="y-btn primary"
            style={{ width: '100%', marginTop: 14, minHeight: 42, background: '#A61E22', borderColor: '#A61E22', color: '#fff' }}
            disabled={enviando}
            onClick={() => void enviar()}
          >
            {enviando ? 'Cerrando caja…' : 'Registrar arqueo y cerrar caja'}
          </button>
        </>
      )}
    </div>
  );
}
