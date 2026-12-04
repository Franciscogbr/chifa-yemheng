import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Empty, Loading } from '../../../components/ui';
import type { Reserva, EstadoReserva } from './reservas-types';
import { ESTADO_RESERVA } from './reservas-types';
import {
  listarReservas,
  atenderReserva,
  anularReserva,
  obtenerConfiguracionReservas,
  actualizarConfiguracionReservas,
} from './reservas-service';
import { PageHeader } from '../../../components/ui';
import type { FiltrosReservas } from './reservas-service';
import { listarMesas } from '../mesas/mesas-service';
import { useReservasRefresco } from '../../../shared/hooks/useReservasRefresco';

const LIMITE = 20;
const LIMITE_COLAS = 100;

function fechaHoyLima(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valores = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
  return `${valores['year']}-${valores['month']}-${valores['day']}`;
}

export function AdminReservasPage() {
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<'lista' | 'calendario'>('lista');
  const [filtros, setFiltros] = useState<FiltrosReservas>({ page: 1, limit: LIMITE, fecha: '', mesaId: '', estado: '' });
  const [datos, setDatos] = useState<Reserva[]>([]);
  const [mesas, setMesas] = useState<{ id: number; numero: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [reservasHoy, setReservasHoy] = useState<Reserva[]>([]);
  const [cargandoColas, setCargandoColas] = useState(true);
  const [errorColas, setErrorColas] = useState<string | null>(null);
  const [mensajeModal, setMensajeModal] = useState<{ titulo: string; mensaje: string; tipo: 'error' | 'success' } | null>(null);
  const errorCargaMostrado = useRef(false);
  const colasCargadas = useRef(false);
  const [observacionSeleccionada, setObservacionSeleccionada] = useState<{ reservaId: number; texto: string } | null>(null);
  const [modalAnular, setModalAnular] = useState<{ id: number } | null>(null);
  const [modalAtender, setModalAtender] = useState<{ id: number } | null>(null);
  const [guardandoAtencion, setGuardandoAtencion] = useState(false);
  const [errorAtencion, setErrorAtencion] = useState<string | null>(null);
  const [modalConfiguracion, setModalConfiguracion] = useState(false);
  const [toleranciaLlegadaMinutos, setToleranciaLlegadaMinutos] = useState<number | ''>(15);
  const [cargandoConfiguracion, setCargandoConfiguracion] = useState(false);
  const [guardandoConfiguracion, setGuardandoConfiguracion] = useState(false);
  const [errorConfiguracion, setErrorConfiguracion] = useState<string | null>(null);
  const [fCalendario, setFCalendario] = useState<Date>(new Date());

  const cargar = async (inicial = true) => {
    if (inicial) setCargando(true);
    try {
      const res = await listarReservas(filtros);
      setDatos(res.data);
      setTotal(res.total);
      errorCargaMostrado.current = false;
    } catch (error: unknown) {
      if (!errorCargaMostrado.current) {
        const codigo = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
        const status = error instanceof Error && 'status' in error && typeof error.status === 'number'
          ? error.status
          : null;
        setMensajeModal({
          titulo: 'No se pudieron cargar las reservas',
          mensaje: `Código: ${codigo}${status === null ? '' : ` · HTTP ${status}`}. Verifica tu sesión y vuelve a intentarlo.`,
          tipo: 'error',
        });
        errorCargaMostrado.current = true;
      }
    } finally {
      if (inicial) setCargando(false);
    }
  };

  const cargarColas = async () => {
    if (!colasCargadas.current) setCargandoColas(true);
    try {
      const fecha = fechaHoyLima();
      const primeraPagina = await listarReservas({
        page: 1,
        limit: LIMITE_COLAS,
        fecha,
        mesaId: '',
        estado: '',
      });
      const todas = [...primeraPagina.data];
      const paginas = Math.ceil(primeraPagina.total / LIMITE_COLAS);
      for (let pagina = 2; pagina <= paginas; pagina += 1) {
        const resultado = await listarReservas({
          page: pagina,
          limit: LIMITE_COLAS,
          fecha,
          mesaId: '',
          estado: '',
        });
        todas.push(...resultado.data);
      }
      setReservasHoy(todas);
      setErrorColas(null);
    } catch (error: unknown) {
      const codigo = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
      setErrorColas(`No se pudieron cargar las colas de hoy (${codigo}). Se volverá a intentar automáticamente.`);
    } finally {
      setCargandoColas(false);
      colasCargadas.current = true;
    }
  };

  const { refrescando } = useReservasRefresco(async () => {
    await Promise.all([cargar(false), cargarColas()]);
  }, 10000);

  useEffect(() => { void cargar(); }, [filtros.fecha, filtros.mesaId, filtros.estado, filtros.page, tab]);
  useEffect(() => { void cargarColas(); }, []);
  useEffect(() => {
    void listarMesas({ page: 1, limit: 100, ambiente: '', estado: 'A', buscar: '' })
      .then((res) => setMesas(res.data.map(({ id, numero }) => ({ id, numero }))))
      .catch(() => setMensajeModal({
        titulo: 'No se pudieron cargar las mesas',
        mensaje: 'Vuelve a intentarlo antes de asignar una mesa.',
        tipo: 'error',
      }));
  }, []);

  const totalPaginas = Math.max(1, Math.ceil(total / LIMITE));
  const totalDiasMes = new Date(fCalendario.getFullYear(), fCalendario.getMonth() + 1, 0).getDate();

  const setCalendarioAnterior = () => {
    setFCalendario(new Date(fCalendario.getFullYear(), fCalendario.getMonth() - 1, 1));
  };
  const setCalendarioSiguiente = () => {
    setFCalendario(new Date(fCalendario.getFullYear(), fCalendario.getMonth() + 1, 1));
  };

  const abrirConfiguracion = async () => {
    setModalConfiguracion(true);
    setCargandoConfiguracion(true);
    setErrorConfiguracion(null);
    try {
      const configuracion = await obtenerConfiguracionReservas();
      setToleranciaLlegadaMinutos(configuracion.toleranciaLlegadaMinutos);
    } catch {
      setErrorConfiguracion('No se pudo cargar la tolerancia. Cierra el modal e inténtalo nuevamente.');
    } finally {
      setCargandoConfiguracion(false);
    }
  };

  const guardarConfiguracion = async () => {
    if (
      typeof toleranciaLlegadaMinutos !== 'number' ||
      !Number.isInteger(toleranciaLlegadaMinutos) ||
      toleranciaLlegadaMinutos < 0 ||
      toleranciaLlegadaMinutos > 60
    ) {
      setErrorConfiguracion('Ingresa una tolerancia entera entre 0 y 60 minutos.');
      return;
    }
    setGuardandoConfiguracion(true);
    setErrorConfiguracion(null);
    try {
      const configuracion = await actualizarConfiguracionReservas({ toleranciaLlegadaMinutos });
      setToleranciaLlegadaMinutos(configuracion.toleranciaLlegadaMinutos);
      setModalConfiguracion(false);
      setMensajeModal({
        titulo: 'Configuración guardada',
        mensaje: `Las nuevas reservas tendrán ${configuracion.toleranciaLlegadaMinutos} minutos de tolerancia. Las reservas existentes conservan su tolerancia.`,
        tipo: 'success',
      });
    } catch (error) {
      const codigo = error instanceof Error ? error.message : '';
      setErrorConfiguracion(
        codigo === 'FORBIDDEN'
          ? 'Tu usuario no tiene permiso para cambiar la configuración de reservas. Un administrador debe asignarle RES_REPROGRAMAR; luego vuelve a iniciar sesión.'
          : 'No se pudo guardar la tolerancia. Verifica que la migración esté aplicada y vuelve a intentarlo.',
      );
    } finally {
      setGuardandoConfiguracion(false);
    }
  };

  const kpis = [
    { titulo: 'Hoy', numero: '0', tipo: 'default', subtitle: 'Reservas del día' },
    { titulo: 'Pendientes', numero: total > 0 ? String(datos.filter((r) => r.estado === 'P').length) : '0', tipo: 'warn', subtitle: 'Reservas antiguas por atender' },
    { titulo: 'Confirmadas', numero: total > 0 ? String(datos.filter((r) => r.estado === 'C').length) : '0', tipo: 'ok', subtitle: 'Esperan registro de llegada' },
    { titulo: 'Ausentes', numero: total > 0 ? String(datos.filter((r) => r.estado === 'N').length) : '0', tipo: 'bad', subtitle: 'No llegaron a tiempo' },
    { titulo: 'Anuladas', numero: total > 0 ? String(datos.filter((r) => r.estado === 'X').length) : '0', tipo: 'bad', subtitle: 'Canceladas' },
  ];

  const colorEstado = (e: EstadoReserva) =>
    e === 'C' ? 'bg-green-100 text-green-700'
      : e === 'A' ? 'bg-blue-100 text-blue-700'
        : e === 'N' || e === 'X' ? 'bg-red-100 text-red-700'
          : 'bg-gray-100 text-gray-700';

  const pendientesDeLlegada = reservasHoy.filter(
    (reserva) => (reserva.estado === 'P' || reserva.estado === 'C') && !reserva.llegada,
  );
  const enMesa = reservasHoy.filter(
    (reserva) =>
      reserva.estado === 'A' &&
      reserva.llegada !== null &&
      (!reserva.tienePedido || reserva.pedidoAbierto),
  );
  const idsEnSeguimiento = new Set([
    ...pendientesDeLlegada.map((reserva) => reserva.id),
    ...enMesa.map((reserva) => reserva.id),
  ]);
  const reservasHistorial = datos.filter((reserva) => !idsEnSeguimiento.has(reserva.id));

  const handleAnular = async (id: number) => {
    setModalAnular({ id });
  };

  const handleAnularEjecutar = async (id: number) => {
    try { await anularReserva(id); await Promise.all([cargar(), cargarColas()]); }
    catch (error) {
      const codigo = error instanceof Error ? error.message : '';
      const mensajes: Record<string, string> = {
        RESERVA_CON_PEDIDO: 'No se puede anular la reserva porque ya tiene un pedido asociado.',
        RESERVA_ESTADO_INVALIDO: 'La reserva ya no se puede anular por su estado actual.',
        MESA_NOT_FOUND: 'No se encontró la mesa asociada; la reserva no se anuló.',
      };
      setMensajeModal({
        titulo: 'No se pudo anular la reserva',
        mensaje: mensajes[codigo] ?? 'Verifica el estado de la reserva e inténtalo nuevamente.',
        tipo: 'error',
      });
    }
    setModalAnular(null);
  };

  const handleAtender = async (id: number) => {
    setErrorAtencion(null);
    setModalAtender({ id });
  };

  const handleAtenderEjecutar = async (id: number) => {
    setGuardandoAtencion(true);
    setErrorAtencion(null);
    try {
      await atenderReserva(id);
      setModalAtender(null);
      await Promise.all([cargar(), cargarColas()]);
    } catch (error) {
      const detalle = error instanceof Error ? error.message : '';
      const mensajes: Record<string, string> = {
        RESERVA_ESTADO_INVALIDO: 'La reserva ya no está pendiente de llegada.',
        RESERVA_SIN_MESA: 'Asigna una mesa antes de registrar la llegada.',
        RESERVA_NOT_FOUND: 'No encontramos la reserva.',
        MESA_NOT_FOUND: 'No se encontró la mesa asociada a esta reserva.',
        RESERVA_LLEGADA_ANTICIPADA: 'Todavía no se puede registrar la llegada. La ventana abre 15 minutos antes de la hora reservada.',
        RESERVA_LLEGADA_TARDIA: 'Venció la tolerancia de llegada. La reserva se marcará como ausente automáticamente.',
      };
      const codigo = Object.keys(mensajes).find((candidato) => detalle.includes(candidato));
      if (detalle.includes('RESERVA_FECHA_INVALIDA')) {
        const fecha = datos.find((reserva) => reserva.id === id)?.fecha;
        const fechaLegible = fecha?.match(/^\d{4}-\d{2}-\d{2}$/)
          ? fecha.split('-').reverse().join('/')
          : 'la fecha indicada en la reserva';
        setErrorAtencion(
          `Esta reserva está programada para el ${fechaLegible}. Registra la llegada ese día o reprograma la reserva si la fecha es incorrecta.`,
        );
      } else if (codigo) {
        setErrorAtencion(mensajes[codigo]);
      } else {
        setErrorAtencion('No se pudo registrar la llegada. Verifica tu conexión e inténtalo nuevamente.');
      }
    } finally {
      setGuardandoAtencion(false);
    }
  };

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHeader
        title="Reservas"
        sub="Gestión operativa de mesas y clientes"
        right={
          <button
            onClick={() => void abrirConfiguracion()}
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#7F1518] shadow-sm hover:bg-[#F5F5F5]"
          >
            Configurar tolerancia
          </button>
        }
      />

      <section aria-label="Seguimiento de reservas de hoy" className="mt-5 mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {errorColas && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 lg:col-span-2">
            {errorColas}
          </div>
        )}
        {[
          {
            titulo: 'Pendientes de llegada',
            reservas: pendientesDeLlegada,
            vacio: 'No hay reservas pendientes de llegada para hoy.',
            esperando: false,
          },
          {
            titulo: 'En mesa',
            reservas: enMesa,
            vacio: 'No hay clientes en mesa en este momento.',
            esperando: true,
          },
        ].map((columna) => (
          <div key={columna.titulo} className="rounded-xl bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-[#F5F5F5] pb-3">
              <h2 className="font-d text-xl font-medium text-[#7F1518]">{columna.titulo}</h2>
              <span className="rounded-full bg-[#F5F5F5] px-2.5 py-1 text-sm font-bold text-[#7F1518]">
                {columna.reservas.length}
              </span>
            </div>
            {cargandoColas ? (
              <Loading text="Cargando reservas de hoy…" />
            ) : columna.reservas.length === 0 ? (
              <p className="py-5 text-center text-sm text-[#333333]/60">{columna.vacio}</p>
            ) : (
              <div className="space-y-3">
                {columna.reservas.map((reserva) => (
                  <article key={reserva.id} className="rounded-lg border border-[#E8E1DB] p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-[#333333]">{reserva.cliente || `Reserva #${reserva.id}`}</h3>
                        <p className="mt-1 text-sm text-[#333333]/70">
                          Reserva #{reserva.id} · Mesa {reserva.mesa ?? '—'} · {reserva.hora}
                        </p>
                        <p className="text-sm text-[#333333]/70">
                          {reserva.comensales} {reserva.comensales === 1 ? 'comensal' : 'comensales'}
                          {reserva.llegada
                            ? ` · Llegó ${new Date(reserva.llegada).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`
                            : ''}
                        </p>
                      </div>
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${columna.esperando && reserva.pedidoAbierto ? 'bg-blue-100 text-blue-700' : columna.esperando ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-700'}`}>
                        {columna.esperando
                          ? reserva.pedidoAbierto
                            ? 'Pedido en curso'
                            : reserva.canalAtencion === 'QR'
                              ? 'QR escaneado · esperando pedido'
                              : reserva.canalAtencion === 'MOZO'
                                ? 'Esperando mozo'
                                : 'Esperando pedido'
                          : 'Por recibir'}
                      </span>
                    </div>
                    {!columna.esperando && (
                      <button
                        disabled={reserva.mesaId == null}
                        onClick={() => handleAtender(reserva.id)}
                        className="mt-3 rounded bg-green-100 px-3 py-1.5 text-sm font-semibold text-green-700 hover:bg-green-200 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Registrar llegada
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5 md:gap-2">
        {kpis.map((k) => (
          <motion.div
            key={k.titulo}
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 280, damping: 14 }}
            className="rounded-xl bg-white p-5 shadow-sm hover:bg-[#F5F5F5] transition-colors"
            style={{ minHeight: '80px' }}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-[#333333]/60 uppercase tracking-wider">{k.titulo}</span>
              <span className="text-[20px] font-bold text-[#7F1518]">{k.numero}</span>
            </div>
            <p className="mt-1 text-xs text-[#333333]/50">{k.subtitle}</p>
          </motion.div>
        ))}
      </div>

      <div className="flex items-center gap-2 mt-3">
        <button
          onClick={() => setTab('lista')}
          className={tab === 'lista' ? 'rounded-lg bg-[#A61E22] px-3 py-1.5 text-xs font-semibold text-white shadow-sm' : 'rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#333333]/60 shadow-sm hover:bg-[#F5F5F5]'}
        >
          Lista
        </button>
        <button
          onClick={() => setTab('calendario')}
          className={tab === 'calendario' ? 'rounded-lg bg-[#A61E22] px-3 py-1.5 text-xs font-semibold text-white shadow-sm' : 'rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#333333]/60 shadow-sm hover:bg-[#F5F5F5]'}
        >
          Calendario
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select
          value={filtros.estado}
          onChange={(e) => setFiltros({ ...filtros, estado: e.target.value as '' | EstadoReserva, page: 1 })}
          className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm outline-none"
          aria-label="Estado"
        >
          <option value="">Todos los estados</option>
          {(Object.keys(ESTADO_RESERVA) as EstadoReserva[]).map((k) => (
            <option key={k} value={k}>{ESTADO_RESERVA[k]}</option>
          ))}
        </select>
        <select
          value={filtros.mesaId}
          onChange={(e) => setFiltros({ ...filtros, mesaId: e.target.value === '' ? '' : Number(e.target.value), page: 1 })}
          className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm outline-none"
          aria-label="Mesa"
        >
          <option value="">Todas las mesas</option>
          {mesas.map((mesa) => <option key={mesa.id} value={mesa.id}>Mesa {mesa.numero}</option>)}
        </select>
        <input
          type="date"
          value={filtros.fecha}
          onChange={(e) => setFiltros({ ...filtros, fecha: e.target.value, page: 1 })}
          className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm outline-none"
          aria-label="Fecha"
        />
      </div>

      <div className="mt-3 rounded-xl bg-white shadow-sm overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-[#F5F5F5]">
          <h2 className="font-d text-xl font-medium text-[#7F1518]" style={{ margin: 0 }}>
            {total > 0 ? 'Reservas' : 'No hay reservas registradas'}
          </h2>
        </div>

        {(cargando && !refrescando) ? (
          <Loading text="Cargando reservas…" />
        ) : total === 0 ? (
          <Empty
            title="Sin reservas registradas"
            sub="Reservas confirmadas, llegadas registradas y cancelaciones"
          />
        ) : tab === 'lista' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F5F5] text-left text-xs uppercase tracking-wider text-[#333333]/60">
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Cliente</th>
                  <th className="px-3 py-2">Origen</th>
                  <th className="px-3 py-2">Mesa</th>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Hora</th>
                  <th className="px-3 py-2">Comensales</th>
                  <th className="px-3 py-2">Observación</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5F5F5]">
                {reservasHistorial.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-8 text-center text-sm text-[#333333]/60">
                      Las reservas que requieren seguimiento están en las columnas superiores.
                    </td>
                  </tr>
                ) : reservasHistorial.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5F5F5]">
                    <td className="px-3 py-2">{r.id}</td>
                    <td className="px-3 py-2">{r.cliente}</td>
                    <td className="px-3 py-2">{r.origen === 'TELEFONO' ? 'Teléfono' : r.origen === 'WEB' ? 'Web' : 'Personal'}</td>
                    <td className="px-3 py-2">{r.mesa || '—'}</td>
                    <td className="px-3 py-2">{r.fecha}</td>
                    <td className="px-3 py-2">{r.hora}</td>
                    <td className="px-3 py-2">{r.comensales}</td>
                    <td className="px-3 py-2">
                      {r.observacion ? (
                        <button
                          type="button"
                          onClick={() => {
                            const texto = r.observacion;
                            if (texto) setObservacionSeleccionada({ reservaId: r.id, texto });
                          }}
                          className="rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-xs font-semibold text-[#7F1518] hover:bg-[#E8E1DB]"
                        >
                          Ver
                        </button>
                      ) : (
                        <span className="text-[#333333]/50">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${colorEstado(r.estado)}`}>
                        {ESTADO_RESERVA[r.estado]}
                      </span>
                    </td>
                    <td className="px-3 py-2 flex gap-1">
                      {(r.estado === 'P' || r.estado === 'C') && (
                        <div className="flex gap-1">
                          <span className="rounded bg-green-100 px-2 py-1 text-xs font-bold text-green-700">
                            Mesa {r.mesa ?? '—'} asignada
                          </span>
                          <button
                            disabled={r.mesaId == null}
                            onClick={() => handleAtender(r.id)}
                            className="rounded bg-green-100 px-2 py-1 text-xs text-green-700 hover:bg-green-200 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Registrar llegada
                          </button>
                        </div>
                      )}
                      {(r.estado === 'P' || r.estado === 'C') && !r.tienePedido && (
                        <button
                          onClick={() => handleAnular(r.id)}
                          className="rounded bg-red-100 px-2 py-1 text-xs text-red-700 hover:bg-red-200"
                        >
                          Anular
                        </button>
                      )}
                      {r.estado === 'A' && !r.tienePedido && (
                        <button
                          onClick={() => handleAnular(r.id)}
                          className="rounded bg-red-100 px-2 py-1 text-xs text-red-700 hover:bg-red-200"
                        >
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === 'calendario' ? (
          <div className="p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-d text-xl font-medium text-[#7F1518]">Calendario de Reservas</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => setCalendarioAnterior()}
                  className="rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-sm font-semibold hover:bg-[#D9D9D9]"
                >
                  ←
                </button>
                <span className="text-sm text-[#333333]/60">
                  {fCalendario.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })}
                </span>
                <button
                  onClick={() => setCalendarioSiguiente()}
                  className="rounded-lg bg-[#F5F5F5] px-3 py-1.5 text-sm font-semibold hover:bg-[#D9D9D9]"
                >
                  →
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: totalDiasMes }).map((_, i) => {
                const dia = i + 1;
                const reservasDia = reservasHistorial.filter((r) => {
                  const rFecha = new Date(r.fecha);
                  return rFecha.getDate() === dia && rFecha.getMonth() === fCalendario.getMonth();
                });
                return (
                  <div
                    key={dia}
                    className="rounded-xl bg-white p-3 shadow-sm hover:bg-[#F5F5F5] cursor-pointer transition-colors"
                    onClick={() => setFiltros({ ...filtros, fecha: `${fCalendario.getFullYear()}-${String(fCalendario.getMonth() + 1).padStart(2, '0')}-${String(fCalendario.getDate()).padStart(2, '0')}`, page: 1 })}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#7F1518]">{dia}</span>
                      <span className="text-xs text-[#333333]/60">{reservasDia.length} res.</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div>Ver datos</div>
        )}

        <div className="flex items-center justify-between p-4 bg-[#F5F5F5]/60">
          <span className="text-sm">Página {page} de {totalPaginas}</span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((x) => Math.max(1, x - 1))}
              className="rounded-lg bg-white px-3 py-1.5 shadow-sm transition-colors hover:bg-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              ← Anterior
            </button>
            <button
              disabled={page >= totalPaginas}
              onClick={() => setPage((x) => x + 1)}
              className="rounded-lg bg-white px-3 py-1.5 shadow-sm transition-colors hover:bg-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Siguiente →
            </button>
          </div>
        </div>
      </div>

      {observacionSeleccionada && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reserva-observacion-titulo"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 id="reserva-observacion-titulo" className="text-xl font-bold text-[#7F1518]">
              Observación · Reserva #{observacionSeleccionada.reservaId}
            </h2>
            <p className="mt-4 whitespace-pre-wrap break-words text-sm text-[#333333]/80">
              {observacionSeleccionada.texto}
            </p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setObservacionSeleccionada(null)}
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {modalAnular && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#7F1518]">Anular Reserva #{modalAnular.id}</h2>
            <p className="mt-2 text-sm opacity-70">¿Estás seguro de anular esta reserva?</p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setModalAnular(null)}
                className="rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold hover:bg-[#D9D9D9]"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleAnularEjecutar(modalAnular.id)}
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]"
              >
                Anular
              </button>
            </div>
          </div>
        </div>
      )}

      {modalAtender && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#7F1518]">Registrar llegada · Reserva #{modalAtender.id}</h2>
            <p className="mt-2 text-sm opacity-70">Esta acción habilita al cliente para iniciar su pedido. La reserva quedará vinculada a la llegada registrada por el local.</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalAtender(null);
                  setErrorAtencion(null);
                }}
                disabled={guardandoAtencion}
                className="rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold hover:bg-[#D9D9D9]"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleAtenderEjecutar(modalAtender.id)}
                disabled={guardandoAtencion}
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518] disabled:opacity-60"
              >
                {guardandoAtencion ? 'Guardando…' : 'Registrar llegada'}
              </button>
            </div>
            {errorAtencion && (
              <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {errorAtencion}
              </div>
            )}
          </div>
        </div>
      )}

      {modalConfiguracion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="configuracion-reservas-titulo"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 id="configuracion-reservas-titulo" className="text-xl font-bold text-[#7F1518]">
              Tolerancia de llegada
            </h2>
            <p className="mt-2 text-sm text-[#333333]/70">
              Se marcarán ausentes las reservas nuevas que no registren llegada al vencer este plazo.
              El cambio aplica solo a las reservas creadas posteriormente.
            </p>
            <label className="mt-5 flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#333333]/60">
                Minutos de tolerancia
              </span>
              <input
                type="number"
                min={0}
                max={60}
                step={1}
                required
                disabled={cargandoConfiguracion || guardandoConfiguracion}
                value={toleranciaLlegadaMinutos}
                onChange={(event) => {
                  const valor = event.target.value;
                  setToleranciaLlegadaMinutos(valor === '' ? '' : Number(valor));
                }}
                className="rounded-lg bg-[#F5F5F5] px-3 py-2 text-sm"
              />
              <span className="text-xs text-[#333333]/55">Rango permitido: 0 a 60 minutos. Valor inicial: 15.</span>
            </label>
            {errorConfiguracion && (
              <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {errorConfiguracion}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalConfiguracion(false);
                  setErrorConfiguracion(null);
                }}
                disabled={guardandoConfiguracion}
                className="rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold hover:bg-[#D9D9D9]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void guardarConfiguracion()}
                disabled={
                  cargandoConfiguracion ||
                  guardandoConfiguracion ||
                  typeof toleranciaLlegadaMinutos !== 'number' ||
                  !Number.isInteger(toleranciaLlegadaMinutos) ||
                  toleranciaLlegadaMinutos < 0 ||
                  toleranciaLlegadaMinutos > 60
                }
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518] disabled:opacity-60"
              >
                {guardandoConfiguracion ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {mensajeModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reservas-mensaje-titulo"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2
              id="reservas-mensaje-titulo"
              className={`text-xl font-bold ${mensajeModal.tipo === 'error' ? 'text-[#7F1518]' : 'text-green-700'}`}
            >
              {mensajeModal.titulo}
            </h2>
            <p className="mt-2 text-sm text-[#333333]/75">{mensajeModal.mensaje}</p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setMensajeModal(null)}
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}