import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Settings2, X } from 'lucide-react';
import { NumericInput } from '../../../components/numeric-input';
import { ErrorBox, Loading } from '../../../components/ui';
import {
  listarPedidosCocina,
  type Ticket,
  type TicketLinea,
} from '../staff-service';
import { supabase } from '../../../shared/services/supabase';

const INTERVALO_ACTUALIZACION_MS = 10_000;
const RETRASO_HISTORIAL_KEY = 'chifa.cocina.retraso-historial-segundos';
const RETRASO_HISTORIAL_DEFAULT_SEGUNDOS = 10;
const RETRASO_HISTORIAL_MIN_SEGUNDOS = 1;
const RETRASO_HISTORIAL_MAX_SEGUNDOS = 600;
const TAMANO_PAGINA_HISTORIAL = 10;

const TONE = { P: '#f59e0b', L: '#22c55e', H: '#64748b' };

function timestampFecha(fecha: string | null): number | null {
  if (!fecha) return null;
  const fechaConZona = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(fecha) ? fecha : `${fecha}Z`;
  const timestamp = Date.parse(fechaConZona);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function timestampAtencion(detalle: TicketLinea): number | null {
  return timestampFecha(detalle.fechaAtencion);
}

function esHistorialListo(detalle: TicketLinea, ahora: number, retrasoMs: number): boolean {
  const timestamp = timestampAtencion(detalle);
  return detalle.estadoPreparacion === 'L'
    && timestamp !== null
    && ahora - timestamp >= retrasoMs;
}

function describirError(error: unknown): string {
  const raw = error instanceof Error ? error.message : '';
  if (raw === 'NETWORK_ERROR' || /failed to fetch|networkerror/i.test(raw)) {
    return 'No se pudo conectar con Cocina. Revisa la conexión e inténtalo nuevamente.';
  }
  if (raw.startsWith('FORBIDDEN')) {
    return 'Tu usuario no tiene permiso para consultar los platos de Cocina.';
  }
  return 'No se pudieron cargar los platos. Intenta actualizar el tablero.';
}

export function MozoPlatosModal({ onClose }: { onClose: () => void }) {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorConfiguracion, setErrorConfiguracion] = useState<string | null>(null);
  const [retrasoHistorialSegundos, setRetrasoHistorialSegundos] = useState(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS);
  const [retrasoHistorialDraft, setRetrasoHistorialDraft] = useState(String(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS));
  const [mostrarConfiguracion, setMostrarConfiguracion] = useState(false);
  const [paginaHistorial, setPaginaHistorial] = useState(1);
  const [ahora, setAhora] = useState(Date.now);
  const retrasoHistorialMs = retrasoHistorialSegundos * 1000;
  const hoyISO = new Date().toISOString().slice(0, 10);

  const cargar = useCallback(async () => {
    try {
      setTickets(await listarPedidosCocina());
      setAhora(Date.now());
      setError(null);
    } catch (e) {
      setError(describirError(e));
    }
  }, []);

  const guardarConfiguracion = useCallback(() => {
    const segundos = Number(retrasoHistorialDraft);
    if (
      !Number.isInteger(segundos)
      || segundos < RETRASO_HISTORIAL_MIN_SEGUNDOS
      || segundos > RETRASO_HISTORIAL_MAX_SEGUNDOS
    ) {
      setErrorConfiguracion(`Ingresa un tiempo entero entre ${RETRASO_HISTORIAL_MIN_SEGUNDOS} y ${RETRASO_HISTORIAL_MAX_SEGUNDOS} segundos.`);
      return;
    }
    try {
      window.localStorage.setItem(RETRASO_HISTORIAL_KEY, String(segundos));
    } catch {
      setErrorConfiguracion('No se pudo guardar el tiempo en este navegador.');
      return;
    }
    setRetrasoHistorialSegundos(segundos);
    setAhora(Date.now());
    setErrorConfiguracion(null);
    setMostrarConfiguracion(false);
  }, [retrasoHistorialDraft]);

  useEffect(() => {
    try {
      const guardado = window.localStorage.getItem(RETRASO_HISTORIAL_KEY);
      if (guardado === null) return;
      const segundos = Number(guardado);
      if (
        Number.isInteger(segundos)
        && segundos >= RETRASO_HISTORIAL_MIN_SEGUNDOS
        && segundos <= RETRASO_HISTORIAL_MAX_SEGUNDOS
      ) {
        setRetrasoHistorialSegundos(segundos);
        setRetrasoHistorialDraft(String(segundos));
      }
    } catch {
      setErrorConfiguracion('No se pudo leer la configuración del historial; se usará el tiempo predeterminado.');
    }
  }, []);

  useEffect(() => {
    void cargar();
    let debounceTimer: number | null = null;
    const trigger = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => void cargar(), 200);
    };
    const channel = supabase
      .channel('mozo:platos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'detalle_pedido' }, trigger)
      .subscribe();
    const refreshTimer = window.setInterval(() => void cargar(), INTERVALO_ACTUALIZACION_MS);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [cargar]);

  useEffect(() => {
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [onClose]);

  const productosPorEstado = useMemo(() => (tickets ?? [])
    .flatMap((ticket) => ticket.detalles
      .filter((detalle) =>
        detalle.estadoPreparacion === 'P'
        || (detalle.estadoPreparacion === 'L' && !esHistorialListo(detalle, ahora, retrasoHistorialMs)),
      )
      .map((detalle) => ({
        ticket,
        detalle,
        timestamp: timestampFecha(detalle.fechaSolicitud) ?? 0,
      })))
    .sort((a, b) => a.timestamp - b.timestamp || a.detalle.id - b.detalle.id),
  [tickets, ahora, retrasoHistorialMs]);

  const productosPendientes = productosPorEstado.filter(({ detalle }) => detalle.estadoPreparacion === 'P');
  const productosListos = productosPorEstado.filter(({ detalle }) => detalle.estadoPreparacion === 'L');
  const historialListos = useMemo(() => (tickets ?? [])
    .flatMap((ticket) => ticket.detalles
      .filter((detalle) =>
        esHistorialListo(detalle, ahora, retrasoHistorialMs)
        && detalle.fechaAtencion?.slice(0, 10) === hoyISO,
      )
      .map((detalle) => ({
        ticket,
        detalle,
        timestamp: timestampAtencion(detalle) ?? 0,
      })))
    .sort((a, b) => b.timestamp - a.timestamp),
  [tickets, ahora, retrasoHistorialMs, hoyISO]);
  const totalPaginasHistorial = Math.max(1, Math.ceil(historialListos.length / TAMANO_PAGINA_HISTORIAL));
  const historialListosPagina = historialListos.slice(
    (paginaHistorial - 1) * TAMANO_PAGINA_HISTORIAL,
    paginaHistorial * TAMANO_PAGINA_HISTORIAL,
  );

  useEffect(() => {
    setPaginaHistorial((paginaActual) => Math.min(paginaActual, totalPaginasHistorial));
  }, [totalPaginasHistorial]);

  const proximoTraslado = useMemo(() => {
    if (!tickets) return null;
    const fechas = tickets.flatMap((ticket) => ticket.detalles
      .filter((detalle) => detalle.estadoPreparacion === 'L')
      .map(timestampAtencion)
      .filter((timestamp): timestamp is number => timestamp !== null)
      .map((timestamp) => timestamp + retrasoHistorialMs)
      .filter((timestamp) => timestamp > ahora));
    return fechas.length > 0 ? Math.min(...fechas) : null;
  }, [tickets, ahora, retrasoHistorialMs]);

  useEffect(() => {
    if (proximoTraslado === null) return;
    const timer = window.setTimeout(
      () => setAhora(Date.now()),
      Math.max(0, proximoTraslado - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [proximoTraslado]);

  return (
    <div
      className="ys-veil"
      style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.55)' }}
      onClick={onClose}
    >
      <section
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mozo-platos-title"
        style={{ width: 'min(1280px, 98vw)', maxHeight: '94vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 0 }}
        onClick={(event) => event.stopPropagation()}
      >
        <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--line2)', background: '#f9fafb' }}>
          <div>
            <h2 id="mozo-platos-title" style={{ margin: 0, fontSize: 20 }}>Platos de Cocina</h2>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>Pendientes, listos e historial del día.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              aria-label="Actualizar platos"
              title="Actualizar"
              onClick={() => void cargar()}
            >
              <RefreshCw size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost min-w-44 justify-center px-6"
              style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}
              onClick={() => {
                setRetrasoHistorialDraft(String(retrasoHistorialSegundos));
                setErrorConfiguracion(null);
                setMostrarConfiguracion(true);
              }}
            >
              <Settings2 size={16} aria-hidden="true" style={{ flex: 'none' }} />
              Configurar tiempo
            </button>
            <button type="button" className="btn btn-ghost" aria-label="Cerrar platos" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div style={{ minHeight: 0, overflowY: 'auto', padding: 20 }}>
          {errorConfiguracion && <p role="alert" style={{ color: '#b45309', marginTop: 0 }}>{errorConfiguracion}</p>}
          {error && <ErrorBox msg={error} retry={() => void cargar()} />}
          {tickets === null ? (
            <Loading text="Cargando platos..." />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <section className="ys-col card" aria-label="Productos pendientes" style={{ minWidth: 0, padding: 12 }}>
                  <h3 style={{ color: TONE.P }}>Pendientes</h3>
                  {productosPendientes.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', margin: '8px 4px' }}>No hay productos pendientes.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {productosPendientes.map(({ ticket, detalle }) => (
                        <PlatoCard key={detalle.id} ticket={ticket} detalle={detalle} tone={TONE.P} />
                      ))}
                    </div>
                  )}
                </section>
                <section className="ys-col card" aria-label="Productos listos" style={{ minWidth: 0, padding: 12 }}>
                  <h3 style={{ color: TONE.L }}>Listos</h3>
                  {productosListos.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', margin: '8px 4px' }}>Aún no hay productos listos.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: 8 }}>
                      {productosListos.map(({ ticket, detalle }) => (
                        <PlatoCard key={detalle.id} ticket={ticket} detalle={detalle} tone={TONE.L} />
                      ))}
                    </div>
                  )}
                </section>
                <section className="ys-col card md:col-span-2" style={{ minWidth: 0, padding: 12 }}>
                  <h3 style={{ color: TONE.H }}>Historial de listos</h3>
                  {historialListos.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', margin: '8px 4px' }}>Aún no hay platos listos en el historial.</p>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table aria-label="Historial de platos listos" style={{ width: '100%', minWidth: 680, borderCollapse: 'collapse' }}>
                        <thead>
                          <tr>
                            {['Fecha y hora de listo', 'Plato', 'Cantidad', 'Mesa / canal', 'Pertenece a'].map((columna) => (
                              <th key={columna} scope="col" style={{ borderBottom: '1px solid var(--line2)', color: 'var(--text-muted)', fontSize: 12, padding: 10, textAlign: 'left' }}>
                                {columna}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {historialListosPagina.map(({ ticket, detalle, timestamp }) => (
                            <tr key={detalle.id}>
                              <td style={{ borderBottom: '1px solid var(--line2)', padding: 10, whiteSpace: 'nowrap' }}>
                                {new Date(timestamp).toLocaleString('es-PE', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </td>
                              <td style={{ borderBottom: '1px solid var(--line2)', padding: 10 }}>{detalle.producto}</td>
                              <td style={{ borderBottom: '1px solid var(--line2)', padding: 10 }}>{detalle.cantidad}</td>
                              <td style={{ borderBottom: '1px solid var(--line2)', padding: 10 }}>
                                {ticket.mesaId !== null ? `Mesa ${ticket.mesaNumero ?? ticket.mesaId}` : 'Delivery'}
                              </td>
                              <td style={{ borderBottom: '1px solid var(--line2)', padding: 10 }}>
                                {nombreDestinatario(ticket, detalle)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {historialListos.length > 0 && (
                    <div className="mt-4 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                        Página {paginaHistorial} de {totalPaginasHistorial} — {historialListos.length} platos
                      </p>
                      <div style={{ display: 'flex', gap: 8 }} aria-label="Paginación del historial de cocina">
                        <button
                          className="btn btn-ghost"
                          aria-label="Página anterior del historial"
                          title="Anterior"
                          onClick={() => setPaginaHistorial((paginaActual) => Math.max(1, paginaActual - 1))}
                          disabled={paginaHistorial === 1}
                        >
                          <ChevronLeft size={18} aria-hidden="true" />
                        </button>
                        <button
                          className="btn btn-ghost"
                          aria-label="Página siguiente del historial"
                          title="Siguiente"
                          onClick={() => setPaginaHistorial((paginaActual) => Math.min(totalPaginasHistorial, paginaActual + 1))}
                          disabled={paginaHistorial === totalPaginasHistorial}
                        >
                          <ChevronRight size={18} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </section>
      {mostrarConfiguracion && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 90, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setMostrarConfiguracion(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mozo-platos-config-title"
            style={{ width: 'min(380px, 100%)', padding: 22 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="mozo-platos-config-title" style={{ margin: '0 0 16px' }}>Configurar tiempo de historial</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                guardarConfiguracion();
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                Segundos antes de mover a historial
                <NumericInput
                  className="input"
                  min={RETRASO_HISTORIAL_MIN_SEGUNDOS}
                  max={RETRASO_HISTORIAL_MAX_SEGUNDOS}
                  step={1}
                  required
                  value={retrasoHistorialDraft}
                  onChange={(event) => setRetrasoHistorialDraft(event.target.value)}
                  style={{ width: 180 }}
                />
              </label>
              {errorConfiguracion && <p role="alert" style={{ margin: 0, color: '#b42318' }}>{errorConfiguracion}</p>}
              <div style={{ display: 'flex', justifyContent: 'end', gap: 8, marginTop: 16 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setMostrarConfiguracion(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-gold">Guardar</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function nombreDestinatario(ticket: Ticket, detalle: TicketLinea): string {
  const participantes = ticket.participantes ?? [];
  const clienteId = detalle.clienteId ?? ticket.clienteId
    ?? (participantes.length === 1 ? participantes[0]?.clienteId : undefined);
  if (clienteId == null) return 'Sin asignar';
  return participantes.find((participante) => participante.clienteId === clienteId)?.nombre
    ?? `Cliente ${clienteId}`;
}

function PlatoCard({ ticket, detalle, tone }: { ticket: Ticket; detalle: TicketLinea; tone: string }) {
  return (
    <article
      className="ys-ticket"
      style={{ ['--tone' as string]: tone, display: 'grid', gap: 8, padding: '12px 16px', border: '1px solid var(--border)', borderRadius: 12, background: '#fff' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 32, height: 32, borderRadius: 8, background: '#fef3c7', color: '#92400e', fontWeight: 800 }}>
          {detalle.cantidad}×
        </span>
        <strong style={{ fontSize: 18, color: '#111827' }}>{detalle.producto}</strong>
      </div>
      <span style={{ color: 'var(--text-muted)', fontSize: 13, fontWeight: 600 }}>
        {ticket.mesaId !== null ? `Mesa ${ticket.mesaNumero ?? ticket.mesaId}` : 'Delivery'}
      </span>
      <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
        <strong style={{ color: 'var(--text)' }}>Para:</strong> {nombreDestinatario(ticket, detalle)}
      </span>
      {detalle.nombreComboSnapshot && (
        <span style={{ width: 'fit-content', borderRadius: 8, background: 'var(--surface-low)', border: '1px solid var(--line2)', padding: '3px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)' }}>
          Combo: {detalle.nombreComboSnapshot}
          {detalle.comboNumeroUnidad ? ` · Unidad ${detalle.comboNumeroUnidad}` : ''}
        </span>
      )}
      {detalle.notaCocina?.trim() && (
        <p style={{ margin: 0, paddingTop: 6, borderTop: '1px solid var(--line2)', fontSize: 13, whiteSpace: 'pre-wrap' }}>
          <strong>Nota:</strong> {detalle.notaCocina}
        </p>
      )}
    </article>
  );
}
