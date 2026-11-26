import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../services/supabase';

export function useReservasRefresco(cargar: () => Promise<void>, intervaloMs = 10000) {
  const [refrescando, setRefrescando] = useState(false);
  const ejecutando = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const cargarRef = useRef(cargar);

  useEffect(() => {
    cargarRef.current = cargar;
  }, [cargar]);

  const refrescar = useCallback(async () => {
    if (ejecutando.current) return;
    ejecutando.current = true;
    const ctrl = new AbortController();
    controllerRef.current = ctrl;
    setRefrescando(true);
    try {
      await cargarRef.current();
    } catch {
      // Los errores se manejan dentro de cargar(); no romper el ciclo de refresco.
    } finally {
      if (!ctrl.signal.aborted) {
        ejecutando.current = false;
        setRefrescando(false);
        controllerRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void refrescar(), intervaloMs);
    let realtimeTimer: number | null = null;
    const channel = supabase
      .channel('reservas:auto-refresh')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'reserva',
      }, () => {
        if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
        realtimeTimer = window.setTimeout(() => void refrescar(), 200);
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`No se pudo suscribir a cambios de reservas en tiempo real: ${status}`);
        }
      });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refrescar();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      if (realtimeTimer !== null) window.clearTimeout(realtimeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      controllerRef.current?.abort();
      void supabase.removeChannel(channel);
    };
  }, [refrescar, intervaloMs]);

  return { refrescando, refrescar };
}
