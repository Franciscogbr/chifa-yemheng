const PEDIDO_MESA_PREFIX = 'chifa.cliente.pedido-mesa.';
const VISITA_PAGADA_PREFIX = 'chifa.cliente.visita-pagada.';
const MESA_QR_PREFIX = 'chifa.cliente.mesa.qr.';
export const VISITA_PAGADA_EVENT = 'chifa:visita-pagada-change';

export interface VisitaSesion {
  clienteId: number;
  mesaId: string;
  pedidoId: number | null;
  ventaId: number | null;
  montoPagado: number;
  estado: 'ACTIVA' | 'PAGADA';
  cuentaSolicitada: boolean;
  pedidoFinalizado?: boolean;
  mesaQr?: string;
}

export type VisitaPagadaSesion = VisitaSesion;

type DatosVisitaSesion = Omit<VisitaSesion, 'estado' | 'cuentaSolicitada'> &
  Partial<Pick<VisitaSesion, 'estado' | 'cuentaSolicitada'>>;

export function pedidoMesaSessionKey(clienteId: number, mesaId: string): string {
  return `${PEDIDO_MESA_PREFIX}${clienteId}.${mesaId}`;
}

function mesaQrSessionKey(clienteId: number, mesaId: string): string {
  return `${MESA_QR_PREFIX}${clienteId}.${mesaId}`;
}

export function guardarQrMesa(clienteId: number, mesaId: string, mesaQr: string): void {
  sessionStorage.setItem(mesaQrSessionKey(clienteId, mesaId), mesaQr);
}

export function leerQrMesa(clienteId: number, mesaId: string): string | null {
  const qrSesion = sessionStorage.getItem(mesaQrSessionKey(clienteId, mesaId));
  if (qrSesion) return qrSesion;

  const visita = leerVisitaSesion(clienteId);
  return visita?.mesaId === mesaId ? visita.mesaQr ?? null : null;
}

export function guardarPedidoMesa(clienteId: number, mesaId: string, pedidoId: number): void {
  if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) return;
  const key = pedidoMesaSessionKey(clienteId, mesaId);
  sessionStorage.setItem(key, String(pedidoId));
  localStorage.setItem(key, String(pedidoId));
}

export function guardarVisitaSesion(visita: DatosVisitaSesion): void {
  localStorage.setItem(
    `${VISITA_PAGADA_PREFIX}${visita.clienteId}`,
    JSON.stringify({
      ...visita,
      estado: visita.estado ?? (visita.ventaId !== null || visita.montoPagado > 0 ? 'PAGADA' : 'ACTIVA'),
      cuentaSolicitada: visita.cuentaSolicitada ?? false,
    }),
  );
  window.dispatchEvent(new Event(VISITA_PAGADA_EVENT));
}

export function guardarVisitaPagada(visita: DatosVisitaSesion): void {
  guardarVisitaSesion({ ...visita, estado: 'PAGADA' });
}

export function leerVisitaSesion(clienteId: number): VisitaSesion | null {
  const key = `${VISITA_PAGADA_PREFIX}${clienteId}`;
  const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
  if (!raw) return null;

  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return null;
    }

    const record = value as Record<string, unknown>;
    const mesaId = record['mesaId'];
    const pedidoId = record['pedidoId'];
    const ventaId = record['ventaId'];
    const montoPagado = record['montoPagado'];
    const mesaQr = record['mesaQr'];
    const estado = record['estado'];
    const cuentaSolicitada = record['cuentaSolicitada'];
    const pedidoFinalizado = record['pedidoFinalizado'];
    if (
      (typeof pedidoId !== 'number' && pedidoId !== null) ||
      (typeof pedidoId === 'number' &&
        (!Number.isSafeInteger(pedidoId) || pedidoId <= 0))
    ) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return null;
    }
    if (
      (typeof ventaId !== 'number' && ventaId !== null) ||
      (typeof ventaId === 'number' &&
        (!Number.isSafeInteger(ventaId) || ventaId <= 0))
    ) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return null;
    }
    if (
      record['clienteId'] !== clienteId ||
      typeof mesaId !== 'string' ||
      typeof montoPagado !== 'number' ||
      !Number.isFinite(montoPagado) ||
      (estado !== undefined && estado !== 'ACTIVA' && estado !== 'PAGADA') ||
      (cuentaSolicitada !== undefined && typeof cuentaSolicitada !== 'boolean') ||
      (pedidoFinalizado !== undefined && typeof pedidoFinalizado !== 'boolean') ||
      (mesaQr !== undefined && typeof mesaQr !== 'string')
    ) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return null;
    }

    return {
      clienteId,
      mesaId,
      pedidoId,
      ventaId,
      montoPagado,
      estado: estado === 'ACTIVA' || estado === 'PAGADA'
        ? estado
        : 'PAGADA',
      cuentaSolicitada: cuentaSolicitada === true,
      ...(pedidoFinalizado === true ? { pedidoFinalizado: true } : {}),
      ...(typeof mesaQr === 'string' ? { mesaQr } : {}),
    };
  } catch {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
    return null;
  }
}

export function leerVisitaPagada(clienteId: number): VisitaPagadaSesion | null {
  const visita = leerVisitaSesion(clienteId);
  return visita?.estado === 'PAGADA' ? visita : null;
}

export function limpiarVisitaSesion(clienteId?: number): void {
  const pedidoPrefix = clienteId == null
    ? PEDIDO_MESA_PREFIX
    : `${PEDIDO_MESA_PREFIX}${clienteId}.`;
  const mesaQrPrefix = clienteId == null
    ? MESA_QR_PREFIX
    : `${MESA_QR_PREFIX}${clienteId}.`;
  const visitaKey = clienteId == null ? null : `${VISITA_PAGADA_PREFIX}${clienteId}`;

  for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
    const key = sessionStorage.key(index);
    if (
      key &&
      (key.startsWith(pedidoPrefix) || key.startsWith(mesaQrPrefix))
    ) {
      sessionStorage.removeItem(key);
    }
  }
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key && key.startsWith(pedidoPrefix)) {
      localStorage.removeItem(key);
    }
  }
  const eliminarVisitasPagadas = (storage: Storage) => {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && (visitaKey ? key === visitaKey : key.startsWith(VISITA_PAGADA_PREFIX))) {
        storage.removeItem(key);
      }
    }
  };
  eliminarVisitasPagadas(localStorage);
  eliminarVisitasPagadas(sessionStorage);
  window.dispatchEvent(new Event(VISITA_PAGADA_EVENT));
}
