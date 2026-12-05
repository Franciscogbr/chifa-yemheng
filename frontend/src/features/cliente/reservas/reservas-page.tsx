import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarCheck, CalendarDays, CalendarPlus, Check, Clock3, History, Loader2, Pencil, UsersRound, X } from 'lucide-react';
import { Empty, Loading } from '../../../components/ui';
import { ReservaCard, ReservaForm } from '../../../components/ReservaParts';
import { QrScannerModal } from '../../../components/QrScannerModal';
import type { Reserva } from '../../../types/db';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { useReservasRefresco } from '../../../shared/hooks/useReservasRefresco';
import { useCart } from '../../../contexts/CartContext';
import { guardarModoCliente, marcarQrValidado } from '../auth/cliente-mode';
import { limpiarVisitaSesion } from '../consumo/visita-session';
import { prepararEscaneoPedidoQr, verificarUbicacionPedidoQr } from '../mesa/qr-order-location';
import { mensajeError } from '../../../shared/errors';

import { API_URL } from '../../../lib/api-url';

interface MesaAlternativaReserva {
  mesaId: number;
  numero: string;
  capacidad: number;
  ambiente: string;
  disponible: boolean;
  razon?: string;
}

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
  const [mapaReservaAbierto, setMapaReservaAbierto] = useState(false);
  const [mapaReservaCargando, setMapaReservaCargando] = useState(false);
  const [mesasReserva, setMesasReserva] = useState<MesaAlternativaReserva[]>([]);

  // Editar reserva
  const [edicionAbierta, setEdicionAbierta] = useState(false);
  const [reservaEnEdicion, setReservaEnEdicion] = useState<Reserva | null>(null);
  const [editFecha, setEditFecha] = useState('');
  const [editHora, setEditHora] = useState('');
  const [editPersonas, setEditPersonas] = useState(2);
  const [editCapacidadMaxima, setEditCapacidadMaxima] = useState<number | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editBuscando, setEditBuscando] = useState(false);
  const [editDisponible, setEditDisponible] = useState<boolean | null>(null);
  const [editMesasDisponibles, setEditMesasDisponibles] = useState<MesaAlternativaReserva[]>([]);
  const [editMesaSeleccionada, setEditMesaSeleccionada] = useState<number | null>(null);
  const [editGuardando, setEditGuardando] = useState(false);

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

  useEffect(() => {
    const modalActivo =
      solicitudAbierta ||
      historialAbierto ||
      mapaReservaAbierto ||
      edicionAbierta ||
      scannerReservaAbierto;
    if (!modalActivo) return;

    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflowAnterior;
    };
  }, [solicitudAbierta, historialAbierto, mapaReservaAbierto, edicionAbierta, scannerReservaAbierto]);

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
        await verificarUbicacionPedidoQr(token);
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
      const ubicacion = await verificarUbicacionPedidoQr(token);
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
          ubicacion,
        }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (body.error === 'MESA_OCUPADA') {
          await cargarMapaMesasReserva(seleccion.id);
          return;
        }
        const mensajes: Record<string, string> = {
          RESERVA_NOT_FOUND: 'No encontramos una reserva activa asociada a tu cuenta.',
          RESERVA_NO_ATENDIDA: 'El equipo aún no registra tu llegada. Avísales para poder continuar.',
          RESERVA_MESA_NO_COINCIDE: 'Ese QR no corresponde a la mesa asignada a esta reserva.',
          RESERVA_CONTINUAR_NO_DISPONIBLE: 'La reserva ya no está disponible para continuar.',
          RESERVA_CANAL_YA_ELEGIDO: 'Esta reserva ya tiene un canal de atención registrado.',
        };
        throw new Error(mensajes[body.error ?? ''] ?? 'No se pudo registrar tu opción de atención.');
      }

      setReservaSeleccionada(null);
      setMapaReservaAbierto(false);
      limpiarVisitaSesion(cliente?.id);
      clear();
      setMesaId(String(seleccion.mesaId));
      setReservaId(seleccion.id);
      guardarModoCliente('local');
      marcarQrValidado();
      navigate('/cliente/menu');
    } catch (error) {
      const codigo = error instanceof Error ? error.message : '';
      const errorDeUbicacion = codigo.startsWith('UBICACION_')
        || codigo === 'FUERA_DE_RANGO_QR'
        || codigo === 'RADIO_PEDIDO_QR_NO_CONFIGURADO';
      const mensaje = tiempoAgotado
        ? 'El servidor tardó demasiado en responder. Revisa tu conexión e inténtalo nuevamente.'
        : errorDeUbicacion
          ? mensajeError(codigo)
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

  async function cargarMapaMesasReserva(reservaId: number) {
    if (!token) return;
    setMapaReservaCargando(true);
    setMensajeAccion(null);
    try {
      const response = await fetch(`${API_URL}/cliente/reservas/${reservaId}/mesas`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({})) as {
        error?: string;
        mesas?: MesaAlternativaReserva[];
      };
      if (!response.ok) {
        throw new Error(body.error ?? 'No se pudo consultar el mapa de mesas.');
      }
      setMesasReserva(body.mesas ?? []);
      setMapaReservaAbierto(true);
    } catch (error) {
      setMensajeAccion(
        error instanceof Error ? error.message : 'No se pudo consultar el mapa de mesas.',
      );
    } finally {
      setMapaReservaCargando(false);
    }
  }

  function seleccionarMesaAlternativa(mesaId: number) {
    if (!reservaSeleccionada) return;
    const seleccion = { id: reservaSeleccionada.id, mesaId };
    setMapaReservaAbierto(false);
    void guardarAtencionReserva(seleccion);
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

  function abrirEdicion(reserva: Reserva) {
    const fReserva = reserva.f_reserva ? String(reserva.f_reserva) : '';
    setReservaEnEdicion(reserva);
    setEditFecha(fReserva.slice(0, 10));
    setEditHora(fReserva.slice(11, 16) || '19:00');
    setEditPersonas(Number(reserva.n_personas) || 2);
    setEditCapacidadMaxima(null);
    setEditError(null);
    setEditDisponible(null);
    setEditMesasDisponibles([]);
    setEditMesaSeleccionada(null);
    setEdicionAbierta(true);
  }

  useEffect(() => {
    if (!edicionAbierta || !token) return;
    let active = true;
    setEditCapacidadMaxima(null);
    fetch(`${API_URL}/cliente/reservas/capacidad-maxima`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((body) => {
        if (!active) return;
        if (typeof body.capacidadMaxima === 'number') {
          setEditCapacidadMaxima(body.capacidadMaxima);
        }
      })
      .catch(() => { /* ignore */ });
    return () => { active = false; };
  }, [edicionAbierta, token]);

  useEffect(() => {
    if (!edicionAbierta || !editFecha || !editHora || !token || editCapacidadMaxima === null) {
      return;
    }
    const controller = new AbortController();
    setEditBuscando(true);
    setEditDisponible(null);
    setEditError(null);
    const query = new URLSearchParams({
      fecha: editFecha,
      hora: editHora,
      comensales: String(editPersonas),
    });
    fetch(`${API_URL}/cliente/reservas/disponibilidad?${query.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!r.ok) throw new Error(body.error ?? 'No se pudo consultar la disponibilidad.');
        setEditMesasDisponibles(body.mesas ?? []);
        setEditDisponible(body.disponible === true);
        if (reservaEnEdicion?.id_mesa != null) {
          const mesaActual = (body.mesas ?? []).find(
            (m: MesaAlternativaReserva) => m.mesaId === reservaEnEdicion.id_mesa && m.disponible,
          );
          if (mesaActual) {
            setEditMesaSeleccionada(mesaActual.mesaId);
          } else {
            setEditMesaSeleccionada(null);
          }
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setEditMesasDisponibles([]);
        setEditMesaSeleccionada(null);
        setEditError(
          error instanceof Error ? error.message : 'No se pudo consultar la disponibilidad.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setEditBuscando(false);
      });
    return () => controller.abort();
  }, [edicionAbierta, editFecha, editHora, editPersonas, editCapacidadMaxima, token, reservaEnEdicion]);

  async function guardarEdicion() {
    if (!reservaEnEdicion || !token) return;
    if (!editDisponible || editMesaSeleccionada == null) {
      setEditError('Selecciona una fecha, hora y mesa disponibles.');
      return;
    }
    setEditGuardando(true);
    setEditError(null);
    try {
      const response = await fetch(`${API_URL}/cliente/reservas/${reservaEnEdicion.id_reserva}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fecha: editFecha,
          hora: editHora,
          comensales: editPersonas,
          mesaId: editMesaSeleccionada,
        }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        const mensajes: Record<string, string> = {
          RESERVA_NOT_FOUND: 'No encontramos la reserva.',
          RESERVA_ESTADO_INVALIDO: 'Esta reserva ya no se puede editar.',
          RESERVA_CON_PEDIDO: 'No se puede editar: la reserva ya tiene un pedido asociado.',
          CAPACIDAD_SUPERIOR_A_MESA_MAXIMA: 'La cantidad de personas supera la capacidad de la mesa más grande.',
          SIN_MESAS_DISPONIBLES: 'No hay mesas disponibles para ese horario. Elige otra fecha u hora.',
          MESA_NO_DISPONIBLE: 'La mesa elegida ya no está disponible. Elige otra.',
          FECHA_HORA_INVALIDAS: 'Ingresa una fecha y hora válidas.',
          RESERVA_FECHA_PASADA: 'La fecha y hora deben ser futuras.',
        };
        throw new Error(mensajes[body.error ?? ''] ?? body.error ?? 'No se pudo actualizar la reserva.');
      }
      setEdicionAbierta(false);
      setReservaEnEdicion(null);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'No se pudo actualizar la reserva.');
    } finally {
      setEditGuardando(false);
    }
  }

  const accionesReserva = {
    onContinuar: (reserva: Reserva) => void continuarReserva(reserva),
    onCancelar: (reserva: Reserva) => void cancelarReserva(reserva),
    onEditar: (reserva: Reserva) => void abrirEdicion(reserva),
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
          <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="reservas-guest-title">
            <div className="y-flow-hero__content">
              <span className="y-flow-hero__eyebrow"><CalendarDays size={14} /> Reservas</span>
              <h1 id="reservas-guest-title" className="y-flow-hero__title">Consulta tus reservas.</h1>
              <p className="y-flow-hero__description">
                Inicia sesión para revisar las reservas asociadas a tu cuenta.
              </p>
            </div>
          </section>
          <section className="y-guest-content" aria-label="Cómo funciona una reserva">
            <div className="y-guest-section-heading">
              <span className="y-cliente-kicker">Tu próxima visita</span>
              <h2>Reserva en tres pasos</h2>
              <p>Conoce el proceso completo antes de iniciar sesión.</p>
            </div>
            <div className="y-guest-steps">
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><CalendarPlus size={23} /></span>
                <span className="y-guest-step__number">01</span>
                <h2>Elige fecha y hora</h2>
                <p>Indica cuándo quieres visitar el local y cuántas personas asistirán.</p>
              </article>
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><UsersRound size={23} /></span>
                <span className="y-guest-step__number">02</span>
                <h2>Selecciona disponibilidad</h2>
                <p>Consulta las mesas disponibles para tu grupo y confirma tu reserva.</p>
              </article>
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><CalendarCheck size={23} /></span>
                <span className="y-guest-step__number">03</span>
                <h2>Registra tu llegada</h2>
                <p>Cuando llegues, el personal confirma tu asistencia y podrás continuar desde tu cuenta.</p>
              </article>
            </div>
            <div className="y-guest-explore-links">
              <Link to="/cliente/menu">Explora la carta <span aria-hidden="true">→</span></Link>
              <Link to="/cliente/login">Inicia sesión para reservar <span aria-hidden="true">→</span></Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="y-shell">
      <main className="y-cliente-page">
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
                Reservas confirmadas que esperan el registro de llegada del equipo.
              </p>
            </div>
            <button
              type="button"
              className="y-btn red sm"
              onClick={() => { setPaginaHistorial(1); setHistorialAbierto(true); }}
            >
              <History size={16} aria-hidden="true" />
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
                  Elige la fecha, la hora y cuántas personas asistirán. Si hay una mesa disponible, tu reserva quedará confirmada. Al llegar, avisa al equipo para que registre tu llegada.
                </p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap', color: 'var(--muted)', fontSize: 12 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Clock3 size={15} aria-hidden="true" /> Fecha y hora</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><UsersRound size={15} aria-hidden="true" /> Número de personas</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><CalendarCheck size={15} aria-hidden="true" /> Llegada registrada por el local</span>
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
      {solicitudAbierta && puedeSolicitarReserva && createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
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
        </div>,
        document.body,
      )}
      {historialAbierto && createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-2 sm:p-4"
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
        </div>,
        document.body,
      )}
      {mapaReservaAbierto && createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMapaReservaAbierto(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="mapa-reserva-title"
            className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white p-3 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-5"
          >
            <div className="mb-3 flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 pb-3 sm:mb-4">
              <div>
                <h2 id="mapa-reserva-title" className="font-d text-xl font-bold text-[#7F1518]">
                  Elige otra mesa
                </h2>
                <p className="mt-1 text-sm text-gray-600">
                  La mesa asignada está ocupada. Selecciona una mesa disponible para tu grupo.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar mapa de mesas"
                onClick={() => setMapaReservaAbierto(false)}
                className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
              {mapaReservaCargando ? (
                <Loading text="Consultando mesas disponibles…" compact />
              ) : mesasReserva.length === 0 ? (
                <Empty title="No hay mesas para mostrar" sub="Contacta al personal para que te ayude con tu reserva." />
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap gap-3 text-xs text-gray-600" aria-label="Leyenda del mapa">
                    <span><b className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />Disponible</span>
                    <span><b className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />Ocupada o reservada</span>
                    <span><b className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-gray-400" />No habilitada</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4">
                    {mesasReserva.map((mesa) => (
                      <button
                        key={mesa.mesaId}
                        type="button"
                        disabled={!mesa.disponible || reservaAccionId != null}
                        onClick={() => seleccionarMesaAlternativa(mesa.mesaId)}
                        className={`min-w-0 rounded-xl border p-3 text-left transition sm:p-4 ${
                          mesa.disponible
                            ? 'border-emerald-300 bg-emerald-50 hover:border-emerald-500 hover:bg-emerald-100'
                            : 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-500'
                        }`}
                      >
                        <strong className="block text-sm text-gray-900 sm:text-base">Mesa {mesa.numero}</strong>
                        <span className="mt-1 block text-xs">{mesa.capacidad} personas{mesa.ambiente ? ` · ${mesa.ambiente}` : ''}</span>
                        <span className={`mt-2 block text-xs font-semibold ${mesa.disponible ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {mesa.disponible ? 'Disponible · Elegir' : mesa.razon ?? 'No disponible'}
                        </span>
                      </button>
                    ))}
                  </div>
                  {!mesasReserva.some((mesa) => mesa.disponible) && (
                    <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
                      No hay mesas válidas en este momento. Tu reserva se mantiene; solicita ayuda al personal.
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}
      {edicionAbierta && reservaEnEdicion && createPortal(
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEdicionAbierta(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="editar-reserva-title"
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="editar-reserva-title" className="font-d text-xl font-bold text-[#7F1518]">
                  Editar reserva
                </h2>
                <p className="mt-1 text-sm text-gray-600">
                  Cambia la fecha, hora, cantidad de personas o mesa de tu reserva.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar edición"
                onClick={() => setEdicionAbierta(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-fecha" className="mb-1 block text-sm font-medium text-gray-700">Fecha</label>
                <div className="relative">
                  <CalendarDays size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                  <input
                    id="edit-fecha"
                    type="date"
                    className="input w-full pl-10"
                    value={editFecha}
                    min={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                    onChange={(e) => { setEditFecha(e.target.value); setEditMesaSeleccionada(null); }}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="edit-hora" className="mb-1 block text-sm font-medium text-gray-700">Hora</label>
                <div className="relative">
                  <Clock3 size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                  <input
                    id="edit-hora"
                    type="time"
                    className="input w-full pl-10"
                    value={editHora}
                    onChange={(e) => { setEditHora(e.target.value); setEditMesaSeleccionada(null); }}
                  />
                </div>
              </div>
              <div>
                <label id="edit-personas-label" className="mb-1 block text-sm font-medium text-gray-700">Personas</label>
                <div className="flex items-center gap-2">
                  <UsersRound size={18} className="text-gray-400" aria-hidden="true" />
                  <select
                    aria-labelledby="edit-personas-label"
                    className="input flex-1"
                    value={editPersonas}
                    onChange={(e) => { setEditPersonas(Number(e.target.value)); setEditMesaSeleccionada(null); }}
                  >
                    {Array.from({ length: Math.max(editCapacidadMaxima ?? 8, 8) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n} {n === 1 ? 'persona' : 'personas'}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {editError && (
              <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{editError}</p>
            )}

            {editBuscando && (
              <div className="mt-4 flex items-center gap-2 text-sm text-gray-500">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                Buscando mesas disponibles…
              </div>
            )}

            {!editBuscando && editDisponible === true && editMesasDisponibles.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-sm font-medium text-gray-700">Mesas disponibles</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {editMesasDisponibles.map((mesa) => {
                    const seleccionada = editMesaSeleccionada === mesa.mesaId;
                    return (
                      <button
                        key={mesa.mesaId}
                        type="button"
                        disabled={!mesa.disponible}
                        aria-pressed={seleccionada}
                        onClick={() => setEditMesaSeleccionada(mesa.mesaId)}
                        className={`rounded-xl border p-3 text-left transition ${
                          !mesa.disponible
                            ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-500'
                            : seleccionada
                              ? 'border-[#7F1518] bg-red-50 ring-2 ring-[#7F1518]/20'
                              : 'border-emerald-300 bg-emerald-50 hover:border-emerald-500 hover:bg-emerald-100'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-1">
                          <strong className="text-sm text-gray-900">Mesa {mesa.numero}</strong>
                          {seleccionada && <Check size={15} className="text-[#7F1518]" />}
                        </span>
                        <span className="mt-1 block text-xs text-gray-600">{mesa.capacidad} pers.</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!editBuscando && editDisponible === false && (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">
                No hay mesas disponibles para ese horario. Prueba otra fecha u hora.
              </p>
            )}

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                className="y-btn line flex-1"
                onClick={() => setEdicionAbierta(false)}
                disabled={editGuardando}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="y-btn red flex-1"
                onClick={() => void guardarEdicion()}
                disabled={editGuardando || editBuscando || editDisponible !== true || editMesaSeleccionada == null}
              >
                {editGuardando ? (
                  <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Guardando…</>
                ) : (
                  <><Pencil size={16} aria-hidden="true" /> Guardar cambios</>
                )}
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}
      <QrScannerModal
        open={scannerReservaAbierto}
        onClose={() => setScannerReservaAbierto(false)}
        onScan={procesarQrReserva}
        beforeOpen={() => prepararEscaneoPedidoQr(token)}
      />
      </main>
    </div>
  );
}
