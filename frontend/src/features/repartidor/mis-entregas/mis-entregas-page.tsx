import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bike, ChevronLeft, ChevronRight, MapPin, Phone, RefreshCw } from 'lucide-react';
import { Loading } from '@/components/ui';
import { PageHero } from '@/components/PageHero';
import { fmtPEN } from '@/lib/format';
import { useAuth } from '@/features/auth/login/auth-context';
import { usePushNotifications } from '@/shared/hooks/usePushNotifications';
import { api } from '@/shared/services/api-client';
import type { DeliveryListaShared, DeliveryShared, EstadoDelivery } from '@/shared/types/delivery';

const PAGE_SIZE = 20;
const REFRESH_INTERVAL_MS = 30_000;
type FiltroEntrega = 'P' | 'R' | 'historial';
const FILTROS: { key: FiltroEntrega; label: string; estados: Array<'P' | 'R' | 'E' | 'C'> }[] = [
  { key: 'P', label: 'Asignados', estados: ['P'] },
  { key: 'R', label: 'En ruta', estados: ['R'] },
  { key: 'historial', label: 'Historial', estados: ['E', 'C'] },
];
const ESTADOS: Record<EstadoDelivery, string> = {
  P: 'Pendiente',
  R: 'En ruta',
  E: 'Entregado',
  C: 'Cancelado',
};
const ESTADO_CLASES: Record<EstadoDelivery, string> = {
  P: 'bg-amber-100 text-amber-800',
  R: 'bg-blue-100 text-blue-800',
  E: 'bg-green-100 text-green-800',
  C: 'bg-red-100 text-red-800',
};

function fecha(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Fecha no disponible' : parsed.toLocaleString();
}

