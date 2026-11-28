import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api-client';
import type { PedidoComboShared, PedidoItemShared } from '../types/delivery';

export type DeliverySituacion = 'P' | 'R' | 'E' | 'C';

export interface DeliveryUbicacion {
  id_pedidodelivery: number;
  id_pedido: number;
  id_distrito: number | null;
  distrito: string | null;
  direccion_entrega: string;
  referencia: string | null;
  telefono: string | null;
  costo_envio: number;
  costo_envio_confirmado: boolean;
  situacion: DeliverySituacion;
  estado_solicitud: 'P' | 'A' | 'R';
  platos_listos?: boolean;
  f_salida: string | null;
  f_entrega: string | null;
  lat_cliente: number | null;
  lng_cliente: number | null;
  lat_repartidor: number | null;
  lng_repartidor: number | null;
  f_ubicacion: string | null;
  id_repartidor: number | null;
  repartidor: string | null;
  items?: PedidoItemShared[];
  combos?: PedidoComboShared[];
  totalPedido?: number;
  montoPagado?: number;
  montoPorCobrar?: number;
  metodoPago?: string | null;
}

export type DeliveryUbicacionError = 'not-found' | 'unavailable';

/**
 * Ubicación/estado de un delivery para el cliente.
 * Actualiza el seguimiento por el endpoint autenticado del cliente.
 * No consulta directamente pedido_delivery desde el navegador.
 */
export function useDeliveryUbicacion(deliveryId: number | null, interval?: number) {
  const [ubicacion, setUbicacion] = useState<DeliveryUbicacion | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<DeliveryUbicacionError | null>(null);
  const pollingInterval = interval ?? (ubicacion?.situacion === 'R' ? 8000 : ubicacion?.situacion === 'P' ? 20000 : 0);

  const refresh = useCallback(async () => {
    if (!deliveryId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDeliveryUbicacion(deliveryId);
      if (!data || typeof data !== 'object') {
        setUbicacion(null);
        setError('not-found');
        return;
      }
      setUbicacion(data as DeliveryUbicacion);
    } catch (e) {
      console.error('Error consultando ubicación delivery:', e);
      const notFound = typeof e === 'object'
        && e !== null
        && 'error' in e
        && e.error === 'NOT_FOUND';
      setError(notFound ? 'not-found' : 'unavailable');
    } finally {
      setLoading(false);
    }
  }, [deliveryId]);

  useEffect(() => {
    if (!deliveryId) return;
    void refresh();
    if (pollingInterval <= 0) return;
    const timer = setInterval(() => void refresh(), pollingInterval);
    return () => clearInterval(timer);
  }, [deliveryId, pollingInterval, refresh]);

  return { ubicacion, loading, error, refresh };
}
