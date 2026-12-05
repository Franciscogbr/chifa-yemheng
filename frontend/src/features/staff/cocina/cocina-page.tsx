import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StickyNote, X } from 'lucide-react';
import { NumericInput } from '../../../components/numeric-input';
import { ErrorBox, Loading, PageHeader } from '../../../components/ui';
import { Ico } from '../../../components/Icon';
import {
  cambiarPreparacion,
  listarPedidosCocina,
  type EstadoPreparacion,
  type Ticket,
  type TicketLinea,
} from '../staff-service';
import { supabase } from '../../../shared/services/supabase';
import { StaffFeedbackModal, type StaffFeedback } from '../staff-feedback-modal';

const INTERVALO_ACTUALIZACION_MS = 10_000;
const RETRASO_HISTORIAL_KEY = 'chifa.cocina.retraso-historial-segundos';
const RETRASO_HISTORIAL_DEFAULT_SEGUNDOS = 10;
const RETRASO_HISTORIAL_MIN_SEGUNDOS = 1;
const RETRASO_HISTORIAL_MAX_SEGUNDOS = 600;
const TAMANO_PAGINA_HISTORIAL = 10;

const TONE: Record<string, string> = { P: '#f59e0b', L: '#22c55e', H: '#64748b', A: '#ef4444' };

function describirErrorCocina(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : '';
  const code = raw.split(':', 1)[0]?.trim().toUpperCase() ?? '';
  const known: Record<string, string> = {
    NOT_FOUND: 'La comanda o el producto ya no está disponible. Actualiza el tablero.',
    VALIDATION_ERROR: 'No se pudo aplicar ese cambio. Actualiza el tablero e inténtalo nuevamente.',
    NETWORK_ERROR: 'No se pudo conectar. Revisa la conexión e inténtalo nuevamente.',
    TRANSICION_ESTADO_INVALIDA: 'El estado del producto cambió en otro dispositivo. Actualiza el tablero.',
    STOCK_INSUFICIENTE: 'No hay stock suficiente del producto o de sus insumos. No se marcó como listo.',
    INSUMO_INVALIDO: 'La receta tiene un insumo inactivo o inválido. Revisa la receta antes de continuar.',
  };
  if (known[code]) return known[code];
  if (code.startsWith('DB_') || /failed to fetch|networkerror/i.test(raw)) {
    return 'No se pudo conectar con el servicio. Revisa la conexión e inténtalo nuevamente.';
  }
  return fallback;
}

const AUDIO_URL = '/sonidos/nuevo-pedido.mp3';

