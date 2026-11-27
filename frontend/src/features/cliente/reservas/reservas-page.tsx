import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, CalendarDays, CalendarPlus, Clock3, UsersRound, X } from 'lucide-react';
import { Empty, Loading } from '../../../components/ui';
import { ReservaCard, ReservaForm } from '../../../components/ReservaParts';
import { QrScannerModal } from '../../../components/QrScannerModal';
import type { Reserva } from '../../../types/db';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { useReservasRefresco } from '../../../shared/hooks/useReservasRefresco';
import { useCart } from '../../../contexts/CartContext';
import { guardarModoCliente, marcarQrValidado } from '../auth/cliente-mode';
import { limpiarVisitaSesion } from '../consumo/visita-session';

import { API_URL } from '../../../lib/api-url';

export function ClienteReservasPage() {
  const { cliente, token } = useClienteAuth();
  const { setMesaId, setReservaId, clear } = useCart();
  const navigate = useNavigate();
  const [reservasActuales, setReservasActuales] = useState<Reserva[]>([]);
  const [reservasHistorial, setReservasHistorial] = useState<Reserva[]>([]);
  const [reservasCargadas, setReservasCargadas] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reservaAccionId, setReservaAccionId] = useState<number | null>(null);
  const [mensajeAccion, setMensajeAccion] = useState<string | null>(null);
  const [historialAbierto, setHistorialAbierto] = useState(false);
  const [solicitudAbierta, setSolicitudAbierta] = useState(false);
  const [paginaHistorial, setPaginaHistorial] = useState(1);
  const [reservaSeleccionada, setReservaSeleccionada] = useState<{
    id: number;
    mesaId: number;
  } | null>(null);
  const [scannerReservaAbierto, setScannerReservaAbierto] = useState(false);

  const cargarReservas = async () => {
    if (!cliente || !token) return;
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    try {
      const res = await fetch(`${API_URL}/cliente/reservas`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('No se pudieron cargar tus reservas.');
      const body = (await res.json()) as { data?: Reserva[] } | Reserva[];
      const reservas = Array.isArray(body) ? body : (body.data ?? []);
      // Las más recientes primero; fechas nulas van al final
      reservas.sort((a, b) => {
        const aFecha = a.f_reserva ? new Date(a.f_reserva).getTime() : -1;
        const bFecha = b.f_reserva ? new Date(b.f_reserva).getTime() : -1;
        return bFecha - aFecha;
      });
      const reservasActivas = reservas.filter(
        (r) => !r.pedido_cerrado && ['P', 'C', 'A'].includes(String(r.situacion)),
      );
      const reservasHistorial = reservas.filter(
        (r) => r.pedido_cerrado || !['P', 'C', 'A'].includes(String(r.situacion)),
      );
      setReservasActuales(reservasActivas);
      setReservasHistorial(reservasHistorial);
      setReservasCargadas(true);
      if (reservasActivas.length > 0) setSolicitudAbierta(false);
    } catch (e: unknown) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : 'No se pudieron cargar tus reservas.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const { refrescando } = useReservasRefresco(cargarReservas, 10000);

  useEffect(() => {
    void cargarReservas();
  }, [cliente, token, refreshKey]);

  useEffect(() => {
    if (!solicitudAbierta) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSolicitudAbierta(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [solicitudAbierta]);

  async function continuarReserva(reserva: Reserva) {
    if (!token) {
      setMensajeAccion('Tu sesión venció. Inicia sesión nuevamente para continuar.');
      return;
    }
    setReservaAccionId(reserva.id_reserva);
    setMensajeAccion(null);
    try {
      const response = await fetch(
        `${API_URL}/cliente/reservas/${reserva.id_reserva}/continuar`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = await response.json().catch(() => ({})) as {
        error?: string;
        pedidoId?: number | null;
        mesaId?: number | null;
      };
      if (!response.ok) {
        throw new Error(body.error ?? 'No se pudo continuar con esta reserva.');
      }
      if (body.pedidoId) {
        navigate(`/cliente/pedido/${body.pedidoId}`);
        return;
      }
      if (!body.mesaId) {
        throw new Error('La reserva no tiene una mesa asignada para continuar.');
      }
      const seleccion = {
        id: reserva.id_reserva,
        mesaId: body.mesaId,
      };
      setReservaSeleccionada(seleccion);
      setScannerReservaAbierto(true);
    } catch (error) {
      setMensajeAccion(
        error instanceof Error ? error.message : 'No se pudo continuar con esta reserva.',
      );
    } finally {
      setReservaAccionId(null);
    }
  }

  async function guardarAtencionReserva(
    seleccion: { id: number; mesaId: number },
  ) {
    if (!token) return;
    setReservaAccionId(seleccion.id);
    setMensajeAccion(null);
    const controller = new AbortController();
    let tiempoAgotado = false;
    const timeout = window.setTimeout(() => {
      tiempoAgotado = true;
      controller.abort();
    }, 15000);
    try {
      const response = await fetch(`${API_URL}/cliente/pedidos/reserva/atencion`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          reservaId: seleccion.id,
          mesaId: seleccion.mesaId,
          canal: 'QR',
        }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        const mensajes: Record<string, string> = {
          RESERVA_NOT_FOUND: 'No encontramos una reserva activa asociada a tu cuenta.',
          RESERVA_MESA_NO_COINCIDE: 'Ese QR no corresponde a la mesa asignada a esta reserva.',
          RESERVA_CONTINUAR_NO_DISPONIBLE: 'La reserva ya no está disponible para continuar.',
          RESERVA_CANAL_YA_ELEGIDO: 'Esta reserva ya tiene un canal de atención registrado.',
          RESERVA_NO_ATENDIDA: 'El personal debe registrar tu llegada antes de continuar con esta reserva.',
        };
        throw new Error(mensajes[body.error ?? ''] ?? 'No se pudo registrar tu opción de atención.');
      }

      setReservaSeleccionada(null);
      limpiarVisitaSesion(cliente?.id);
      clear();
      setMesaId(String(seleccion.mesaId));
      setReservaId(seleccion.id);
      guardarModoCliente('local');
      marcarQrValidado();
      navigate('/cliente/menu');
    } catch (error) {
      const mensaje = tiempoAgotado
        ? 'El servidor tardó demasiado en responder. Revisa tu conexión e inténtalo nuevamente.'
        : error instanceof TypeError
          ? 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo nuevamente.'
          : error instanceof Error
            ? error.message
            : 'No se pudo registrar tu opción de atención. Inténtalo nuevamente.';
      setMensajeAccion(mensaje);
    } finally {
      window.clearTimeout(timeout);
      setReservaAccionId(null);
    }
  }

  function procesarQrReserva(mesaQrId: string) {
    const seleccion = reservaSeleccionada;
    setScannerReservaAbierto(false);
    if (!seleccion || Number(mesaQrId) !== seleccion.mesaId) {
      setMensajeAccion('Ese QR no corresponde a la mesa asignada a esta reserva. Escanea el QR de tu mesa reservada.');
      return;
    }
    void guardarAtencionReserva(seleccion);
  }

  async function cancelarReserva(reserva: Reserva) {
    if (!token || !window.confirm('¿Quieres cancelar esta reserva?')) return;
    setReservaAccionId(reserva.id_reserva);
    setMensajeAccion(null);
    try {
      const response = await fetch(`${API_URL}/cliente/reservas/${reserva.id_reserva}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (body.error === 'RESERVA_CON_PEDIDO') {
          throw new Error('No se puede cancelar: la reserva ya tiene un pedido asociado.');
        }
        throw new Error(body.error ?? 'No se pudo cancelar la reserva.');
      }
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setMensajeAccion(
        error instanceof Error ? error.message : 'No se pudo cancelar la reserva.',
      );
    } finally {
      setReservaAccionId(null);
    }
  }

  const accionesReserva = {
    onContinuar: (reserva: Reserva) => void continuarReserva(reserva),
    onCancelar: (reserva: Reserva) => void cancelarReserva(reserva),
    busy: reservaAccionId != null,
  };
  const reservasActivas = reservasActuales.filter((r) => ['P', 'C', 'A'].includes(String(r.situacion)));
  const puedeSolicitarReserva = reservasCargadas && !error && reservasActivas.length === 0;
  const historialPorPagina = 5;
  const totalPaginasHistorial = Math.max(1, Math.ceil(reservasHistorial.length / historialPorPagina));
  const paginaHistorialSegura = Math.min(paginaHistorial, totalPaginasHistorial);
  const reservasHistorialPagina = reservasHistorial.slice(
    (paginaHistorialSegura - 1) * historialPorPagina,
    paginaHistorialSegura * historialPorPagina,
  );

  if (!cliente) {
    return (
      <div className="y-shell">
        <main className="y-cliente-page">
          <div className="y-head">
            <Link to="/cliente/inicio" className="y-icon-btn" aria-label="Volver"><ArrowLeft size={18} /></Link>
            <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Reservas</h2>
          </div>
          <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="reservas-guest-title">
            <div className="y-flow-hero__content">
              <span className="y-flow-hero__eyebrow"><CalendarDays size={14} /> Reservas</span>
              <h1 id="reservas-guest-title" className="y-flow-hero__title">Consulta tus reservas.</h1>
              <p className="y-flow-hero__description">
                Inicia sesión para revisar las reservas asociadas a tu cuenta.
              </p>
            </div>
          </section>
          <section className="y-guest-content" aria-label="Acceso a tus reservas">
            <div className="y-guest-section-heading">
              <span className="y-cliente-kicker">Tu cuenta Yemheng</span>
              <h2>Revisa tus reservas</h2>
              <p>Accede para consultar el estado de tus reservas y los detalles de tu visita.</p>
            </div>
            <Link to="/cliente/login" className="y-btn">Iniciar sesión</Link>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="y-shell">
      <main className="y-cliente-page">
        <div className="y-head">
          <Link to="/cliente/inicio" className="y-icon-btn" aria-label="Volver"><ArrowLeft size={18} /></Link>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Reservas</h2>
        </div>
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="reservas-title">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Tu cuenta</span>
            <h1 id="reservas-title" className="y-flow-hero__title">Tus reservas, en un solo lugar.</h1>
            <p className="y-flow-hero__description">Consulta el estado de las reservas vinculadas a tu cuenta.</p>
          </div>
        </section>
        {mensajeAccion && <p className="y-reserva-form__message" role="alert">{mensajeAccion}</p>}

      {(loading && reservasActuales.length === 0 && reservasHistorial.length === 0) && !refrescando ? (
        <Loading text="Cargando reservas…" />
      ) : error ? (
        <div className="y-panel y-cliente-empty" role="alert">
          <b>No pudimos consultar tus reservas</b>
          <p>{error}</p>
        </div>
      ) : (
        <section aria-label="Reservas activas">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-d" style={{ fontSize: 18, margin: 0 }}>Reservas activas</h3>
                <span className="y-chip" aria-label={`${reservasActivas.length} reservas activas`}>
                  {reservasActivas.length}
                </span>
              </div>
              <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 12 }}>
                Solicitudes pendientes y reservas confirmadas.
              </p>
            </div>
            <button
              type="button"
              className="y-btn line sm"
              onClick={() => { setPaginaHistorial(1); setHistorialAbierto(true); }}
            >
              Ver historial de reservas ({reservasHistorial.length})
            </button>
          </div>
          {reservasActivas.length > 0 ? (
            <>
              <div style={{ display: 'grid', gap: 10 }}>
                {reservasActivas.map((r) => (
                  <ReservaCard key={r.id_reserva} r={r} nombre={cliente?.nombre} {...accionesReserva} />
                ))}
              </div>
              <p className="y-reserva-form__note" role="status" style={{ marginTop: 12 }}>
                Ya tienes una reserva activa. Cuando finalice o la canceles, podrás solicitar otra.
              </p>
            </>
          ) : (
            <section className="y-panel" aria-labelledby="reservas-empty-title" style={{
              display: 'grid',
              justifyItems: 'center',
              gap: 12,
              marginTop: 14,
              padding: 'clamp(24px, 5vw, 40px)',
              textAlign: 'center',
              background: 'radial-gradient(ellipse at 50% 0, rgba(201, 164, 92, 0.13), transparent 55%), var(--surface)',
            }}>
              <span style={{
                display: 'grid',
                width: 58,
                height: 58,
                placeItems: 'center',
                borderRadius: 18,
                border: '1px solid rgba(201, 164, 92, 0.35)',
                background: 'rgba(201, 164, 92, 0.12)',
                color: 'var(--gold-dark)',
              }}>
                <CalendarDays size={27} aria-hidden="true" />
              </span>
              <div>
                <h3 id="reservas-empty-title" className="font-d" style={{ margin: 0, fontSize: 20 }}>
                  Tu próxima visita empieza aquí
                </h3>
                <p style={{ maxWidth: 430, margin: '7px auto 0', color: 'var(--muted)', fontSize: 13, lineHeight: 1.6 }}>
                  Elige la fecha, la hora y cuántas personas asistirán. El equipo confirmará la disponibilidad de tu mesa.
                </p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap', color: 'var(--muted)', fontSize: 12 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Clock3 size={15} aria-hidden="true" /> Fecha y hora</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><UsersRound size={15} aria-hidden="true" /> Número de personas</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><CalendarCheck size={15} aria-hidden="true" /> Confirmación del local</span>
              </div>
              {puedeSolicitarReserva && (
                <button
                  type="button"
                  className="y-btn red"
                  onClick={() => setSolicitudAbierta(true)}
                  style={{ marginTop: 4 }}
                >
                  <CalendarPlus size={17} aria-hidden="true" />
                  Solicitar una reserva
                </button>
              )}
              {reservasHistorial.length > 0 && (
                <span style={{ color: 'var(--muted)', fontSize: 11 }}>
                  Tus {reservasHistorial.length} reservas anteriores están en el historial.
                </span>
              )}
            </section>
          )}
        </section>
      )}
      {solicitudAbierta && puedeSolicitarReserva && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSolicitudAbierta(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="solicitud-reserva-title"
            className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl"
          >
            <button
              type="button"
              aria-label="Cerrar solicitud de reserva"
              onClick={() => setSolicitudAbierta(false)}
              className="absolute right-3 top-3 z-10 rounded-full border border-white/40 bg-white/90 p-2 text-gray-600 shadow-sm hover:bg-white"
            >
              <X size={18} />
            </button>
            <h2 id="solicitud-reserva-title" className="sr-only">Solicitar una reserva</h2>
            <ReservaForm
              token={token}
              onDone={() => {
                setSolicitudAbierta(false);
                setReservasCargadas(false);
                setRefreshKey((key) => key + 1);
              }}
            />
          </section>
        </div>
      )}
      {historialAbierto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistorialAbierto(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="historial-reservas-title"
            className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="historial-reservas-title" className="font-d text-xl font-bold text-[#7F1518]">
                  Historial de reservas
                </h2>
                <p className="mt-1 text-sm text-gray-600">
                  Reservas finalizadas y canceladas, de la más reciente a la más antigua.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar historial"
                onClick={() => setHistorialAbierto(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>
            {reservasHistorial.length === 0 ? (
              <Empty title="Historial vacío" sub="Las reservas finalizadas o canceladas aparecerán aquí." />
            ) : (
              <>
                <div className="grid max-h-[60vh] gap-3 overflow-y-auto p-1">
                  {reservasHistorialPagina.map((r) => (
                    <ReservaCard key={r.id_reserva} r={r} nombre={cliente?.nombre} />
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
                  <span className="text-xs text-gray-500">
                    {reservasHistorial.length} reservas · Página {paginaHistorialSegura} de {totalPaginasHistorial}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="y-btn line sm"
                      disabled={paginaHistorialSegura <= 1}
                      onClick={() => setPaginaHistorial((page) => Math.max(1, page - 1))}
                    >
                      Anterior
                    </button>
                    <button
                      type="button"
                      className="y-btn line sm"
                      disabled={paginaHistorialSegura >= totalPaginasHistorial}
                      onClick={() => setPaginaHistorial((page) => Math.min(totalPaginasHistorial, page + 1))}
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}
      <QrScannerModal
        open={scannerReservaAbierto}
        onClose={() => setScannerReservaAbierto(false)}
        onScan={procesarQrReserva}
      />
      </main>
    </div>
  );
}
