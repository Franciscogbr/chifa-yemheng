import { useCallback, useEffect, useMemo, useState } from 'react';
import { WalletCards } from 'lucide-react';
import { Loading } from '@/components/ui';
import { PageHero } from '@/components/PageHero';
import { fmtPEN } from '@/lib/format';
import { api } from '@/shared/services/api-client';
import type { EstadoRendicionPedido, PorRendirShared } from '@/shared/types/delivery';

const PAGE_SIZE = 10;

const ESTADO_LABEL: Record<EstadoRendicionPedido, string> = {
  P: 'Por rendir',
  R: 'Rendido',
  N: 'No rindió',
};

const ESTADO_CHIP: Record<EstadoRendicionPedido, string> = {
  P: 'y-chip warn',
  R: 'y-chip ok',
  N: 'y-chip bad',
};

type FiltroEstado = 'T' | EstadoRendicionPedido;

function fecha(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString();
}

export function PorRendirPage() {
  const [pedidos, setPedidos] = useState<PorRendirShared[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filtro, setFiltro] = useState<FiltroEstado>('T');
  const [pagina, setPagina] = useState(1);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPedidos(await api.getPorRendir());
    } catch (e) {
      console.error('Error cargando rendiciones del repartidor:', e);
      setError(e instanceof Error ? e.message : 'No se pudo consultar el estado de tus rendiciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar, reloadKey]);

  const actualizar = () => setReloadKey((key) => key + 1);

  const lista = useMemo(
    () => (filtro === 'T' ? pedidos : pedidos.filter((item) => item.estadoRendicion === filtro)),
    [pedidos, filtro],
  );
  const totalPaginas = Math.max(1, Math.ceil(lista.length / PAGE_SIZE));
  const paginaActual = Math.min(pagina, totalPaginas);
  const listaPaginada = lista.slice((paginaActual - 1) * PAGE_SIZE, paginaActual * PAGE_SIZE);

  const pendientes = pedidos.filter((item) => item.estadoRendicion === 'P');
  const totalPendiente = pendientes.reduce((suma, item) => suma + item.total, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHero
        titleId="repartidor-rendiciones-title"
        eyebrow="Caja y rendiciones"
        title="Efectivo por rendir"
        description="Consulta el estado de tus entregas en efectivo. Caja es quien registra la rendición y marca cada pedido como rendido o no rendido."
        stats={[
          {
            label: 'Efectivo por rendir',
            value: fmtPEN(totalPendiente),
            hint: 'Entregas en efectivo sin rendir',
            highlight: totalPendiente > 0,
          },
          {
            label: 'Pedidos pendientes',
            value: pendientes.length,
            hint: 'Aún no registrados en Caja',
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

      {!loading && !error && pedidos.length === 0 && (
        <div className="y-panel p-8 text-center">
          <WalletCards className="mx-auto mb-3 text-gray-400" size={32} />
          <h2 className="text-lg font-semibold">No tienes entregas en efectivo registradas</h2>
          <p className="mb-0 text-sm text-gray-500">Aquí verás el estado de las entregas en efectivo que Caja registre o marque.</p>
        </div>
      )}

      {!loading && pedidos.length > 0 && (
        <section className="y-panel overflow-x-auto p-4" aria-label="Pedidos en efectivo del repartidor">
          <div className="mb-3 flex items-center justify-start">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <span>Estado</span>
              <select
                value={filtro}
                onChange={(e) => {
                  setFiltro(e.target.value as FiltroEstado);
                  setPagina(1);
                }}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
              >
                <option value="T">Todos</option>
                <option value="P">Por rendir</option>
                <option value="R">Rendido</option>
                <option value="N">No rindió</option>
              </select>
            </label>
          </div>
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase text-gray-500">
                <th className="p-3">Pedido</th>
                <th className="p-3">Cliente y dirección</th>
                <th className="p-3">Pago</th>
                <th className="p-3">Entregado</th>
                <th className="p-3 text-right">Monto</th>
                <th className="p-3">Estado</th>
              </tr>
            </thead>
            <tbody>
              {listaPaginada.map((item) => (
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
                    <span className={ESTADO_CHIP[item.estadoRendicion]}>{ESTADO_LABEL[item.estadoRendicion]}</span>
                    {item.estadoRendicion === 'R' && item.fechaRendicion && (
                      <small className="mt-1 block text-xs text-gray-500">Rendido {fecha(item.fechaRendicion)}</small>
                    )}
                    {item.estadoRendicion === 'N' && item.motivoNoRendido && (
                      <small className="mt-1 block text-xs text-gray-500">{item.motivoNoRendido}</small>
                    )}
                  </td>
                </tr>
              ))}
              {lista.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-sm text-gray-500">
                    No hay pedidos en el estado seleccionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {lista.length > PAGE_SIZE && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
              <span className="text-gray-500">
                Mostrando {(paginaActual - 1) * PAGE_SIZE + 1}–{Math.min(paginaActual * PAGE_SIZE, lista.length)} de {lista.length} pedidos
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="y-btn line"
                  disabled={paginaActual <= 1}
                  onClick={() => setPagina(paginaActual - 1)}
                >
                  Anterior
                </button>
                <span>Página {paginaActual} de {totalPaginas}</span>
                <button
                  type="button"
                  className="y-btn line"
                  disabled={paginaActual >= totalPaginas}
                  onClick={() => setPagina(paginaActual + 1)}
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