function timestampFecha(fecha: string | null): number | null {
  if (!fecha) return null;
  const fechaConZona = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(fecha) ? fecha : `${fecha}Z`;
  const timestamp = Date.parse(fechaConZona);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function timestampAtencion(detalle: TicketLinea): number | null {
  return timestampFecha(detalle.fechaAtencion);
}

function esHistorialListo(detalle: TicketLinea, ahora: number, retrasoHistorialMs: number): boolean {
  const timestamp = timestampAtencion(detalle);
  return detalle.estadoPreparacion === 'L'
    && timestamp !== null
    && ahora - timestamp >= retrasoHistorialMs;
}

export function StaffCocinaPage() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<StaffFeedback | null>(null);
  const [retrasoHistorialSegundos, setRetrasoHistorialSegundos] = useState(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS);
  const [retrasoHistorialDraft, setRetrasoHistorialDraft] = useState(String(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS));
  const [mostrarConfiguracion, setMostrarConfiguracion] = useState(false);
  const [errorConfiguracion, setErrorConfiguracion] = useState<string | null>(null);
  const [paginaHistorial, setPaginaHistorial] = useState(1);
  const [ahora, setAhora] = useState(Date.now);
  const hoyISO = new Date().toISOString().slice(0, 10);
  const [pantallaCompletaAbierta, setPantallaCompletaAbierta] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previousTicketsRef = useRef<Ticket[] | null>(null);
  const retrasoHistorialMs = retrasoHistorialSegundos * 1000;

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
      setErrorConfiguracion('No se pudo leer el tiempo guardado en este navegador.');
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

  const cargar = useCallback(async () => {
    try {
      const datos = await listarPedidosCocina();
      setAhora(Date.now());
      setTickets(datos);
      setError(null);

      const prevIds = new Set(previousTicketsRef.current?.map((t) => t.id) ?? []);
      const nuevo = datos.find((t) => !prevIds.has(t.id));
      if (nuevo) {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          void audioRef.current.play().catch(() => {});
        }
      }
      previousTicketsRef.current = datos;
    } catch (e) {
      setError(describirErrorCocina(e, 'No se pudo cargar la cocina. Intenta actualizar el tablero.'));
    }
  }, []);

  useEffect(() => {
    audioRef.current = new Audio(AUDIO_URL);

    void cargar();
    let debounceTimer: number | null = null;
    const trigger = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => void cargar(), 200);
    };
    const channel = supabase
      .channel('cocina:detalles')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'detalle_pedido' }, trigger)
      .subscribe();
    const refreshTimer = window.setInterval(() => void cargar(), INTERVALO_ACTUALIZACION_MS);
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.clearInterval(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [cargar]);

  const mover = useCallback(
    async (ticketId: number, detalleId: number, estado: EstadoPreparacion) => {
      setBusy(detalleId);
      try {
        await cambiarPreparacion(ticketId, detalleId, estado);
        await cargar();
      } catch (e) {
        setFeedback({
          kind: 'error',
          title: 'No se pudo actualizar el producto',
          description: describirErrorCocina(e, 'Actualiza el tablero e inténtalo nuevamente.'),
        });
      } finally {
        setBusy(null);
      }
    },
    [cargar],
  );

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

  const productosPorEstado = useMemo(() => (tickets ?? [])
    .flatMap((ticket) => ticket.detalles
      .filter((detalle) =>
        detalle.estadoPreparacion === 'P' ||
        (detalle.estadoPreparacion === 'L' && !esHistorialListo(detalle, ahora, retrasoHistorialMs)),
      )
      .map((detalle) => ({
        ticket,
        detalle,
        timestamp: timestampFecha(detalle.fechaSolicitud) ?? 0,
      })))
    .sort((a, b) => a.timestamp - b.timestamp || a.detalle.id - b.detalle.id),
  [tickets, ahora, retrasoHistorialMs]);
  const productosPendientes = useMemo(
    () => productosPorEstado.filter(({ detalle }) => detalle.estadoPreparacion === 'P'),
    [productosPorEstado],
  );
  const productosListos = useMemo(
    () => productosPorEstado.filter(({ detalle }) => detalle.estadoPreparacion === 'L'),
    [productosPorEstado],
  );

  const historialListos = useMemo(() => (tickets ?? [])
    .flatMap((ticket) => ticket.detalles
      .filter((detalle) => esHistorialListo(detalle, ahora, retrasoHistorialMs) && detalle.fechaAtencion?.slice(0, 10) === hoyISO)
      .map((detalle) => ({
        ticket,
        detalle,
        timestamp: timestampAtencion(detalle) ?? 0,
      })))
    .sort((a, b) => b.timestamp - a.timestamp), [tickets, ahora, retrasoHistorialMs, hoyISO]);
  const totalPaginasHistorial = Math.max(1, Math.ceil(historialListos.length / TAMANO_PAGINA_HISTORIAL));
  const historialListosPagina = useMemo(() => {
    const inicio = (paginaHistorial - 1) * TAMANO_PAGINA_HISTORIAL;
    return historialListos.slice(inicio, inicio + TAMANO_PAGINA_HISTORIAL);
  }, [historialListos, paginaHistorial]);

  useEffect(() => {
    setPaginaHistorial((paginaActual) => Math.min(paginaActual, totalPaginasHistorial));
  }, [totalPaginasHistorial]);

  const renderPantallaCompleta = () => {
    if (!pantallaCompletaAbierta) return null;
    const todas: Array<{ ticket: Ticket; detalle: TicketLinea; timestamp: number }> = [];
    (tickets ?? []).forEach((ticket) => {
      ticket.detalles.forEach((detalle) => {
        if (esHistorialListo(detalle, ahora, retrasoHistorialMs) && detalle.fechaAtencion?.slice(0, 10) === hoyISO) {
          todas.push({ ticket, detalle, timestamp: timestampAtencion(detalle) ?? 0 });
        }
      });
    });
    todas.sort((a, b) => b.timestamp - a.timestamp);
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div
          className="w-full max-w-5xl max-h-[90vh] rounded-2xl bg-white shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between bg-gray-50 px-6 py-4 rounded-t-2xl border-b shrink-0 z-10">
            <h2 className="text-xl font-bold text-gray-900">Historial de Cocina — Pantalla Completa</h2>
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <span>Hoy: {hoyISO}</span>
              <span className="text-gray-300">·</span>
              <span>{todas.length} plato(s)</span>
            </div>
            <button
              onClick={() => setPantallaCompletaAbierta(false)}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              <span className="material-symbols-outlined text-[24px]">close</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-6">
            {todas.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <p>No hay platos hoy ({hoyISO}).</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto mb-6">
                  <table className="w-full text-sm border-collapse">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Fecha y hora</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Plato</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Cantidad</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Mesa / Canal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {todas.map(({ ticket, detalle, timestamp }) => (
                        <tr key={detalle.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            {new Date(timestamp).toLocaleString('es-PE', {
                              day: '2-digit', month: '2-digit', year: 'numeric',
                              hour: '2-digit', minute: '2-digit', second: '2-digit',
                            })}
                          </td>
                          <td className="px-4 py-3 text-sm">{detalle.producto}</td>
                          <td className="px-4 py-3 text-sm">{detalle.cantidad}</td>
                          <td className="px-4 py-3 text-sm">
                            {ticket.mesaId !== null ? `Mesa ${ticket.mesaNumero ?? ticket.mesaId}` : 'Delivery'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <p className="text-sm text-gray-500">
                    {todas.length} plato(s) hoy ({hoyISO})
                  </p>
                  <button
                    onClick={() => setPantallaCompletaAbierta(false)}
                    className="rounded-lg px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                  >
                    Cerrar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHeader
        title="Cocina (KDS)"
        sub="Productos separados y ordenados desde el que llegó primero."
        right={(
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn btn-ghost"
              style={{ minWidth: 180 }}
              aria-expanded={mostrarConfiguracion}
              aria-controls="cocina-configurar-tiempo"
              onClick={() => {
                if (mostrarConfiguracion) {
                  setMostrarConfiguracion(false);
                  return;
                }
                setRetrasoHistorialDraft(String(retrasoHistorialSegundos));
                setErrorConfiguracion(null);
                setMostrarConfiguracion(true);
              }}
            >
              Configurar tiempo
            </button>
            <button className="btn btn-ghost" onClick={() => void cargar()}>Refrescar</button>
            <button
              className="btn btn-ghost"
              onClick={() => setPantallaCompletaAbierta(true)}
            >
              Ver pantalla completa
            </button>
          </div>
        )}
      />
      {errorConfiguracion && <p role="alert" style={{ color: '#ef4444', margin: '0 0 12px' }}>{errorConfiguracion}</p>}
      {mostrarConfiguracion && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setMostrarConfiguracion(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cocina-config-modal-title"
            style={{ width: 'min(360px, 100%)', padding: 22 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="cocina-config-modal-title" style={{ margin: '0 0 16px' }}>Configurar tiempo de historial</h2>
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
              <div style={{ display: 'flex', justifyContent: 'end', gap: 8, marginTop: 24 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setMostrarConfiguracion(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-gold">Guardar</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {error && <ErrorBox msg={error} retry={cargar} />}
      {tickets === null && error === null && <Loading text="Cargando comandas..." />}
      {tickets?.length === 0 && !error && (
        <div className="card" style={{ padding: 32, textAlign: 'center' }}>
          <Ico n="chef" size={40} />
          <h3 style={{ margin: '8px 0 0' }}>No hay productos activos</h3>
          <p style={{ color: 'var(--text-muted)' }}>Cuando lleguen pedidos, se verán aquí.</p>
        </div>
      )}
      {tickets && tickets.length > 0 && !error && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="ys-col card" aria-label="Productos pendientes" style={{ minWidth: 0, padding: 12 }}>
            <h3 style={{ color: TONE.P }}>Pendientes</h3>
            {productosPendientes.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: '8px 4px' }}>No hay productos pendientes.</p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {productosPendientes.map(({ ticket, detalle }) => (
                  <div key={detalle.id} className="ys-ticket" style={{ ['--tone' as string]: TONE.P }}>
                    <DetalleLinea ticket={ticket} d={detalle} busy={busy === detalle.id} onMove={mover} />
                  </div>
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
                  <div key={detalle.id} className="ys-ticket" style={{ ['--tone' as string]: TONE.L }}>
                    <DetalleLinea ticket={ticket} d={detalle} busy={busy === detalle.id} onMove={mover} />
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="ys-col card md:col-span-2" style={{ padding: 12 }}>
            <h3 style={{ color: TONE.H }}>Historial de listos</h3>
            {historialListos.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: '8px 4px' }}>Aún no hay platos listos en el historial.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table aria-label="Historial de platos listos" style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      {['Fecha y hora de listo', 'Plato', 'Cantidad', 'Mesa / canal'].map((columna) => (
                        <th
                          key={columna}
                          scope="col"
                          style={{ borderBottom: '1px solid var(--line2)', color: 'var(--text-muted)', fontSize: 12, padding: 10, textAlign: 'left' }}
                        >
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
                    onClick={() => setPaginaHistorial((paginaActual) => Math.max(1, paginaActual - 1))}
                    disabled={paginaHistorial === 1}
                  >
                    Anterior
                  </button>
                  <button
                    className="btn btn-ghost"
                    onClick={() => setPaginaHistorial((paginaActual) => Math.min(totalPaginasHistorial, paginaActual + 1))}
                    disabled={paginaHistorial === totalPaginasHistorial}
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
      {feedback && (
        <StaffFeedbackModal
          feedback={feedback}
          onClose={() => setFeedback(null)}
          onAction={async () => {
            setTickets(await listarPedidosCocina());
            setError(null);
          }}
          actionLabel="Actualizar tablero"
        />
      )}
      {renderPantallaCompleta()}
    </div>
  );
}

function DetalleLinea({
  ticket,
  d,
  busy,
  onMove,
}: {
  ticket: Ticket;
  d: TicketLinea;
  busy: boolean;
  onMove: (t: number, d: number, e: EstadoPreparacion) => Promise<void>;
}) {
  const estado = d.estadoPreparacion;
  const [notaAbierta, setNotaAbierta] = useState(false);
  const [confirmarAnulacion, setConfirmarAnulacion] = useState(false);

  useEffect(() => {
    if (!notaAbierta) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNotaAbierta(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [notaAbierta]);

  return (
    <>
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '12px 16px',
        border: '1px solid var(--border)',
        borderRadius: 12,
        background: '#fff',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            minWidth: 32, height: 32, borderRadius: 8, background: '#fef3c7', color: '#92400e',
            fontWeight: 800, fontSize: 16,
          }}>
            {d.cantidad}×
          </span>
          <span style={{ flex: 1, fontSize: 20, fontWeight: 700, color: '#111827' }}>{d.producto}</span>
          {d.notaCocina?.trim() && (
            <button
              type="button"
              aria-label={`Ver nota de ${d.producto}`}
              title="Ver nota del cliente"
              onClick={() => setNotaAbierta(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flex: 'none',
                width: 40,
                height: 40,
                marginLeft: 'auto',
                border: '1px solid #fbbf24',
                borderRadius: 10,
                background: '#fffbeb',
                color: '#92400e',
                cursor: 'pointer',
              }}
            >
              <StickyNote size={19} aria-hidden="true" />
            </button>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>📋</span>
          <span style={{ fontWeight: 600, color: '#374151' }}>
            {ticket.mesaId !== null ? `Mesa ${ticket.mesaNumero ?? ticket.mesaId}` : 'Delivery'}
          </span>
        </div>
        {d.nombreComboSnapshot && (
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            borderRadius: 8, background: 'var(--surface-low)', border: '1px solid var(--line2)',
            padding: '3px 8px', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)',
          }}>
            Combo: {d.nombreComboSnapshot}
            {d.comboNumeroUnidad ? ` · Unidad ${d.comboNumeroUnidad}` : ''}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          {estado !== 'L' && estado !== 'A' && (
            <button
              className="btn btn-ghost"
              disabled={busy}
              style={{
                color: '#dc2626', border: '1px solid #fca5a5', background: '#fff',
                padding: '8px 16px', borderRadius: 8, fontWeight: 600, fontSize: 14,
              }}
              onClick={() => setConfirmarAnulacion(true)}
            >
              ❌ Anular plato
            </button>
          )}
          {estado === 'P' && (
            <button className="btn btn-gold" disabled={busy} onClick={() => void onMove(ticket.id, d.id, 'L')}
              style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff', padding: '8px 16px', borderRadius: 8, fontWeight: 600, fontSize: 14 }}>
              ✅ Marcar listo
            </button>
          )}
        </div>
      </div>
      {notaAbierta && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setNotaAbierta(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`cocina-nota-title-${d.id}`}
            style={{ width: 'min(420px, 100%)', padding: 22 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <h2 id={`cocina-nota-title-${d.id}`} style={{ margin: 0 }}>Nota del cliente</h2>
              <button
                type="button"
                className="btn btn-ghost"
                aria-label="Cerrar nota"
                onClick={() => setNotaAbierta(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p style={{ margin: '18px 0 0', color: d.notaCocina ? 'var(--text)' : 'var(--text-muted)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {d.notaCocina || 'El cliente no dejó una nota para este plato.'}
            </p>
          </section>
        </div>
      )}
      {confirmarAnulacion && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => {
            if (!busy) setConfirmarAnulacion(false);
          }}
        >
          <section
            className="card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`cocina-anular-title-${d.id}`}
            aria-describedby={`cocina-anular-description-${d.id}`}
            style={{ width: 'min(420px, 100%)', padding: 22 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={`cocina-anular-title-${d.id}`} style={{ margin: 0 }}>Confirmar anulación</h2>
            <p id={`cocina-anular-description-${d.id}`} style={{ margin: '14px 0 0', color: 'var(--text-muted)' }}>
              ¿Anular {d.cantidad} × {d.producto} del pedido #{ticket.id}? Esta acción retirará el plato de Cocina.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => setConfirmarAnulacion(false)}
              >
                Volver
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                style={{ color: '#dc2626', border: '1px solid #fca5a5', background: '#fff' }}
                onClick={async () => {
                  await onMove(ticket.id, d.id, 'A');
                  setConfirmarAnulacion(false);
                }}
              >
                {busy ? 'Anulando…' : 'Confirmar anulación'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
