export interface ComprobanteDeliveryInfo {
  idPedidoDelivery: number;
  direccion: string;
  distrito: string | null;
  referencia: string | null;
  telefono: string | null;
  repartidor: string | null;
  costoEnvio: number;
}

export interface ComprobanteReservaInfo {
  idReserva: number;
  fechaReserva: string;
  personas: number;
  adelanto: number;
  mesa: string | null;
}

export interface ComprobanteData {
  venta: Record<string, unknown> | null;
  pedido: Record<string, unknown> | null;
  cliente: Record<string, unknown> | null;
  cuenta: Record<string, unknown> | null;
  detalles: Record<string, unknown>[];
  comprobante: Record<string, unknown> | null;
  emisor: Record<string, unknown> | null;
  pagos: Record<string, unknown>[];
  modalidad?: 'PRESENCIAL' | 'PARA_LLEVAR' | 'RESERVA' | 'DELIVERY';
  mesa?: string | null;
  delivery?: ComprobanteDeliveryInfo | null;
  reserva?: ComprobanteReservaInfo | null;
}
