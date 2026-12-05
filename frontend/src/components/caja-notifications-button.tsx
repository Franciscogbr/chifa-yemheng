import { useEffect, useRef, useState } from 'react';
import { api } from '../shared/services/api-client';
import type { NotificacionPagoDigitalCaja } from '../shared/services/api-client';

const formatoMoneda = new Intl.NumberFormat('es-PE', {
  style: 'currency',
  currency: 'PEN',
});

export function CajaNotificationsButton() {
  const [notificaciones, setNotificaciones] = useState<NotificacionPagoDigitalCaja[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [procesandoId, setProcesandoId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const leidasRef = useRef(new Set<number>());
  const contenedorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let activa = true;
    const cargar = async () => {
      try {
        const resultado = await api.getNotificacionesPagoDigitalCaja();
        if (!activa) return;
        setNotificaciones(resultado.filter((item) => !leidasRef.current.has(item.idNotificacion)));
        setError(null);
      } catch (cause) {
        if (activa) {
          setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las notificaciones.');
        }
      }
    };

    void cargar();
    const intervalo = window.setInterval(() => void cargar(), 15_000);
    return () => {
      activa = false;
      window.clearInterval(intervalo);
    };
  }, []);

  useEffect(() => {
    if (!abierto) return undefined;
    const cerrarAlHacerClickFuera = (event: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(event.target as Node)) {
        setAbierto(false);
      }
    };
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('mousedown', cerrarAlHacerClickFuera);
    document.addEventListener('keydown', cerrarConEscape);
    return () => {
      document.removeEventListener('mousedown', cerrarAlHacerClickFuera);
      document.removeEventListener('keydown', cerrarConEscape);
    };
  }, [abierto]);

  const marcarComoLeida = async (id: number) => {
    setProcesandoId(id);
    setError(null);
    try {
      await api.marcarNotificacionPagoDigitalCajaLeida(id);
      leidasRef.current.add(id);
      setNotificaciones((actuales) => actuales.filter((item) => item.idNotificacion !== id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo marcar la notificación como leída.');
    } finally {
      setProcesandoId(null);
    }
  };

  return (
    <div ref={contenedorRef} className="relative">
      <button
        type="button"
        aria-label={`Notificaciones${notificaciones.length ? ` (${notificaciones.length} pendientes)` : ''}`}
        aria-expanded={abierto}
        aria-haspopup="true"
        onClick={() => setAbierto((actual) => !actual)}
        className="relative rounded-lg p-2 hover:bg-[#F5F5F5] dark:hover:bg-white/10"
      >
        <span className="material-symbols-outlined">notifications</span>
        {notificaciones.length > 0 && (
          <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
            {notificaciones.length > 99 ? '99+' : notificaciones.length}
          </span>
        )}
      </button>

      {abierto && (
        <section
          aria-label="Notificaciones de pagos digitales"
          className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[#D9D9D9] bg-white shadow-2xl dark:border-white/10 dark:bg-[#2a0d0e]"
        >
          <div className="border-b border-[#F5F5F5] px-4 py-3 dark:border-white/10">
            <h2 className="text-sm font-bold">Pagos digitales de delivery</h2>
            <p className="mt-1 text-xs opacity-60">Avisos para Caja. El pago ya está registrado.</p>
          </div>
          {error && <p role="alert" className="px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
          {!error && notificaciones.length === 0 && (
            <p className="px-4 py-5 text-center text-sm opacity-60">No hay pagos pendientes de leer.</p>
          )}
          {notificaciones.length > 0 && (
            <ul className="max-h-96 divide-y divide-[#F5F5F5] overflow-y-auto dark:divide-white/10">
              {notificaciones.map((item) => (
                <li key={item.idNotificacion} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{item.metodoPago} recibido</p>
                      <p className="mt-1 text-xs opacity-70">
                        Pedido #{item.idPedido} · Venta #{item.idVenta}
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#A61E22] dark:text-[#F2C94C]">
                        {formatoMoneda.format(item.monto)}
                      </p>
                      <p className="mt-1 text-xs opacity-50">
                        {new Date(item.fechaPago).toLocaleString('es-PE')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={procesandoId === item.idNotificacion}
                      onClick={() => void marcarComoLeida(item.idNotificacion)}
                      className="shrink-0 rounded-lg bg-[#A61E22]/10 px-2.5 py-1.5 text-xs font-semibold text-[#A61E22] hover:bg-[#A61E22]/20 disabled:opacity-50 dark:text-[#F2C94C]"
                    >
                      {procesandoId === item.idNotificacion ? 'Guardando…' : 'Marcar como leído'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
