import { useState, useEffect, useCallback } from 'react';
import { Loading } from '../../../components/ui';
import { api } from '@/shared/services/api-client';
import { Button } from '@/shared/ui/Button';
import { Badge, DeliveryStatusBadge } from '@/shared/ui/Badge';
import { toast } from '@/shared/ui/use-toast';
import { AsignarRepartidorModal } from './components/AsignarRepartidorModal';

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
}

export function PedidosDeliveryPage() {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [asignarModalAbierto, setAsignarModalAbierto] = useState(false);
  const [deliverySeleccionado, setDeliverySeleccionado] = useState<Delivery | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<'P' | 'R' | 'E' | 'C' | ''>('');
  const [solicitudGuardandoId, setSolicitudGuardandoId] = useState<number | null>(null);
  const hoyISO = new Date().toISOString().slice(0, 10);
  const limit = 20;
  const [pantallaCompletaAbierta, setPantallaCompletaAbierta] = useState(false);

  const cargarDeliveries = useCallback(async (mostrarCarga = true) => {
    if (mostrarCarga) setLoading(true);
    try {
      const res = await api.getDeliveries({ page, limit, estado: filtroEstado || undefined });
      setDeliveries(res.data);
      setTotal(res.total);
    } catch (error) {
      console.error('Error cargando deliveries:', error);
    } finally {
      if (mostrarCarga) setLoading(false);
    }
  }, [page, filtroEstado]);

  useEffect(() => {
    void cargarDeliveries();
  }, [cargarDeliveries]);

  useEffect(() => {
    const timer = window.setInterval(() => void cargarDeliveries(false), 10_000);
    return () => window.clearInterval(timer);
  }, [cargarDeliveries]);

  const handleAsignar = (delivery: Delivery) => {
    setDeliverySeleccionado(delivery);
    setAsignarModalAbierto(true);
  };

  const handleAsignarExitoso = async () => {
    setAsignarModalAbierto(false);
    setDeliverySeleccionado(null);
    await cargarDeliveries();
  };

  const handleDecisionSolicitud = async (delivery: Delivery, decision: 'ACEPTAR' | 'RECHAZAR') => {
    if (decision === 'RECHAZAR' && !window.confirm(`¿Rechazar la solicitud del pedido #${delivery.pedidoId}?`)) return;
    setSolicitudGuardandoId(delivery.id);
    try {
      await api.revisarSolicitudDelivery(delivery.id, decision);
      toast({
        title: decision === 'ACEPTAR' ? 'Pedido aceptado' : 'Solicitud rechazada',
        description: decision === 'ACEPTAR'
          ? 'El pedido ya fue enviado a cocina.'
          : 'El cliente verá el estado de su solicitud.',
      });
      await cargarDeliveries(false);
    } catch (error) {
      console.error('Error revisando solicitud de delivery:', error);
      toast({
        title: 'No se pudo actualizar el pedido',
        description: error instanceof Error ? error.message : 'Intenta nuevamente.',
        variant: 'destructive',
      });
    } finally {
      setSolicitudGuardandoId(null);
    }
  };

  const renderPantallaCompleta = () => {
    if (!pantallaCompletaAbierta) return null;
    const ordenadas = [...deliveriesFiltradasPorFecha].sort((a, b) => b.fechaCreacion.localeCompare(a.fechaCreacion));
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div
          className="w-full max-w-5xl max-h-[90vh] rounded-2xl bg-white shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between bg-gray-50 px-6 py-4 rounded-t-2xl border-b shrink-0 z-10">
            <h2 className="text-xl font-bold text-gray-900">Pedidos Delivery — Pantalla Completa</h2>
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <span>Hoy: {hoyISO}</span>
              <span className="text-gray-300">·</span>
              <span>{ordenadas.length} pedido(s)</span>
            </div>
            <button
              onClick={() => setPantallaCompletaAbierta(false)}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
            >
              <span className="material-symbols-outlined text-[24px]">close</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-6">
            {ordenadas.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <p>No hay pedidos delivery en el rango de fechas seleccionado.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto mb-6">
                  <table className="w-full text-sm border-collapse">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Fecha</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Pedido</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Dirección</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Teléfono</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Costo envío</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Repartidor</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {ordenadas.map(d => (
                        <tr key={d.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-sm whitespace-nowrap">
                            {d.fechaCreacion ? new Date(d.fechaCreacion).toLocaleString('es-PE', {
                              day: '2-digit', month: '2-digit', year: 'numeric',
                              hour: '2-digit', minute: '2-digit',
                            }) : '—'}
                          </td>
                          <td className="px-4 py-3 text-sm font-mono">#{d.pedidoId}</td>
                          <td className="px-4 py-3 text-sm text-gray-600 max-w-xs truncate">
                            {d.direccion} {d.referencia ? `(${d.referencia})` : ''}
                          </td>
                          <td className="px-4 py-3 text-sm">{d.telefono || '-'}</td>
                          <td className="px-4 py-3 text-sm font-medium">S/ {d.costo.toFixed(2)}</td>
                          <td className="px-4 py-3 text-sm">{d.repartidor || <span className="text-gray-400">Sin asignar</span>}</td>
                          <td className="px-4 py-3">
                            <DeliveryStatusBadge estado={d.estado} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <p className="text-sm text-gray-500">
                    {ordenadas.length} pedido(s) hoy ({hoyISO})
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
        <div className="fixed inset-0 z-40" onClick={() => setPantallaCompletaAbierta(false)} />
      </div>
    );
  };

  const listosParaAsignar = deliveries.filter(
    (d) => d.estadoSolicitud === 'A' && d.estado === 'P' && !d.repartidorId && d.platosListos,
  );

  const deliveriesFiltradasPorFecha = deliveries.filter((d) => {
    const fecha = d.fechaCreacion?.slice(0, 10);
    if (!fecha) return false;
    return fecha === hoyISO || d.estado === 'P';
  });

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Pedidos Delivery</h1>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-blue-50 rounded-lg p-4">
          <p className="text-sm text-gray-500">Pendientes</p>
          <p className="text-2xl font-bold text-blue-600">
            {deliveriesFiltradasPorFecha.filter(d => d.estadoSolicitud === 'P' && d.estado === 'P').length}
          </p>
        </div>
        <div className="bg-yellow-50 rounded-lg p-4">
          <p className="text-sm text-gray-500">En Ruta</p>
          <p className="text-2xl font-bold text-yellow-600">
            {deliveriesFiltradasPorFecha.filter(d => d.estado === 'R').length}
          </p>
        </div>
        <div className="bg-green-50 rounded-lg p-4">
          <p className="text-sm text-gray-500">Entregados Hoy</p>
          <p className="text-2xl font-bold text-green-600">
            {deliveriesFiltradasPorFecha.filter(d => d.estado === 'E').length}
          </p>
        </div>
        <div className="bg-gray-50 rounded-lg p-4">
          <p className="text-sm text-gray-500">Listos para designar</p>
          <p className="text-2xl font-bold text-gray-600">
            {listosParaAsignar.length}
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-4 mb-4 p-4 bg-gray-50 rounded-lg items-end">
        <select
          value={filtroEstado}
          onChange={e => { setFiltroEstado(e.target.value as any); setPage(1); }}
          className="px-3 py-2 border rounded-lg"
        >
          <option value="">Todos los estados</option>
          <option value="P">Pendiente</option>
          <option value="R">En Ruta</option>
          <option value="E">Entregado</option>
          <option value="C">Cancelado</option>
        </select>
        <button
          onClick={() => setPantallaCompletaAbierta(true)}
          className="px-4 py-2 border rounded-lg text-sm font-medium hover:bg-gray-100"
        >
          Ver pantalla completa
        </button>
      </div>

      {/* Tabla */}
      <div className="bg-white rounded-lg border overflow-hidden">
        {loading ? (
          <Loading text="Cargando pedidos delivery…" compact />
        ) : deliveriesFiltradasPorFecha.length === 0 ? (
          <div className="p-8 text-center text-gray-500">No hay pedidos delivery</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Pedido</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Cliente</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Dirección</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Teléfono</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Costo de envío</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Repartidor</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Estado</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-gray-500">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {deliveriesFiltradasPorFecha.map(d => (
                    <tr key={d.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm font-mono">#{d.pedidoId}</td>
                      <td className="px-4 py-3 text-sm">
                        {d.direccion.split(',')[0]}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600 max-w-xs truncate">
                        {d.direccion} {d.referencia ? `(${d.referencia})` : ''}
                      </td>
                      <td className="px-4 py-3 text-sm">{d.telefono || '-'}</td>
                      <td className="px-4 py-3 text-sm font-medium">
                        S/ {d.costo.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {d.repartidor || <span className="text-gray-400">Sin asignar</span>}
                      </td>
                      <td className="px-4 py-3">
                        {d.estado === 'P' ? (
                          <Badge variant={
                            d.estadoSolicitud === 'R' ? 'danger'
                              : d.estadoSolicitud === 'P' ? 'info'
                                : d.repartidorId ? 'success'
                                  : d.platosListos ? 'warning' : 'neutral'
                          }>
                            PENDIENTE
                          </Badge>
                        ) : <DeliveryStatusBadge estado={d.estado} />}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <div className="flex gap-2">
                          {d.estado === 'P' && d.estadoSolicitud === 'P' && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleDecisionSolicitud(d, 'ACEPTAR')}
                                disabled={solicitudGuardandoId === d.id}
                              >
                                {solicitudGuardandoId === d.id ? 'Guardando…' : 'Aceptar'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="border-red-300 text-red-700 hover:bg-red-50"
                                onClick={() => void handleDecisionSolicitud(d, 'RECHAZAR')}
                                disabled={solicitudGuardandoId === d.id}
                              >
                                Rechazar
                              </Button>
                            </>
                          )}
                          {d.estado === 'P' && d.estadoSolicitud === 'A' && !d.repartidorId && (
                            <Button
                              variant={d.platosListos ? 'outline' : 'secondary'}
                              size="sm"
                              onClick={() => handleAsignar(d)}
                              disabled={!d.platosListos}
                              title={d.platosListos ? 'Designar repartidor' : 'Disponible cuando cocina termine todos los platos'}
                            >
                              {d.platosListos ? 'Designar' : 'Esperando cocina'}
                            </Button>
                          )}
                          {d.estado === 'P' && d.repartidorId && (
                            <Button variant="secondary" size="sm" disabled>
                              Designado
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Paginación */}
            {total > limit && (
              <div className="px-4 py-3 flex items-center justify-between border-t">
                <p className="text-sm text-gray-500">
                  Página {page} de {Math.ceil(total / limit)} — {total} total
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                  >
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.min(Math.ceil(total / limit), p + 1))}
                    disabled={page === Math.ceil(total / limit)}
                  >
                    Siguiente
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modales */}
      <AsignarRepartidorModal
        abierto={asignarModalAbierto}
        delivery={deliverySeleccionado ? {
          id: deliverySeleccionado.id,
          pedidoId: deliverySeleccionado.pedidoId,
          direccion: deliverySeleccionado.direccion,
          costo: deliverySeleccionado.costo,
        } : null}
        onCerrar={() => { setAsignarModalAbierto(false); setDeliverySeleccionado(null); }}
        onExito={handleAsignarExitoso}
      />
      {renderPantallaCompleta()}
    </div>
  );
}