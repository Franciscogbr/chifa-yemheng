import { API_URL } from '../../../lib/api-url';

export interface QrOrderLocation {
  latitud: number;
  longitud: number;
  precisionMetros: number;
}

export function obtenerUbicacionPedidoQr(): Promise<QrOrderLocation> {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('UBICACION_NO_DISPONIBLE'));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitud: coords.latitude,
        longitud: coords.longitude,
        precisionMetros: coords.accuracy,
      }),
      (error) => {
        const codigo = error.code === error.PERMISSION_DENIED
          ? 'UBICACION_PERMISO_DENEGADO'
          : error.code === error.POSITION_UNAVAILABLE
            ? 'UBICACION_NO_DISPONIBLE'
            : 'UBICACION_TIMEOUT';
        reject(new Error(codigo));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

export async function verificarUbicacionPedidoQr(token: string): Promise<QrOrderLocation> {
  const ubicacion = await obtenerUbicacionPedidoQr();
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

  return ubicacion;
}
