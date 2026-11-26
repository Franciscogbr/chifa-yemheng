import { useState, useEffect } from 'react';
import { Bike, MapPin, UsersRound } from 'lucide-react';
import { api } from '@/shared/services/api-client';
import { Button } from '@/shared/ui/Button';
import { useToast } from '@/shared/ui/use-toast';

interface Repartidor {
  id: number;
  nombre: string;
}

interface AsignarRepartidorModalProps {
  abierto: boolean;
  delivery: { id: number; pedidoId: number; direccion: string; costo: number } | null;
  onCerrar: () => void;
  onExito: () => void;
}

export function AsignarRepartidorModal({ abierto, delivery, onCerrar, onExito }: AsignarRepartidorModalProps) {
  const { toast } = useToast();
  const [repartidores, setRepartidores] = useState<Repartidor[]>([]);
  const [repartidorId, setRepartidorId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const cargarRepartidores = async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const resultado = await api.getRepartidoresDisponibles();
      setRepartidores(resultado.data);
    } catch (error) {
      console.error('Error cargando repartidores:', error);
      setErrorCarga('No se pudo cargar la lista de repartidores. Intenta nuevamente.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (!abierto || !delivery) return;
    setRepartidorId(null);
    void cargarRepartidores();
  }, [abierto, delivery?.id]);

  const handleAsignar = async () => {
    if (!delivery || repartidorId === null) return;
    setLoading(true);
    try {
      await api.asignarRepartidorDelivery(delivery.id, repartidorId);
      toast({
        title: 'Repartidor designado',
        description: 'El pedido queda asignado; el repartidor iniciará la ruta cuando recoja el pedido.',
        variant: 'success',
      });
      onExito();
      onCerrar();
    } catch (error) {
      toast({
        title: 'No se pudo designar al repartidor',
        description: error instanceof Error ? error.message : 'Intenta nuevamente.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  if (!abierto || !delivery) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
      <section role="dialog" aria-modal="true" aria-labelledby="delivery-assign-title" className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Bike size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="delivery-assign-title" className="m-0 text-lg font-bold text-slate-900">Designar repartidor</h2>
            <p className="mt-1 text-sm text-slate-500">Pedido #{delivery.pedidoId}</p>
          </div>
          <Button variant="ghost" onClick={onCerrar} disabled={loading} aria-label="Cerrar">✕</Button>
        </header>

        <div className="space-y-4 p-5">
          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <MapPin size={17} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{delivery.direccion}</span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="m-0 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <UsersRound size={17} aria-hidden="true" /> Repartidores disponibles
              </h3>
              <p className="mb-0 mt-1 text-xs text-slate-500">Selecciona quién llevará este pedido.</p>
            </div>
            {!cargando && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                {repartidores.length} disponible{repartidores.length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {cargando ? (
            <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500" role="status">
              Consultando disponibilidad…
            </div>
          ) : errorCarga ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
              {errorCarga}
              <button type="button" className="ml-2 font-semibold underline" onClick={() => void cargarRepartidores()}>
                Reintentar
              </button>
            </div>
          ) : repartidores.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
              <UsersRound size={24} className="mx-auto text-amber-700" aria-hidden="true" />
              <p className="mb-0 mt-2 text-sm font-semibold text-amber-900">No hay repartidores disponibles</p>
              <p className="mb-0 mt-1 text-xs text-amber-800">Todos tienen una entrega pendiente o en ruta.</p>
            </div>
          ) : (
            <fieldset className="m-0 max-h-72 space-y-2 overflow-y-auto border-0 p-0">
              <legend className="sr-only">Selecciona un repartidor</legend>
              {repartidores.map((repartidor) => (
                <label
                  key={repartidor.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition-colors ${
                    repartidorId === repartidor.id
                      ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-100'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="repartidor"
                    value={repartidor.id}
                    checked={repartidorId === repartidor.id}
                    onChange={() => setRepartidorId(repartidor.id)}
                    className="h-4 w-4 accent-blue-700"
                  />
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-blue-700 shadow-sm">
                    <Bike size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{repartidor.nombre}</span>
                    <span className="mt-0.5 block text-xs text-emerald-700">Disponible para asignación</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-4">
          <Button variant="secondary" onClick={onCerrar} disabled={loading}>Cancelar</Button>
          <Button
            onClick={handleAsignar}
            disabled={loading || cargando || Boolean(errorCarga) || repartidorId === null}
          >
            {loading ? 'Designando…' : 'Confirmar designación'}
          </Button>
        </footer>
      </section>
    </div>
  );
}