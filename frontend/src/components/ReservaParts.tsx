import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NumericInput } from './numeric-input';
import { motion } from 'framer-motion';
import { ArrowRight, Minus, Plus, CalendarCheck, CalendarDays, Check, ClipboardCheck, Clock3, Coins, Loader2, MapPin, MessageSquareText, Pencil, UsersRound, X } from 'lucide-react';
import { fmtDate, fmtPEN, errText } from '../lib/format';
import { API_URL } from '../lib/api-url';
import { Txt } from './Icon';
import type { Reserva } from '../types/db';

const SIT: Record<string, [string, string]> = { P: ['Pendiente de llegada', 'warn'], C: ['Confirmada · espera llegada', 'ok'], A: ['Atendida', 'ok'], X: ['Cancelada', 'bad'], N: ['Ausente', 'bad'] };

interface MesaReservaOption {
  mesaId: number;
  numero: string;
  capacidad: number;
  ambiente: string;
  disponible: boolean;
  razon?: string;
}

export function ReservaCard({
  r,
  nombre,
  onContinuar,
  onCancelar,
  onEditar,
  busy = false,
}: {
  r: Reserva;
  nombre?: string;
  onContinuar?: (reserva: Reserva) => void;
  onCancelar?: (reserva: Reserva) => void;
  onEditar?: (reserva: Reserva) => void;
  busy?: boolean;
}) {
  const finalizada = r.pedido_cerrado === true;
  const [txt, tone] = finalizada
    ? ['Finalizada', 'ok']
    : SIT[String(r.situacion)] ?? [String(r.situacion ?? '-'), 'warn'];
  const puedeContinuar =
    !finalizada &&
    String(r.situacion) === 'A' &&
    (r.pedido_id != null || (
      r.id_mesa != null
      && r.canal_atencion !== 'MOZO'
    )) &&
    onContinuar;
  const puedeCancelar = !r.pedido_id && ['P', 'C', 'A'].includes(String(r.situacion)) && onCancelar;
  const puedeEditar = !r.pedido_id && ['P', 'C'].includes(String(r.situacion)) && onEditar;
  return (
    <motion.div className="y-panel y-rcard" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <div className="y-avatar">{(nombre ?? r.cliente_nombre ?? 'R').charAt(0).toUpperCase()}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ fontSize: 14 }}>{nombre ?? r.cliente_nombre ?? `Reserva #${r.id_reserva}`}</b>
        <div style={{ color: 'var(--muted)', fontSize: 12, margin: '3px 0 6px' }}>{fmtDate(r.f_reserva)} · {r.n_personas} personas{r.adelanto ? ` · Adelanto ${fmtPEN(r.adelanto)}` : ''}</div>
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className={`y-chip ${tone}`}>{txt}</span>
          <span className="y-chip" style={{ background: 'rgba(255,255,255,.06)', color: 'var(--muted)' }}>{r.id_mesa ? `Mesa ${r.mesa_numero ?? r.id_mesa} asignada` : 'Sin mesa aún'}</span>
          {r.f_llegada && (
            <span className="y-chip" style={{ background: 'rgba(34,197,94,.12)', color: '#4ade80' }}>
              Llegada registrada{r.canal_atencion ? ` · ${r.canal_atencion === 'QR' ? 'QR' : 'mozo'}` : ''}
            </span>
          )}
          {r.canal_atencion === 'MOZO' && !r.pedido_id && (
            <span className="y-chip" role="status">Solicitud al mozo enviada</span>
          )}
        </span>
        {!finalizada && ['P', 'C'].includes(String(r.situacion)) && (
          <p style={{ color: 'var(--muted)', fontSize: 12, margin: '8px 0 0' }}>
            Al llegar, avisa al equipo para que registre tu llegada y puedas continuar.
          </p>
        )}
        {(puedeContinuar || puedeCancelar || puedeEditar) && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            {puedeContinuar && (
              <button
                type="button"
                className="y-btn red sm"
                disabled={busy}
                onClick={() => onContinuar(r)}
              >
                {r.pedido_id ? <ClipboardCheck size={15} /> : <ArrowRight size={15} />}
                {r.pedido_id
                  ? 'Ver seguimiento'
                  : 'Activar reserva'}
              </button>
            )}
            {puedeEditar && (
              <button
                type="button"
                className="y-btn line sm"
                disabled={busy}
                onClick={() => onEditar(r)}
              >
                <Pencil size={15} />
                Editar reserva
              </button>
            )}
            {puedeCancelar && (
              <button
                type="button"
                className="y-btn line sm"
                disabled={busy}
                onClick={() => onCancelar(r)}
              >
                <X size={15} />
                {busy ? 'Cancelando…' : 'Cancelar reserva'}
              </button>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function ReservaForm({ onDone, baseUrl, token }: { onDone: () => void; baseUrl?: string; token?: string | null }) {
  const endpoint = baseUrl ?? `${API_URL}/cliente/reservas`;
  const [fecha, setFecha] = useState(() => {
    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    return `${manana.getFullYear()}-${String(manana.getMonth() + 1).padStart(2, '0')}-${String(manana.getDate()).padStart(2, '0')}`;
  });
  const [hora, setHora] = useState('19:00');
  const [personas, setPersonas] = useState(2);
  const [capacidadMaxima, setCapacidadMaxima] = useState<number | null>(null);
  const [errorCapacidad, setErrorCapacidad] = useState<string | null>(null);
  const [disponibilidad, setDisponibilidad] = useState<boolean | null>(null);
  const [consultandoDisponibilidad, setConsultandoDisponibilidad] = useState(false);
  const [errorDisponibilidad, setErrorDisponibilidad] = useState<string | null>(null);
  const [mesasReserva, setMesasReserva] = useState<MesaReservaOption[]>([]);
  const [mesaSeleccionadaId, setMesaSeleccionadaId] = useState<number | null>(null);
  const [modalMesasAbierto, setModalMesasAbierto] = useState(false);
  const [adelanto, setAdelanto] = useState(0);
  const [obs, setObs] = useState('');
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!modalMesasAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalMesasAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [modalMesasAbierto]);

  const hoy = new Date();
  const fechaMinima = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const buscandoDisponibilidad =
    (capacidadMaxima === null && errorCapacidad === null) || consultandoDisponibilidad;

  useEffect(() => {
    const controller = new AbortController();
    setCapacidadMaxima(null);
    setErrorCapacidad(null);

    fetch(`${endpoint}/capacidad-maxima`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({})) as {
          capacidadMaxima?: number;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error ?? 'No se pudo consultar la capacidad de las mesas.');
        if (!Number.isInteger(body.capacidadMaxima) || (body.capacidadMaxima ?? -1) < 0) {
          throw new Error('El servicio devolvió una capacidad de mesa inválida.');
        }
        const capacidad = body.capacidadMaxima ?? 0;
        setCapacidadMaxima(capacidad);
        if (capacidad > 0) {
          setPersonas((actual) => Math.min(actual, capacidad));
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setErrorCapacidad(error instanceof Error ? error.message : 'No se pudo consultar la capacidad de las mesas.');
      });

    return () => controller.abort();
  }, [endpoint, token]);

  useEffect(() => {
    if (!fecha || !hora || capacidadMaxima === null || capacidadMaxima === 0) {
      setDisponibilidad(null);
      setConsultandoDisponibilidad(false);
      setErrorDisponibilidad(null);
      setMesasReserva([]);
      setMesaSeleccionadaId(null);
      setModalMesasAbierto(false);
      return;
    }

    const controller = new AbortController();
    const query = new URLSearchParams({
      fecha,
      hora,
      comensales: String(personas),
    });
    setDisponibilidad(null);
    setConsultandoDisponibilidad(true);
    setErrorDisponibilidad(null);

    fetch(`${endpoint}/disponibilidad?${query.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({})) as {
          disponible?: boolean;
          mesas?: MesaReservaOption[];
          error?: string;
        };
        if (!response.ok) throw new Error(body.error ?? 'No se pudo verificar la disponibilidad.');
        setDisponibilidad(body.disponible === true);
        setMesasReserva(body.mesas ?? []);
        setMesaSeleccionadaId((actual) =>
          actual != null && body.mesas?.some((mesa) => mesa.mesaId === actual && mesa.disponible)
            ? actual
            : null,
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const codigo = error instanceof Error ? error.message : '';
        setMesasReserva([]);
        setMesaSeleccionadaId(null);
        const mensajes: Record<string, string> = {
          FECHA_HORA_INVALIDAS: 'Ingresa una fecha y hora válidas.',
          RESERVA_FECHA_PASADA: 'La fecha y hora deben ser futuras.',
        };
        setErrorDisponibilidad(
          mensajes[codigo] ?? 'No se pudo consultar la disponibilidad. Puedes enviar la solicitud para que el equipo la revise.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setConsultandoDisponibilidad(false);
      });

    return () => controller.abort();
  }, [capacidadMaxima, endpoint, fecha, hora, personas, token]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fecha) { setMsg('Elige la fecha.'); return; }
    const fechaHoraSolicitada = Date.parse(`${fecha}T${hora}:00-05:00`);
    if (!Number.isFinite(fechaHoraSolicitada) || fechaHoraSolicitada <= Date.now()) {
      setMsg('La fecha y hora deben ser futuras.');
      return;
    }
    if (errorCapacidad || capacidadMaxima === null) {
      setMsg(errorCapacidad ?? 'Consultando la capacidad de las mesas. Inténtalo nuevamente.');
      return;
    }
    if (capacidadMaxima === 0) {
      setMsg('No hay mesas activas para solicitar una reserva.');
      return;
    }
    if (personas > capacidadMaxima) {
      setMsg(`El máximo permitido es ${capacidadMaxima} personas.`);
      return;
    }
    if (errorDisponibilidad || consultandoDisponibilidad || disponibilidad !== true) {
      setMsg(
        errorDisponibilidad
          ? 'No se pudo confirmar la disponibilidad. Inténtalo nuevamente.'
          : consultandoDisponibilidad
            ? 'Espera a que termine la consulta de disponibilidad.'
            : 'No hay mesas disponibles para ese horario.',
      );
      return;
    }
    if (mesaSeleccionadaId == null) {
      setModalMesasAbierto(true);
      setMsg('Elige una mesa disponible para continuar con la solicitud.');
      return;
    }
    if (!mesasReserva.some((mesa) => mesa.mesaId === mesaSeleccionadaId && mesa.disponible)) {
      setMesaSeleccionadaId(null);
      setMsg('La mesa elegida ya no está disponible. Selecciona otra mesa.');
      return;
    }
    if (baseUrl && !token) { setMsg('Tu sesión venció. Inicia sesión nuevamente para solicitar una reserva.'); return; }
    setBusy(true); setMsg('');
    try {
      const body = JSON.stringify({
        fecha,
        hora,
        comensales: personas,
        mesaId: mesaSeleccionadaId,
        adelanto,
        observacion: obs || undefined,
      });
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body,
      });
      const data = await res.json().catch(() => ({})) as { error?: string; details?: string };
      if (!res.ok) {
        const messages: Record<string, string> = {
          CREDENCIALES_INVALIDAS: 'Tu sesión venció. Inicia sesión nuevamente.',
          TOKEN_INVALIDO: 'Tu sesión venció. Inicia sesión nuevamente.',
          CLIENTE_NOT_FOUND: 'No encontramos tu cuenta de cliente. Vuelve a iniciar sesión.',
          DATOS_RESERVA_INVALIDOS: 'Revisa la cantidad de personas, el adelanto y la observación.',
          FECHA_HORA_INVALIDAS: 'Ingresa una fecha y hora válidas.',
          RESERVA_FECHA_PASADA: 'La fecha y hora deben ser futuras.',
          CAPACIDAD_SUPERIOR_A_MESA_MAXIMA: 'La cantidad de personas supera la capacidad de la mesa más grande.',
          SIN_MESAS_DISPONIBLES: 'No hay mesas disponibles para ese horario. Elige otra fecha u hora.',
          MESA_NO_DISPONIBLE: 'La mesa elegida dejó de estar disponible. Elige otra mesa o horario.',
          MESA_NO_SELECCIONADA: 'Elige una mesa para continuar con la solicitud.',
          DB_CREATE_FAIL: data.details ?? 'No se pudo guardar la solicitud de reserva.',
        };
        throw new Error(messages[data.error ?? ''] ?? data.error ?? 'No se pudo registrar la reserva.');
      }
      setOk(true);
      setTimeout(onDone, 1500);
    } catch (e) { setMsg(`:err: ${errText(e, 'Error')}`); } finally { setBusy(false); }
  };

  if (ok) return (
    <motion.div className="y-panel" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} style={{ padding: 28, textAlign: 'center' }}>
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 12 }} style={{ color: '#4ade80', display: 'grid', placeItems: 'center' }}><CalendarCheck size={48} /></motion.div>
      <b style={{ display: 'block', margin: '10px 0 4px' }}>Reserva registrada</b>
      <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>
        Tu reserva quedó confirmada para la Mesa {mesasReserva.find((mesa) => mesa.mesaId === mesaSeleccionadaId)?.numero ?? mesaSeleccionadaId}. Al llegar, el equipo registrará tu llegada.
      </p>
    </motion.div>
  );
  return (
    <form className="y-panel y-reserva-form" onSubmit={(event) => void save(event)}>
      <header className="y-reserva-form__header">
        <span className="y-reserva-form__icon"><CalendarCheck size={22} /></span>
        <div>
          <h2>Planifica tu visita</h2>
          <p>Completa los detalles y enviaremos tu solicitud al equipo.</p>
        </div>
      </header>

      <div className="y-reserva-form__fields">
        <div className="y-reserva-field">
          <label htmlFor="reserva-fecha">Fecha de visita</label>
          <div className="y-reserva-field__control">
            <CalendarDays size={18} aria-hidden="true" />
            <input id="reserva-fecha" type="date" className="input" value={fecha} min={fechaMinima} required onChange={(e) => { setDisponibilidad(null); setErrorDisponibilidad(null); setMesaSeleccionadaId(null); setMesasReserva([]); setModalMesasAbierto(false); setFecha(e.target.value); }} />
          </div>
        </div>
        <div className="y-reserva-field">
          <label htmlFor="reserva-hora">Hora aproximada</label>
          <div className="y-reserva-field__control">
            <Clock3 size={18} aria-hidden="true" />
            <input id="reserva-hora" type="time" className="input" value={hora} required onChange={(e) => { setDisponibilidad(null); setErrorDisponibilidad(null); setMesaSeleccionadaId(null); setMesasReserva([]); setModalMesasAbierto(false); setHora(e.target.value); }} />
          </div>
        </div>
        <div className="y-reserva-field">
          <label id="reserva-personas-label">Personas</label>
          <div className="y-reserva-quantity" role="group" aria-labelledby="reserva-personas-label">
            <UsersRound size={18} aria-hidden="true" />
            <button type="button" onClick={() => { setDisponibilidad(null); setErrorDisponibilidad(null); setMesaSeleccionadaId(null); setMesasReserva([]); setModalMesasAbierto(false); setPersonas((value) => Math.max(1, value - 1)); }} aria-label="Restar una persona" disabled={personas <= 1}>
              <Minus size={15} />
            </button>
            <output aria-live="polite">{personas}</output>
            <button type="button" onClick={() => { setDisponibilidad(null); setErrorDisponibilidad(null); setMesaSeleccionadaId(null); setMesasReserva([]); setModalMesasAbierto(false); setPersonas((value) => Math.min(capacidadMaxima ?? value, value + 1)); }} aria-label="Agregar una persona" disabled={capacidadMaxima === null || capacidadMaxima === 0 || personas >= capacidadMaxima}>
              <Plus size={15} />
            </button>
            <span>{personas === 1 ? 'persona' : 'personas'}</span>
          </div>
          {errorCapacidad && (
            <p className="y-reserva-form__note" role="alert">{errorCapacidad}</p>
          )}
          {capacidadMaxima === 0 && !errorCapacidad && (
            <p className="y-reserva-form__note" role="status">No hay mesas activas para reservar.</p>
          )}
          {errorDisponibilidad && (
            <p className="y-reserva-form__note" role="alert">{errorDisponibilidad}</p>
          )}
          {fecha && hora && (
            <div className="mt-3">
              <button
                type="button"
                className="y-btn red sm"
                onClick={() => setModalMesasAbierto(true)}
                disabled={
                  busy
                  || capacidadMaxima === 0
                  || buscandoDisponibilidad
                  || disponibilidad !== true
                  || mesasReserva.length === 0
                }
              >
                {buscandoDisponibilidad ? (
                  <>
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                    Buscando mesas…
                  </>
                ) : (
                  <>
                    <MapPin size={16} aria-hidden="true" />
                    {disponibilidad === false
                      ? 'Sin mesas disponibles'
                      : mesaSeleccionadaId == null
                        ? 'Elegir mesa'
                        : `Mesa ${mesasReserva.find((mesa) => mesa.mesaId === mesaSeleccionadaId)?.numero ?? mesaSeleccionadaId} elegida · Cambiar`}
                  </>
                )}
              </button>
            </div>
          )}
        </div>
        <div className="y-reserva-field">
          <label htmlFor="reserva-adelanto">Adelanto <span>(opcional)</span></label>
          <div className="y-reserva-field__control">
            <Coins size={18} aria-hidden="true" />
            <NumericInput id="reserva-adelanto" min={0} step="0.01" className="input" value={adelanto} onChange={(e) => setAdelanto(Math.max(0, Number(e.target.value)))} />
            <span className="y-reserva-currency">S/</span>
          </div>
        </div>
        <div className="y-reserva-field y-reserva-field--full">
          <label htmlFor="reserva-observacion">¿Algo que debamos saber? <span>(opcional)</span></label>
          <div className="y-reserva-field__control y-reserva-field__control--textarea">
            <MessageSquareText size={18} aria-hidden="true" />
            <textarea id="reserva-observacion" className="textarea" rows={3} maxLength={200} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Cumpleaños, preferencia de mesa u otra indicación..." />
          </div>
          <span className="y-reserva-character-count">{obs.length}/200</span>
        </div>
      </div>

      <p className="y-reserva-form__note">La solicitud quedará pendiente hasta que el equipo confirme disponibilidad.</p>
      <button
        className="y-btn red y-reserva-submit"
        type="submit"
        disabled={
          busy
          || capacidadMaxima === null
          || capacidadMaxima === 0
          || consultandoDisponibilidad
          || disponibilidad !== true
          || mesaSeleccionadaId === null
          || errorDisponibilidad !== null
        }
      >
        {busy ? 'Enviando solicitud…' : 'Solicitar reserva'}
        {!busy && <CalendarCheck size={18} />}
      </button>
      {msg && <p className="y-reserva-form__message" role="alert"><Txt>{msg}</Txt></p>}
      {modalMesasAbierto && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModalMesasAbierto(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="elegir-mesa-reserva-title"
            className="flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white p-3 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-5"
          >
            <div className="mb-3 flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 pb-3 sm:mb-4">
              <div>
                <h3 id="elegir-mesa-reserva-title" className="text-xl font-bold text-[#7F1518]">Elige tu mesa</h3>
                <p className="mt-1 text-sm text-gray-600">
                  Mesas para {personas} {personas === 1 ? 'persona' : 'personas'} el {fecha} a las {hora}.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar selección de mesa"
                onClick={() => setModalMesasAbierto(false)}
                className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
              {mesasReserva.length === 0 ? (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  No hay mesas disponibles para este horario y cantidad de personas. Prueba otro horario.
                </p>
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap gap-3 text-xs text-gray-600" aria-label="Disponibilidad de mesas">
                    <span><b className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />Disponible</span>
                    <span><b className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-gray-400" />No disponible</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                    {mesasReserva.map((mesa) => {
                      const seleccionada = mesaSeleccionadaId === mesa.mesaId;
                      return (
                        <button
                          key={mesa.mesaId}
                          type="button"
                          disabled={!mesa.disponible}
                          aria-pressed={seleccionada}
                          onClick={() => {
                            setMesaSeleccionadaId(mesa.mesaId);
                            setMsg('');
                            setModalMesasAbierto(false);
                          }}
                          className={`min-w-0 rounded-xl border p-3 text-left transition sm:p-4 ${
                            !mesa.disponible
                              ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-500'
                              : seleccionada
                                ? 'border-[#7F1518] bg-red-50 ring-2 ring-[#7F1518]/20'
                                : 'border-emerald-300 bg-emerald-50 hover:border-emerald-500 hover:bg-emerald-100'
                          }`}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <strong className="text-sm text-gray-900 sm:text-base">Mesa {mesa.numero}</strong>
                            {seleccionada && <Check size={17} className="text-[#7F1518]" />}
                          </span>
                          <span className="mt-1 block text-xs">{mesa.capacidad} personas{mesa.ambiente ? ` · ${mesa.ambiente}` : ''}</span>
                          <span className={`mt-2 block text-xs font-semibold ${mesa.disponible ? 'text-emerald-700' : 'text-gray-500'}`}>
                            {mesa.disponible ? (seleccionada ? 'Seleccionada' : 'Elegir') : mesa.razon ?? 'No disponible'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}
    </form>
  );
}