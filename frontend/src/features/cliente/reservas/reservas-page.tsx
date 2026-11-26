import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarDays, X } from 'lucide-react';
import { Loading, Empty } from '../../../components/ui';
import { ReservaCard } from '../../../components/ReservaParts';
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reservaAccionId, setReservaAccionId] = useState<number | null>(null);
  const [mensajeAccion, setMensajeAccion] = useState<string | null>(null);
  const [historialAbierto, setHistorialAbierto] = useState(false);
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
              <h3 className="font-d" style={{ fontSize: 18, margin: 0 }}>Reservas activas</h3>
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
            <div style={{ display: 'grid', gap: 10 }}>
              {reservasActivas.map((r) => (
                <ReservaCard key={r.id_reserva} r={r} nombre={cliente?.nombre} {...accionesReserva} />
              ))}
            </div>
          ) : (
            <Empty title="No tienes reservas activas" sub="Tus reservas finalizadas o canceladas están en el historial." />
          )}
        </section>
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
