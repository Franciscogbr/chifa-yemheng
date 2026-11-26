import { useCallback, useEffect, useState, useMemo } from 'react';
import { NumericInput } from '../../../components/numeric-input';
import { api } from '@/shared/services/api-client';
import { DeliveryStatusBadge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { toast } from '@/shared/ui/use-toast';

interface Delivery {
  id: number;
  pedidoId: number;
  distrito: string | null;
  direccion: string;
  referencia: string | null;
  telefono: string | null;
  repartidor: string | null;
  repartidorId: number | null;
  costo: number;
  estado: 'P' | 'R' | 'E' | 'C';
  estadoSolicitud: 'P' | 'A' | 'R';
  platosListos: boolean;
  fechaCreacion: string;
  fechaSalida: string | null;
  fechaEntrega: string | null;
  totalPedido?: number;
  montoPagado?: number;
  metodoPago?: string | null;
}

const LIMITE = 20;
const INTERVALO_ACTUALIZACION_MS = 10_000;
const RETRASO_HISTORIAL_KEY = 'chifa.delivery.retraso-historial-segundos';
const RETRASO_HISTORIAL_DEFAULT_SEGUNDOS = 10;
const RETRASO_HISTORIAL_MIN_SEGUNDOS = 1;
const RETRASO_HISTORIAL_MAX_SEGUNDOS = 600;
const TAMANO_PAGINA_HISTORIAL = 10;

function timestampFechaEntrega(fecha: string | null): number | null {
  if (!fecha) return null;
  const fechaConZona = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(fecha) ? fecha : `${fecha}Z`;
  const timestamp = Date.parse(fechaConZona);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function timestampInicioHistorial(delivery: Delivery, fechaDetectada?: number): number | null {
  return timestampFechaEntrega(delivery.fechaEntrega) ?? fechaDetectada ?? null;
}

function esHistorialEntrega(
  delivery: Delivery,
  ahora: number,
  retrasoHistorialMs: number,
  fechaDetectada?: number,
): boolean {
  const timestamp = timestampInicioHistorial(delivery, fechaDetectada);
  return delivery.estado === 'E'
    && timestamp !== null
    && ahora - timestamp >= retrasoHistorialMs;
}

export function StaffDeliveryPage() {
  const [page, setPage] = useState(1);
  const [estado, setEstado] = useState<'P' | 'R' | 'E' | 'C' | ''>('');
  const hoyISO = new Date().toISOString().slice(0, 10);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ pedidoId: 0, direccion: '', referencia: '', telefono: '', costo: 0 });
  const [guardando, setGuardando] = useState(false);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [fechasEntregaDetectadas, setFechasEntregaDetectadas] = useState<Record<number, number>>({});
  const [total, setTotal] = useState(0);
  const [pantallaCompletaAbierta, setPantallaCompletaAbierta] = useState(false);
  const [ahora, setAhora] = useState(Date.now);
  const [retrasoHistorialSegundos, setRetrasoHistorialSegundos] = useState(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS);
  const [retrasoHistorialDraft, setRetrasoHistorialDraft] = useState(String(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS));
  const [paginaHistorial, setPaginaHistorial] = useState(1);
  const [mostrarConfiguracion, setMostrarConfiguracion] = useState(false);
  const [errorConfiguracion, setErrorConfiguracion] = useState<string | null>(null);
  const retrasoHistorialMs = retrasoHistorialSegundos * 1000;

  /* Repartidores para asignar */
  const [repartidores, setRepartidores] = useState<{ id: number; nombre: string; email: string }[]>([]);
  const [cargandoRepartidores, setCargandoRepartidores] = useState(false);

  /* Modal asignar repartidor */
  const [modalAsignar, setModalAsignar] = useState(false);
  const [deliveryAsignarId, setDeliveryAsignarId] = useState<number | null>(null);
  const [formAsignar, setFormAsignar] = useState({ repartidorId: 0, costoEnvio: '' });
  const [guardandoAsignar, setGuardandoAsignar] = useState(false);

  /* Modal anular */
  const [modalAnular, setModalAnular] = useState(false);
  const [deliveryAnularId, setDeliveryAnularId] = useState<number | null>(null);
  const [formAnular, setFormAnular] = useState({ motivo: '' });
  const [guardandoAnular, setGuardandoAnular] = useState(false);
  const [noCancelableIds, setNoCancelableIds] = useState<Set<number>>(new Set());

  /* Modal registro de venta (staff) */
  const [modalVenta, setModalVenta] = useState(false);
  const [deliveryVentaId, setDeliveryVentaId] = useState<number | null>(null);
  const [formVenta, setFormVenta] = useState<{ monto: number; metodoPago: 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TARJETA' | 'TRANSFERENCIA'; referencia: string }>({ monto: 0, metodoPago: 'EFECTIVO', referencia: '' });
  const [guardandoVenta, setGuardandoVenta] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await api.getDeliveries({ page, limit: LIMITE, estado: estado || undefined });
      if (res?.data) {
        const entregasCargadas: Delivery[] = res.data;
        const fechaCarga = Date.now();
        setDeliveries(entregasCargadas);
        setTotal(res.total);
        setAhora(fechaCarga);
        setFechasEntregaDetectadas((fechasPrevias) => {
          const siguientes = { ...fechasPrevias };
          for (const delivery of entregasCargadas) {
            if (delivery.estado !== 'E' || timestampFechaEntrega(delivery.fechaEntrega) !== null) {
              delete siguientes[delivery.id];
            } else if (siguientes[delivery.id] === undefined) {
              siguientes[delivery.id] = fechaCarga;
            }
          }
          return siguientes;
        });
      }
    } catch {
      toast({ title: 'Error', description: 'No fue posible cargar las entregas.', variant: 'destructive' });
    }
  }, [page, estado]);

  const cargarRepartidores = useCallback(async () => {
    setCargandoRepartidores(true);
    try {
      const data = await api.getRepartidores();
      setRepartidores(Array.isArray(data) ? data : []);
    } catch {
      setRepartidores([]);
      toast({ title: 'Aviso', description: 'No se pudo cargar la lista de repartidores. Verifica permisos (SEG_USUARIO).', variant: 'destructive' });
    } finally {
      setCargandoRepartidores(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    void cargarRepartidores();
  }, [cargarRepartidores]);

  useEffect(() => {
    const timer = window.setInterval(() => void cargar(), INTERVALO_ACTUALIZACION_MS);
    return () => window.clearInterval(timer);
  }, [cargar]);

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

  useEffect(() => {
    setNoCancelableIds(new Set());
    setPaginaHistorial(1);
  }, [page, estado]);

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
    setPaginaHistorial(1);
    setErrorConfiguracion(null);
    setMostrarConfiguracion(false);
  }, [retrasoHistorialDraft]);

  const kpis = useMemo(() => {
    const all = deliveries;
    const pendientes = all.filter(d => d.estado === 'P').length;
    const enRuta = all.filter(d => d.estado === 'R').length;
    const hoy = new Date();
    const hoyStr = `${hoy.getFullYear()}-${(hoy.getMonth() + 1).toString().padStart(2, '0')}-${hoy.getDate().toString().padStart(2, '0')}`;
    const entregadosHoy = all.filter(d => d.estado === 'E' && d.fechaCreacion?.startsWith(hoyStr)).length;
    const enRutaConTiempos = all.filter(d => d.estado === 'E' && d.fechaSalida && d.fechaEntrega);
    const tiempoPromedio = enRutaConTiempos.length > 0
      ? enRutaConTiempos.reduce((sum, d) => sum + (new Date(d.fechaEntrega!).getTime() - new Date(d.fechaSalida!).getTime()), 0) / 60000 / enRutaConTiempos.length
      : 0;
    return { pendientes, enRuta, entregados: entregadosHoy, tiempoPromedio: Math.round(tiempoPromedio) };
  }, [deliveries]);

  const proximoTraslado = useMemo(() => {
    const fechas = deliveries
      .filter((delivery) => delivery.estado === 'E')
      .map((delivery) => timestampInicioHistorial(delivery, fechasEntregaDetectadas[delivery.id]))
      .filter((timestamp): timestamp is number => timestamp !== null)
      .map((timestamp) => timestamp + retrasoHistorialMs)
      .filter((timestamp) => timestamp > ahora);
    return fechas.length > 0 ? Math.min(...fechas) : null;
  }, [deliveries, ahora, retrasoHistorialMs, fechasEntregaDetectadas]);

  useEffect(() => {
    if (proximoTraslado === null) return;
    const timer = window.setTimeout(
      () => setAhora(Date.now()),
      Math.max(0, proximoTraslado - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [proximoTraslado, ahora]);

  const entregasHistorial = useMemo(() => deliveries
    .filter((delivery) => esHistorialEntrega(
      delivery,
      ahora,
      retrasoHistorialMs,
      fechasEntregaDetectadas[delivery.id],
    ) && delivery.fechaEntrega?.slice(0, 10) === hoyISO)
    .sort((a, b) => (
      (timestampInicioHistorial(b, fechasEntregaDetectadas[b.id]) ?? 0)
      - (timestampInicioHistorial(a, fechasEntregaDetectadas[a.id]) ?? 0)
    )),
  [deliveries, ahora, retrasoHistorialMs, fechasEntregaDetectadas, hoyISO]);
  const entregasTablero = useMemo(
    () => deliveries.filter((delivery) => !esHistorialEntrega(
      delivery,
      ahora,
      retrasoHistorialMs,
      fechasEntregaDetectadas[delivery.id],
    ) && delivery.fechaCreacion?.slice(0, 10) === hoyISO),
    [deliveries, ahora, retrasoHistorialMs, fechasEntregaDetectadas, hoyISO],
  );
  const totalPaginasHistorial = Math.max(1, Math.ceil(entregasHistorial.length / TAMANO_PAGINA_HISTORIAL));
  const entregasHistorialPagina = useMemo(() => {
    const inicio = (paginaHistorial - 1) * TAMANO_PAGINA_HISTORIAL;
    return entregasHistorial.slice(inicio, inicio + TAMANO_PAGINA_HISTORIAL);
  }, [entregasHistorial, paginaHistorial]);

  useEffect(() => {
    setPaginaHistorial((paginaActual) => Math.min(paginaActual, totalPaginasHistorial));
  }, [totalPaginasHistorial]);

  const handleCrear = async () => {
    if (!form.pedidoId || !form.direccion.trim()) {
      toast({ title: 'Error', description: 'Pedido ID y dirección son obligatorios.', variant: 'destructive' });
      return;
    }
    setGuardando(true);
    try {
      await api.request('/delivery', {
        method: 'POST',
        body: JSON.stringify({ pedidoId: form.pedidoId, direccion: form.direccion.trim(), referencia: form.referencia || undefined, telefono: form.telefono || undefined, costo: form.costo }),
      });
      setModal(false);
      setForm({ pedidoId: 0, direccion: '', referencia: '', telefono: '', costo: 0 });
      await cargar();
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  };

  const handleAsignar = async () => {
    const costoEnvio = Number(formAsignar.costoEnvio);
    if (!formAsignar.repartidorId || !deliveryAsignarId || !formAsignar.costoEnvio.trim() || !Number.isFinite(costoEnvio) || costoEnvio < 0) return;
    setGuardandoAsignar(true);
    try {
      await api.asignarRepartidor(deliveryAsignarId, formAsignar.repartidorId, costoEnvio);
      setModalAsignar(false);
      setDeliveryAsignarId(null);
      setFormAsignar({ repartidorId: 0, costoEnvio: '' });
      await cargar();
      toast({ title: 'Repartidor asignado', description: 'El pedido quedó designado y puede despacharse.' });
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message || 'No se pudo asignar el repartidor.', variant: 'destructive' });
    } finally {
      setGuardandoAsignar(false);
    }
  };

  const handleDespachar = async (id: number) => {
    setGuardando(true);
    try {
      await api.iniciarRutaStaff(id);
      await cargar();
      toast({ title: 'Ruta iniciada', description: 'El repartidor ha sido despachado.' });
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message || 'No se pudo iniciar la ruta.', variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  };

  const handleEntregar = async (id: number) => {
    setGuardando(true);
    try {
      await api.confirmarEntregaStaff(id);
      await cargar();
      toast({ title: 'Entrega completada', description: 'El pedido quedó marcado como entregado.' });
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message || 'No se pudo confirmar la entrega.', variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  };

  const handleAnular = async () => {
    if (!formAnular.motivo.trim() || !deliveryAnularId) return;
    setGuardandoAnular(true);
    try {
      await api.anularDelivery(deliveryAnularId, formAnular.motivo.trim());
      setModalAnular(false);
      setDeliveryAnularId(null);
      setFormAnular({ motivo: '' });
      await cargar();
      toast({ title: 'Delivery anulado', description: 'La entrega ha sido cancelada.' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo anular la entrega.';
      const err = e as { error?: string };
      if (err.error === 'DELIVERY_NO_CANCELABLE') {
        setNoCancelableIds((prev) => new Set(prev).add(deliveryAnularId ?? 0));
        await cargar();
        toast({ title: 'No se puede anular', description: 'Esta entrega ya no es cancelable.', variant: 'destructive' });
      } else {
        toast({ title: 'Error', description: msg, variant: 'destructive' });
      }
    } finally {
      setGuardandoAnular(false);
    }
  };

  const handleRegistrarVentaStaff = async () => {
    if (guardandoVenta || !deliveryVentaId) return;
    setGuardandoVenta(true);
    try {
      const resultado = await api.registrarVentaDeliveryStaff(deliveryVentaId, {
        monto: formVenta.monto,
        metodoPago: formVenta.metodoPago,
        referencia: formVenta.referencia.trim() || undefined,
      });
      setModalVenta(false);
      setDeliveryVentaId(null);
      setFormVenta({ monto: 0, metodoPago: 'EFECTIVO', referencia: '' });
      await cargar();
      toast({
        title: 'Venta registrada',
        description: `Venta #${resultado.idVenta} registrada correctamente.`,
      });
    } catch (e: unknown) {
      console.error('Error registrando venta (staff):', e);
      const msg = e instanceof Error ? e.message : 'No se pudo registrar la venta.';
      if ((e as { error?: string })?.error === 'VENTA_YA_EXISTE') {
        toast({ title: 'Ya registrado', description: 'Esta entrega ya tiene una venta registrada.', variant: 'destructive' });
        await cargar();
      } else {
        toast({ title: 'Error', description: msg, variant: 'destructive' });
      }
    } finally {
      setGuardandoVenta(false);
    }
  };

  const renderKpis = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      <div className="bg-red-50 rounded-lg p-4">
        <p className="text-sm text-gray-500">Pendientes</p>
        <p className="text-2xl font-bold text-red-600">{kpis.pendientes}</p>
      </div>
      <div className="bg-yellow-50 rounded-lg p-4">
        <p className="text-sm text-gray-500">En Ruta</p>
        <p className="text-2xl font-bold text-yellow-600">{kpis.enRuta}</p>
      </div>
      <div className="bg-green-50 rounded-lg p-4">
        <p className="text-sm text-gray-500">Entregados Hoy</p>
        <p className="text-2xl font-bold text-green-600">{kpis.entregados}</p>
      </div>
      <div className="bg-gray-50 rounded-lg p-4">
        <p className="text-sm text-gray-500">Tiempo Prom. Ruta (min)</p>
        <p className="text-2xl font-bold text-gray-600">{kpis.tiempoPromedio}</p>
      </div>
    </div>
  );

  const renderFiltros = () => (
    <div className="flex flex-wrap gap-2 mb-6">
      {(['', 'P', 'R', 'E', 'C'] as const).map((e) => (
        <Button
          key={e}
          variant={estado === e ? 'primary' : 'outline'}
          size="sm"
          onClick={() => { setEstado(e as '' | 'P' | 'R' | 'E' | 'C'); setPage(1); }}
        >
          {e === '' ? 'Todos' : ({ P: 'Pendiente', R: 'En Ruta', E: 'Entregado', C: 'Cancelado' } as Record<string, string>)[e]}
        </Button>
      ))}
    </div>
  );

  const renderKanban = () => {
    const columns = [
      { key: 'P' as const, label: 'Pendiente', color: 'bg-red-50 border-red-200' },
      { key: 'R' as const, label: 'En Ruta', color: 'bg-yellow-50 border-yellow-200' },
      { key: 'E' as const, label: 'Entregado', color: 'bg-green-50 border-green-200' },
    ];

    return (
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3">
        {columns.map((col) => {
          const items = entregasTablero.filter((d) => d.estado === col.key);
          return (
            <div key={`col-${col.key}`} className={`min-w-0 rounded-xl border p-4 shadow-sm ${col.color}`}>
              <h3 className="font-medium text-gray-700 text-sm uppercase mb-4">
                {col.label} ({items.length})
              </h3>
              {items.length === 0 ? (
                <p className="text-gray-500 text-center py-8">Sin entregas</p>
              ) : (
                <div className="space-y-3">
                  {items.map((d) => (
                    <div
                      key={d.id}
                      data-testid="delivery-card"
                      className="min-w-0 overflow-hidden break-words rounded-lg border bg-white p-3 transition-shadow hover:shadow-md [overflow-wrap:anywhere]"
                    >
                      <div className="mb-2 flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-all font-mono text-sm text-gray-600">Pedido #{d.pedidoId}</p>
                          <p className="min-w-0 break-words text-sm font-medium text-gray-900 [overflow-wrap:anywhere]">{d.direccion}</p>
                        </div>
                        <div className="shrink-0">
                          <DeliveryStatusBadge estado={d.estado} />
                        </div>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-gray-500">
                        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{d.repartidor || 'Sin asignar'}</span>
                        <span className="shrink-0 whitespace-nowrap">S/ {d.costo.toFixed(2)}</span>
                      </div>
                      {d.totalPedido !== undefined && (
                        <div className="mt-1 flex min-w-0 items-center justify-between gap-2 text-xs text-gray-500">
                          <span className="text-gray-500">Total pedido</span>
                          <span className="shrink-0 whitespace-nowrap font-medium text-gray-700">S/ {d.totalPedido.toFixed(2)}</span>
                        </div>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2 border-t pt-2">
                        {d.estado === 'P' && !d.repartidorId && d.estadoSolicitud === 'P' && (
                          <Button variant="secondary" size="sm" disabled>
                            Pendiente de aceptación
                          </Button>
                        )}
                        {d.estado === 'P' && !d.repartidorId && d.estadoSolicitud === 'A' && !d.platosListos && (
                          <Button variant="secondary" size="sm" disabled>
                            Esperando cocina
                          </Button>
                        )}
                        {d.estado === 'P' && !d.repartidorId && d.estadoSolicitud === 'A' && d.platosListos && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => {
                              setDeliveryAsignarId(d.id);
                              setFormAsignar({ repartidorId: 0, costoEnvio: String(d.costo) });
                              setModalAsignar(true);
                            }}
                            disabled={cargandoRepartidores || repartidores.length === 0}
                          >
                            Designar repartidor
                          </Button>
                        )}
                        {d.estado === 'P' && !d.repartidorId && d.estadoSolicitud === 'R' && (
                          <Button variant="destructive" size="sm" disabled>
                            Rechazado
                          </Button>
                        )}
                        {d.estado === 'P' && d.repartidorId && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => void handleDespachar(d.id)}
                            disabled={guardando}
                          >
                            Despachar / Iniciar ruta
                          </Button>
                        )}
                        {d.estado === 'R' && !d.montoPagado && !d.metodoPago && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => {
                              setDeliveryVentaId(d.id);
                              setFormVenta({
                                monto: d.totalPedido !== undefined ? d.totalPedido + d.costo : 0,
                                metodoPago: 'EFECTIVO',
                                referencia: '',
                              });
                              setModalVenta(true);
                            }}
                            disabled={guardandoVenta}
                          >
                            Registrar venta
                          </Button>
                        )}
                        {d.estado === 'R' && (d.montoPagado || d.metodoPago) && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => void handleEntregar(d.id)}
                            disabled={guardando}
                          >
                            Entregar
                          </Button>
                        )}
                        {d.estado === 'P' && !noCancelableIds.has(d.id) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => { setDeliveryAnularId(d.id); setFormAnular({ motivo: '' }); setModalAnular(true); }}
                            disabled={guardandoAnular}
                          >
                            Anular
                          </Button>
                        )}
                        {d.estado === 'R' && !noCancelableIds.has(d.id) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-w-0 flex-1 whitespace-normal break-words leading-tight"
                            onClick={() => { setDeliveryAnularId(d.id); setFormAnular({ motivo: '' }); setModalAnular(true); }}
                            disabled={guardandoAnular}
                          >
                            Anular
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderHistorial = () => (
    <section className="mt-6 min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm" aria-labelledby="delivery-history-title">
      <div className="p-4">
        <h2 id="delivery-history-title" className="mb-4 font-semibold text-gray-700">
          Historial de entregas ({entregasHistorial.length})
        </h2>
        {entregasHistorial.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-500">Aún no hay entregas en el historial.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] table-fixed border-collapse text-sm" aria-label="Historial de entregas">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-gray-500">
                    <th scope="col" className="w-40 p-3">Fecha de entrega</th>
                    <th scope="col" className="w-24 p-3">Delivery</th>
                    <th scope="col" className="w-24 p-3">Pedido</th>
                    <th scope="col" className="p-3">Dirección</th>
                    <th scope="col" className="w-40 p-3">Repartidor</th>
                    <th scope="col" className="w-28 p-3">Costo</th>
                  </tr>
                </thead>
                <tbody>
                  {entregasHistorialPagina.map((delivery) => {
                    const timestamp = timestampInicioHistorial(delivery, fechasEntregaDetectadas[delivery.id]);
                    return (
                      <tr key={delivery.id} className="border-b last:border-0">
                        <td className="break-words p-3">
                          {timestamp === null ? '—' : new Date(timestamp).toLocaleString('es-PE', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="break-all p-3">#{delivery.id}</td>
                        <td className="break-all p-3">#{delivery.pedidoId}</td>
                        <td className="break-words p-3 [overflow-wrap:anywhere]">
                          {delivery.direccion}{delivery.distrito ? `, ${delivery.distrito}` : ''}
                        </td>
                        <td className="break-words p-3 [overflow-wrap:anywhere]">{delivery.repartidor || 'Sin asignar'}</td>
                        <td className="whitespace-nowrap p-3">S/ {delivery.costo.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-gray-500">
                Página {paginaHistorial} de {totalPaginasHistorial} — {entregasHistorial.length} entregas
              </p>
              <div className="flex gap-2" aria-label="Paginación del historial de entregas">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPaginaHistorial((paginaActual) => Math.max(1, paginaActual - 1))}
                  disabled={paginaHistorial === 1}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPaginaHistorial((paginaActual) => Math.min(totalPaginasHistorial, paginaActual + 1))}
                  disabled={paginaHistorial === totalPaginasHistorial}
                >
                  Siguiente
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );

  const renderPagination = () => (
    <div className="flex items-center justify-between mt-6">
      <p className="text-sm text-gray-500">
        Página {page} de {Math.max(1, Math.ceil(total / LIMITE))} — {total} total
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
          Anterior
        </Button>
        <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(Math.ceil(total / LIMITE), p + 1))} disabled={page === Math.ceil(total / LIMITE)}>
          Siguiente
        </Button>
      </div>
    </div>
  );

  const renderModal = () => {
    if (!modal) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <h2 className="text-xl font-bold text-red-600 mb-4">Nueva Entrega</h2>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Pedido ID *</span>
              <NumericInput value={form.pedidoId} onChange={(e) => setForm({ ...form, pedidoId: Number(e.target.value) })} className="rounded-lg bg-gray-50 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Dirección *</span>
              <input value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} className="rounded-lg bg-gray-50 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Referencia</span>
              <input value={form.referencia} onChange={(e) => setForm({ ...form, referencia: e.target.value })} className="rounded-lg bg-gray-50 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Teléfono</span>
              <input value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} className="rounded-lg bg-gray-50 px-3 py-2 text-sm" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Costo</span>
              <NumericInput value={form.costo} onChange={(e) => setForm({ ...form, costo: Number(e.target.value) })} className="rounded-lg bg-gray-50 px-3 py-2 text-sm" />
            </label>
          </div>
          <div className="flex justify-end gap-3 mt-4">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancelar</Button>
            <Button onClick={() => void handleCrear()} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Crear'}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderModalAsignar = () => {
    if (!modalAsignar) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <h2 className="text-xl font-bold text-[#7F1518] mb-4">Designar repartidor</h2>
          <p className="text-sm text-gray-500 mb-4">Confirma el costo y selecciona el repartidor que realizará la entrega.</p>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Costo de envío final (S/) *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formAsignar.costoEnvio}
                onChange={(e) => setFormAsignar((actual) => ({ ...actual, costoEnvio: e.target.value }))}
                className="rounded-lg border bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Repartidor *</span>
              <select
                value={formAsignar.repartidorId}
                onChange={(e) => setFormAsignar({ ...formAsignar, repartidorId: Number(e.target.value) })}
                className="rounded-lg bg-gray-50 px-3 py-2 text-sm"
                disabled={cargandoRepartidores || repartidores.length === 0}
              >
                <option value="">Seleccionar repartidor…</option>
                {repartidores.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre} ({r.email})
                  </option>
                ))}
              </select>
              {cargandoRepartidores && <p className="text-[10px] text-gray-400 mt-1">Cargando repartidores…</p>}
              {repartidores.length === 0 && !cargandoRepartidores && (
                <p className="text-[10px] text-red-600 mt-1">No hay repartidores disponibles.</p>
              )}
            </label>
          </div>
          <div className="flex justify-end gap-3 mt-6">
            <Button variant="secondary" onClick={() => setModalAsignar(false)}>Cancelar</Button>
            <Button
              onClick={() => void handleAsignar()}
              disabled={
                guardandoAsignar
                || !formAsignar.repartidorId
                || !formAsignar.costoEnvio.trim()
                || !Number.isFinite(Number(formAsignar.costoEnvio))
                || Number(formAsignar.costoEnvio) < 0
                || repartidores.length === 0
              }
            >
              {guardandoAsignar ? 'Asignando…' : 'Asignar repartidor'}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderModalAnular = () => {
    if (!modalAnular) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <h2 className="text-xl font-bold text-[#DC2626] mb-4">Anular Delivery</h2>
          <p className="text-sm text-gray-500 mb-4">Indica el motivo de la anulación.</p>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Motivo *</span>
              <textarea
                value={formAnular.motivo}
                onChange={(e) => setFormAnular({ ...formAnular, motivo: e.target.value })}
                rows={3}
                className="rounded-lg bg-gray-50 px-3 py-2 text-sm"
                placeholder="Ej. Cliente no se encontró en la dirección"
              />
            </label>
          </div>
          <div className="flex justify-end gap-3 mt-6">
            <Button variant="secondary" onClick={() => setModalAnular(false)}>Cancelar</Button>
            <Button onClick={() => void handleAnular()} disabled={guardandoAnular || !formAnular.motivo.trim()}>
              {guardandoAnular ? 'Anulando…' : 'Anular'}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderModalVenta = () => {
    if (!modalVenta) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <h2 className="text-xl font-bold text-[#7F1518] mb-4">Registrar Venta (Staff)</h2>
          <p className="text-sm text-gray-500 mb-4">Registra el cobro al cliente para esta entrega.</p>
          <div className="space-y-4">
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase opacity-60">Monto cobrado *</span>
                <NumericInput
                  step="0.01"
                  min="0"
                  value={formVenta.monto}
                  onChange={(e) => setFormVenta({ ...formVenta, monto: Number(e.target.value) || 0 })}
                  className="rounded-lg bg-gray-50 px-3 py-2 text-sm"
                  placeholder="0.00"
                  required
                />
              </label>
              <p className="text-[10px] text-gray-500">Máximo sugerido: S/ {(deliveryVentaId ? (deliveries.find(d => d.id === deliveryVentaId)?.totalPedido ?? 0) + (deliveries.find(d => d.id === deliveryVentaId)?.costo ?? 0) : 0).toFixed(2)}</p>
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase opacity-60">Método de pago *</span>
                <select
                  value={formVenta.metodoPago}
                  onChange={(e) =>
                    setFormVenta({ ...formVenta, metodoPago: e.target.value as 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TARJETA' | 'TRANSFERENCIA' })
                  }
                  className="rounded-lg bg-gray-50 px-3 py-2 text-sm"
                >
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="YAPE">Yape</option>
                  <option value="PLIN">Plin</option>
                  <option value="TARJETA">Tarjeta</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                </select>
              </label>
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase opacity-60">Referencia</span>
                <input
                  type="text"
                  value={formVenta.referencia}
                  onChange={(e) => setFormVenta({ ...formVenta, referencia: e.target.value })}
                  className="rounded-lg bg-gray-50 px-3 py-2 text-sm"
                  placeholder="Nro. operación (obligatorio para Yape/Plin/Tarjeta/Transferencia)"
                />
              </label>
              {(['YAPE', 'PLIN', 'TARJETA', 'TRANSFERENCIA'] as string[]).includes(formVenta.metodoPago) && !formVenta.referencia.trim() && (
                <p className="text-[10px] text-[#DC2626]">La referencia es obligatoria para este método.</p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-3 mt-6">
            <button
              type="button"
              onClick={() => setModalVenta(false)}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleRegistrarVentaStaff()}
              disabled={
                guardandoVenta ||
                formVenta.monto <= 0 ||
                (['YAPE', 'PLIN', 'TARJETA', 'TRANSFERENCIA'] as string[]).includes(formVenta.metodoPago) &&
                  !formVenta.referencia.trim()
              }
              className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#7F1518] hover:bg-[#A61E22] disabled:opacity-50"
            >
              {guardandoVenta ? 'Registrando…' : 'Registrar venta'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderPantallaCompleta = () => {
    if (!pantallaCompletaAbierta) return null;
    const entregasOrdenadas = [...entregasHistorial].sort((a, b) => {
      const fa = timestampInicioHistorial(a, fechasEntregaDetectadas[a.id]) ?? 0;
      const fb = timestampInicioHistorial(b, fechasEntregaDetectadas[b.id]) ?? 0;
      return fb - fa;
    });
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div
          className="w-full max-w-5xl max-h-[90vh] rounded-2xl bg-white shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between bg-gray-50 px-6 py-4 rounded-t-2xl border-b shrink-0 z-10">
            <h2 className="text-xl font-bold text-gray-900">Historial de Entregas — Pantalla Completa</h2>
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <span>Hoy: {hoyISO}</span>
              <span className="text-gray-300">·</span>
              <span>{entregasOrdenadas.length} entrega(s)</span>
            </div>
            <button
              onClick={() => setPantallaCompletaAbierta(false)}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              <span className="material-symbols-outlined text-[24px]">close</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-6">
            {entregasOrdenadas.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <p>No hay entregas para hoy ({hoyISO}).</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto mb-6">
                  <table className="w-full text-sm border-collapse">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Fecha de entrega</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Delivery</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Pedido</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Dirección</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Repartidor</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Estado</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Costo</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Método de pago</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {entregasOrdenadas.map((delivery) => {
                        const timestamp = timestampInicioHistorial(delivery, fechasEntregaDetectadas[delivery.id]);
                        return (
                          <tr key={delivery.id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 text-sm whitespace-nowrap">
                              {timestamp === null ? '—' : new Date(timestamp).toLocaleString('es-PE', {
                                day: '2-digit', month: '2-digit', year: 'numeric',
                                hour: '2-digit', minute: '2-digit',
                              })}
                            </td>
                            <td className="px-4 py-3 text-sm font-mono">#{delivery.id}</td>
                            <td className="px-4 py-3 text-sm font-mono">#{delivery.pedidoId}</td>
                            <td className="px-4 py-3 text-sm text-gray-600 max-w-xs truncate">
                              {delivery.direccion}{delivery.distrito ? `, ${delivery.distrito}` : ''}
                            </td>
                            <td className="px-4 py-3 text-sm">{delivery.repartidor || <span className="text-gray-400">Sin asignar</span>}</td>
                            <td className="px-4 py-3">
                              <DeliveryStatusBadge estado={delivery.estado} />
                            </td>
                            <td className="px-4 py-3 text-sm font-medium text-right whitespace-nowrap">
                              S/ {delivery.costo.toFixed(2)}
                            </td>
                            <td className="px-4 py-3 text-sm">
                              {delivery.metodoPago || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <p className="text-sm text-gray-500">
                    {entregasOrdenadas.length} entrega(s) hoy ({hoyISO})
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
        <div
          className="fixed inset-0 z-40"
          onClick={() => setPantallaCompletaAbierta(false)}
        />
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Delivery</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-expanded={mostrarConfiguracion}
            aria-controls="delivery-configurar-tiempo"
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
          </Button>
          <Button variant="outline" size="sm" onClick={() => void cargar()}>Refrescar</Button>
        </div>
      </div>

      {errorConfiguracion && <p role="alert" className="mb-3 text-sm text-red-600">{errorConfiguracion}</p>}
      {mostrarConfiguracion && (
        <section
          id="delivery-configurar-tiempo"
          className="mb-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm"
          aria-label="Configuración del tiempo para historial de entregas"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              guardarConfiguracion();
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="grid gap-1.5 text-sm">
              Segundos antes de mover al historial
              <NumericInput
                min={RETRASO_HISTORIAL_MIN_SEGUNDOS}
                max={RETRASO_HISTORIAL_MAX_SEGUNDOS}
                step={1}
                required
                value={retrasoHistorialDraft}
                onChange={(event) => setRetrasoHistorialDraft(event.target.value)}
                className="w-44 rounded-lg border border-gray-300 px-3 py-2"
              />
            </label>
            <Button type="submit" size="sm">Guardar</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setMostrarConfiguracion(false)}>
              Cancelar
            </Button>
          </form>
          <p className="mt-2 text-xs text-gray-500">
            Entre {RETRASO_HISTORIAL_MIN_SEGUNDOS} y {RETRASO_HISTORIAL_MAX_SEGUNDOS} segundos. Se guarda en este navegador.
          </p>
        </section>
      )}

      {renderKpis()}
      {renderFiltros()}
      {renderKanban()}
      {renderPagination()}
      {renderHistorial()}
      {renderModal()}
      {renderModalAsignar()}
      {renderModalAnular()}
      {renderModalVenta()}
      {renderPantallaCompleta()}
    </div>
  );
}