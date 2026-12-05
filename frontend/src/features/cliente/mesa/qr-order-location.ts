import { API_URL } from '../../../lib/api-url';

export interface QrOrderLocation {
  latitud: number;
  longitud: number;
  precisionMetros: number;
}

export function codigoErrorUbicacion(error: GeolocationPositionError): string {
  if (error.code === 1) return 'UBICACION_PERMISO_DENEGADO';
  if (error.code === 2) return 'UBICACION_NO_DISPONIBLE';
  return 'UBICACION_TIMEOUT';
}

export function obtenerUbicacionPedidoQr(): Promise<QrOrderLocation> {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('UBICACION_NO_DISPONIBLE'));
  }

  return new Promise((resolve, reject) => {
    let watchId: number | null = null;
    let mejorUbicacion: QrOrderLocation | null = null;
    const finalizar = (ubicacion: QrOrderLocation | null, error?: GeolocationPositionError) => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timeoutId);
      if (ubicacion) {
        resolve(ubicacion);
        return;
      }

      reject(new Error(error ? codigoErrorUbicacion(error) : 'UBICACION_TIMEOUT'));
    };
    const timeoutId = window.setTimeout(
      () => finalizar(mejorUbicacion),
      20_000,
    );

    watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const ubicacion = {
          latitud: coords.latitude,
          longitud: coords.longitude,
          precisionMetros: coords.accuracy,
        };
        if (!mejorUbicacion || ubicacion.precisionMetros < mejorUbicacion.precisionMetros) {
          mejorUbicacion = ubicacion;
        }
        if (ubicacion.precisionMetros <= 20) finalizar(ubicacion);
      },
      (error) => finalizar(error.code === 3 ? mejorUbicacion : null, error),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

export async function validarUbicacionPedidoQr(
  token: string,
  ubicacion: QrOrderLocation,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/cliente/pedidos/validar-ubicacion-qr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ubicacion }),
    });
  } catch {
    throw new Error('UBICACION_VALIDACION_FALLIDA');
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? 'UBICACION_INVALIDA');
  }
}

export async function verificarUbicacionPedidoQr(token: string): Promise<QrOrderLocation> {
  const ubicacion = await obtenerUbicacionPedidoQr();
  await validarUbicacionPedidoQr(token, ubicacion);
  return ubicacion;
}

export async function prepararEscaneoPedidoQr(token: string | null): Promise<void> {
  if (token) {
    await verificarUbicacionPedidoQr(token);
    return;
  }
  await obtenerUbicacionPedidoQr();
}