export function MisEntregasPage() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [resultado, setResultado] = useState<DeliveryListaShared | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sesionRevocada, setSesionRevocada] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [filtro, setFiltro] = useState<FiltroEntrega>('P');
  const [page, setPage] = useState(1);
  const filtroActivo = FILTROS.find((item) => item.key === filtro) ?? FILTROS[0];
  const entregas: DeliveryShared[] = resultado?.data ?? [];
  const totalPaginas = Math.max(1, Math.ceil((resultado?.total ?? 0) / PAGE_SIZE));
  const actualizar = useCallback(() => {
    if (!sesionRevocada) setReloadKey((key) => key + 1);
  }, [sesionRevocada]);

  usePushNotifications({ onNewAssignment: actualizar });

  useEffect(() => {
    if (sesionRevocada) {
      setLoading(false);
      return;
    }
    let vigente = true;
    setLoading(true);
    setError(null);
    void api.getMisEntregas({ estado: filtroActivo.estados, page, limit: PAGE_SIZE })
      .then((response) => {
        if (vigente) {
          setResultado(response);
          setLastUpdated(new Date());
        }
      })
      .catch((e: unknown) => {
        console.error('Error cargando entregas del repartidor:', e);
        if (vigente) {
          const revocada = e instanceof Error &&
            (e as Error & { error?: string }).error === 'SESION_REVOCADA';
          setSesionRevocada(revocada);
          setError(revocada
            ? 'La sesión ya no es válida. Inicia sesión nuevamente para continuar.'
            : e instanceof Error ? e.message : 'No se pudieron cargar tus entregas.');
        }
      })
      .finally(() => {
        if (vigente) setLoading(false);
      });
    return () => { vigente = false; };
  }, [filtroActivo, page, reloadKey, sesionRevocada]);

  useEffect(() => {
    if (sesionRevocada) return;
    const actualizarSiVisible = () => {
      if (document.visibilityState === 'visible') actualizar();
    };
    const intervalId = window.setInterval(actualizarSiVisible, REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', actualizarSiVisible);
    window.addEventListener('focus', actualizarSiVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', actualizarSiVisible);
      window.removeEventListener('focus', actualizarSiVisible);
    };
  }, [actualizar, sesionRevocada]);

  const cambiarFiltro = (nuevoFiltro: FiltroEntrega) => {
    if (nuevoFiltro === filtro) return;
    setResultado(null);
    setLastUpdated(null);
    setFiltro(nuevoFiltro);
    setPage(1);
  };

  const cambiarPagina = (nuevaPagina: number) => {
    if (nuevaPagina === page) return;
    setResultado(null);
    setLastUpdated(null);
    setPage(nuevaPagina);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHero
        titleId="repartidor-entregas-title"
        eyebrow="Operación de delivery"
        title="Mis entregas"
        description={
          filtro === 'P'
            ? 'Revisa tus pedidos asignados y prepárate para iniciar la ruta.'
            : filtro === 'R'
              ? 'Sigue tus entregas activas y mantén al cliente al tanto de su pedido.'
              : 'Consulta las entregas completadas y el historial de pedidos.'
        }
        actions={(
          <button
            type="button"
            className="y-btn red inline-flex items-center gap-2"
            onClick={actualizar}
            disabled={loading || sesionRevocada}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </button>
        )}
        stats={[
          {
            label: 'Entregas en esta vista',
            value: resultado?.total ?? '—',
            hint: loading ? 'Sincronizando…' : `Filtro: ${filtroActivo.label}`,
            highlight: filtro === 'R' && (resultado?.total ?? 0) > 0,
          },
          {
            label: 'Última actualización',
            value: lastUpdated
              ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : 'Automática',
            hint: 'Se actualiza cada 30 segundos',
          },
        ]}
        statsLabel="Resumen de entregas"
      />

        <section className="flex flex-wrap gap-2" aria-label="Filtrar entregas">
          {FILTROS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={filtro === item.key}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold ${filtro === item.key ? 'border-[#7F1518] bg-[#7F1518] text-white' : 'bg-white text-gray-700'}`}
              onClick={() => cambiarFiltro(item.key)}
            >
              {item.label}
            </button>
          ))}
        </section>

        {error && (
          <div className="y-panel flex flex-wrap items-center justify-between gap-3 p-4" role="alert">
            <p className="m-0 text-sm text-red-700">
              {sesionRevocada ? error : `No se pudieron cargar las entregas. (${error})`}
            </p>
            {sesionRevocada ? (
              <button
                type="button"
                className="y-btn line"
                onClick={() => {
                  logout();
                  navigate('/auth/login', { replace: true });
                }}
              >
                Iniciar sesión nuevamente
              </button>
            ) : (
              <button type="button" className="y-btn line" onClick={actualizar}>
                Reintentar
              </button>
            )}
          </div>
        )}

        {loading && !resultado && <Loading text="Cargando tus entregas…" />}

        {!loading && !error && resultado?.total === 0 && (
          <div className="y-panel p-8 text-center">
            <Bike className="mx-auto mb-3 text-gray-400" size={32} />
            <h2 className="text-lg font-semibold">
              {filtro === 'P' ? 'No tienes pedidos pendientes asignados' : filtro === 'R' ? 'No tienes entregas en ruta' : 'Aún no tienes entregas en el historial'}
            </h2>
            <p className="mb-0 text-sm text-gray-500">Las entregas se actualizarán aquí cuando cambie su estado.</p>
          </div>
        )}

        {entregas.length > 0 && (
          <section className="space-y-3" aria-label="Lista de entregas">
            {entregas.map((entrega) => (
              <Link
                key={entrega.id}
                to={`/repartidor/entrega/${entrega.id}`}
                className="y-panel flex flex-col gap-3 p-4 text-inherit no-underline transition-shadow hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <h2 className="m-0 text-lg font-bold">Pedido #{entrega.pedidoId}</h2>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${ESTADO_CLASES[entrega.estado]}`}>
                      {ESTADOS[entrega.estado]}
                    </span>
                  </div>
                  <p className="mb-1 flex items-start gap-2 text-sm text-gray-600">
                    <MapPin size={16} className="mt-0.5 shrink-0" />
                    <span>{entrega.direccion}{entrega.distrito ? `, ${entrega.distrito}` : ''}</span>
                  </p>
                  {entrega.referencia && <p className="mb-1 text-sm text-gray-600">Referencia: {entrega.referencia}</p>}
                  {entrega.telefono && (
                    <p className="mb-1 text-sm">
                      <Phone size={14} className="mr-1 inline" aria-hidden="true" />
                      <span className="sr-only">Teléfono: </span>{entrega.telefono}
                    </p>
                  )}
                  <p className="mb-0 text-xs text-gray-500">
                    {entrega.nombreCliente ?? 'Cliente'} · Asignado {fecha(entrega.fechaCreacion)}
                  </p>
                  <p className="mb-0 mt-1 text-xs text-gray-500">
                    Pedido {entrega.totalPedido === undefined ? '—' : fmtPEN(entrega.totalPedido)} · Envío {fmtPEN(entrega.costo)}
                    {entrega.metodoPago ? ` · ${entrega.metodoPago}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <p className="m-0 text-xs text-gray-500">Por cobrar</p>
                    <p className="m-0 font-bold">{entrega.montoPorCobrar === undefined ? '—' : fmtPEN(entrega.montoPorCobrar)}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#7F1518]">
                    Ver entrega <ChevronRight size={18} aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </section>
        )}

        {(resultado?.total ?? 0) > 0 && (
          <nav className="flex items-center justify-between gap-3" aria-label="Paginación de entregas">
            <button
              type="button"
              className="y-btn line inline-flex items-center gap-1"
              onClick={() => cambiarPagina(Math.max(1, page - 1))}
              disabled={page === 1}
            >
              <ChevronLeft size={17} /> Anterior
            </button>
            <span className="text-sm text-gray-600">Página {page} de {totalPaginas} · {resultado?.total} entregas</span>
            <button
              type="button"
              className="y-btn line inline-flex items-center gap-1"
              onClick={() => cambiarPagina(Math.min(totalPaginas, page + 1))}
              disabled={page >= totalPaginas}
            >
              Siguiente <ChevronRight size={17} />
            </button>
          </nav>
        )}
    </div>
  );
}
