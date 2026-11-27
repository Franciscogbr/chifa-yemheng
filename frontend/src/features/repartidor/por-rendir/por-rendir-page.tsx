import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, WalletCards } from 'lucide-react';
import { Loading } from '@/components/ui';
import { PageHero } from '@/components/PageHero';
import { fmtPEN } from '@/lib/format';
import { api } from '@/shared/services/api-client';
import type { PorRendirShared } from '@/shared/types/delivery';

function fecha(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString();
}

export function PorRendirPage() {
  const [pendientes, setPendientes] = useState<PorRendirShared[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [avisandoId, setAvisandoId] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPendientes(await api.getPorRendir());
    } catch (e) {
      console.error('Error cargando rendiciones pendientes del repartidor:', e);
      setError(e instanceof Error ? e.message : 'No se pudo consultar el monto por rendir.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar, reloadKey]);

  const total = pendientes.reduce((sum, item) => sum + item.total, 0);
  const actualizar = () => setReloadKey((key) => key + 1);

  const avisarEntrega = async (idPedidoDelivery: number) => {
    setAvisandoId(idPedidoDelivery);
    setError(null);
    try {
      await api.avisarEntregaEfectivo(idPedidoDelivery);
      setReloadKey((key) => key + 1);
    } catch (e) {
      console.error('Error avisando a Caja sobre la entrega de efectivo:', e);
      setError(e instanceof Error ? e.message : 'No se pudo avisar a Caja.');
    } finally {
      setAvisandoId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHero
        titleId="repartidor-rendiciones-title"
        eyebrow="Caja y rendiciones"
        title="Efectivo por rendir"
        description="Controla el efectivo cobrado en tus entregas y avisa a Caja cuando hayas entregado el dinero."
        actions={(
          <button
            type="button"
            className="y-btn red inline-flex items-center gap-2"
            onClick={actualizar}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </button>
        )}
        stats={[
          {
            label: 'Pendiente para Caja',
            value: fmtPEN(total),
            hint: 'Efectivo de entregas registrado',
            highlight: total > 0,
          },
          {
            label: 'Entregas pendientes',
            value: pendientes.length,
            hint: 'Avisos de entrega a Caja',
          },
        ]}
        statsLabel="Resumen de rendiciones"
      />

        {error && (
          <div className="y-panel flex flex-wrap items-center justify-between gap-3 p-4" role="alert">
            <p className="m-0 text-sm text-red-700">No se pudo completar la acción. ({error})</p>
            <button type="button" className="y-btn line" onClick={actualizar}>
              Reintentar
            </button>
          </div>
        )}

        {loading && <Loading text="Consultando rendiciones…" />}

        {!loading && !error && pendientes.length === 0 && (
          <div className="y-panel p-8 text-center">
            <WalletCards className="mx-auto mb-3 text-gray-400" size={32} />
            <h2 className="text-lg font-semibold">No tienes efectivo pendiente por rendir</h2>
            <p className="mb-0 text-sm text-gray-500">Aquí aparecerán las entregas en efectivo completadas que aún no se registraron en caja.</p>
          </div>
        )}

        {!loading && pendientes.length > 0 && (
          <section className="y-panel overflow-x-auto p-4" aria-label="Pedidos pendientes de rendición">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-gray-500">
                  <th className="p-3">Pedido</th>
                  <th className="p-3">Cliente y dirección</th>
                  <th className="p-3">Pago</th>
                  <th className="p-3">Entregado</th>
                  <th className="p-3 text-right">Monto</th>
                  <th className="p-3">Aviso a Caja</th>
                </tr>
              </thead>
              <tbody>
                {pendientes.map((item) => (
                  <tr key={item.idPedidoDelivery} className="border-b last:border-0">
                    <td className="p-3 font-semibold">#{item.pedidoId}</td>
                    <td className="p-3">
                      <p className="m-0 font-medium">{item.cliente}</p>
                      <p className="m-0 text-xs text-gray-500">{item.direccion}</p>
                    </td>
                    <td className="p-3">{item.metodoPago || 'Efectivo'}</td>
                    <td className="p-3 text-gray-600">{fecha(item.fechaEntrega)}</td>
                    <td className="p-3 text-right font-bold text-[#7F1518]">{fmtPEN(item.total)}</td>
                    <td className="p-3">
                      {item.avisoEntregado ? (
                        <span className="text-sm font-medium text-green-700">
                          Avisado
                          {item.fechaAviso && (
                            <span className="block text-xs font-normal text-gray-500">{fecha(item.fechaAviso)}</span>
                          )}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="rounded-lg border border-[#7F1518] px-3 py-1.5 text-xs font-semibold text-[#7F1518] disabled:opacity-50"
                          onClick={() => void avisarEntrega(item.idPedidoDelivery)}
                          disabled={avisandoId !== null}
                          aria-label={`Avisar a Caja que entregué el efectivo del pedido ${item.pedidoId}`}
                        >
                          {avisandoId === item.idPedidoDelivery ? 'Enviando…' : 'Ya entregué a Caja'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mb-0 mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Al entregar el efectivo, avisa desde cada pedido. Caja contará el dinero y confirmará el monto recibido; este aviso no registra movimientos de caja.
            </p>
          </section>
        )}
    </div>
  );
}
