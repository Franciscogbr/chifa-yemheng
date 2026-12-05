import type { DeliveryListaShared, DeliveryShared, PorRendirShared } from '../types/delivery';
import type {
  PedidoPendienteRendicion,
  RepartidorRendicion,
  RendicionHistorial,
  RendicionHistorialPagina,
  RendicionRegistroResultado,
  EstadoRendicion,
} from '../types/rendicion';
import { mensajeError } from '../errors';
import type { ComprobanteData } from '../types/comprobante';

import { API_URL } from '../../lib/api-url';
import {
  CLIENT_TOKEN_KEY,
  CLIENT_USER_KEY,
  STAFF_PERMISSIONS_KEY,
  STAFF_TOKEN_KEY,
  STAFF_USER_KEY,
} from '../../lib/auth-session';

const API_BASE = API_URL;

/** Cierra la sesión afectada y redirige al login correspondiente (token 401/revocado). */
function manejarSesionInvalida(esCliente: boolean): void {
  if (esCliente) {
    localStorage.removeItem(CLIENT_TOKEN_KEY);
    localStorage.removeItem(CLIENT_USER_KEY);
    sessionStorage.removeItem('chifa.cliente.modo');
    sessionStorage.removeItem('chifa.cliente.mesa.qr-validado');
    window.dispatchEvent(new Event('cliente:limpiar-sesion'));
  } else {
    localStorage.removeItem(STAFF_TOKEN_KEY);
    localStorage.removeItem(STAFF_USER_KEY);
    localStorage.removeItem(STAFF_PERMISSIONS_KEY);
  }
  const destino = esCliente ? '/cliente/login' : '/auth/login';
  if (window.location.pathname !== destino) {
    window.location.assign(`${destino}?returnTo=${encodeURIComponent(window.location.pathname)}`);
  }
}

export interface DeliveryComprobante {
  id_venta: number;
  serie: string;
  numero: string;
  total: number;
  total_pagado: number;
  f_venta: string;
  tipo_documento: string;
  metodo_pago: string | null;
  monto_pagado: number;
  cliente_documento: string | null;
  cliente_nombre: string | null;
  items: {
    idProducto: number;
    nombre: string;
    cantidad: number;
    precioUnitario: number;
    descuento: number;
    subTotal: number;
  }[];
}

export interface NotificacionPagoDigitalCaja {
  idNotificacion: number;
  idVenta: number;
  idPedido: number;
  metodoPago: string;
  monto: number;
  fechaPago: string;
}

/** Resuelve el JWT desde localStorage según el guard del endpoint (cliente vs staff/repartidor). */
function resolveToken(endpoint: string): string | null {
  return localStorage.getItem(endpoint.startsWith('/cliente') ? CLIENT_TOKEN_KEY : STAFF_TOKEN_KEY);
}

function buildQuery(params?: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== '') {
      query.set(key, String(value));
    }
  }
  return query.toString();
}

class ApiClient {
  async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const token = resolveToken(endpoint);
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    };

    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'UNKNOWN_ERROR' }));
      const codigo = String(error.error ?? '');
      if (
        response.status === 401 ||
        codigo === 'SESION_REVOCADA' ||
        codigo === 'CREDENCIALES_INVALIDAS' ||
        codigo === 'PASSWORD_CHANGE_REQUIRED'
      ) {
        manejarSesionInvalida(endpoint.startsWith('/cliente'));
      }
      const err = new Error(mensajeError(error.error || `HTTP ${response.status}`));
      Object.assign(err, error, { status: response.status });
      throw err;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return response.json();
  }

  // Auth
  login(email: string, password: string) {
    return this.request<{ token: string; user: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  logout() {
    return this.request('/auth/logout', { method: 'POST' });
  }

  // Cliente Delivery
  crearDelivery(data: {
    items: Array<{ productoId: number; cantidad: number; nota?: string }>;
    combos?: Array<{ comboId: number; cantidad: number; nota?: string }>;
    direccion: string;
    distritoId: number;
    referencia?: string;
    telefono?: string;
    latCliente?: number;
    lngCliente?: number;
  }) {
    return this.request<{ idPedidoDelivery: number; situacion: string; costoEnvio: number; costoConfirmado: boolean }>('/cliente/delivery', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  getDeliveryActivoCliente() {
    return this.request<{ idPedidoDelivery: number | null }>('/cliente/delivery');
  }

  getMisDeliveriesCliente() {
    return this.request<{
      activo: DeliveryShared | null;
      historial: DeliveryShared[];
    }>('/cliente/delivery/mis-pedidos');
  }

  sugerirCosto(distrito: number, lat?: number, lng?: number) {
    const params = new URLSearchParams({ distrito: String(distrito) });
    if (lat !== undefined && lng !== undefined) {
      params.set('lat', String(lat));
      params.set('lng', String(lng));
    }
    return this.request<{ distanciaKm: number | null; fueraRadio: boolean; dentroCobertura: boolean; costoSugerido: number }>(
      `/cliente/delivery/sugerir-costo?${params.toString()}`
    );
  }

  getCoberturaDelivery() {
    return this.request<{
      latLocal: number | null;
      lngLocal: number | null;
      direccionLocal: string | null;
      radioCoberturaKm: number | null;
    }>('/cliente/delivery/cobertura');
  }

  getDeliveryDetalle(id: number) {
    return this.request<any>(`/cliente/delivery/${id}`);
  }

  getDeliveryUbicacion(id: number) {
    return this.request<any>(`/cliente/delivery/${id}/ubicacion`);
  }

  getDeliveryComprobante(id: number) {
    return this.request<DeliveryComprobante>(`/cliente/delivery/${id}/comprobante`);
  }

  getClienteComprobante(ventaId: number) {
    return this.request<ComprobanteData>(`/cliente/pedidos/${ventaId}/comprobante`);
  }

  // Repartidor
  getMisEntregas(params?: { estado?: Array<'P' | 'R' | 'E' | 'C'>; page?: number; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.estado) query.set('estado', params.estado.join(','));
    if (params?.page !== undefined) query.set('page', String(params.page));
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    const queryString = query.toString();
    return this.request<DeliveryListaShared>(`/repartidor/entregas${queryString ? `?${queryString}` : ''}`);
  }

  getMiEntrega(id: number) {
    return this.request<DeliveryShared>(`/repartidor/entregas/${id}`);
  }

  iniciarRuta(id: number) {
    return this.request<DeliveryShared>(`/repartidor/entregas/${id}/ruta`, { method: 'PATCH' });
  }

  confirmarEntrega(id: number) {
    return this.request<DeliveryShared>(`/repartidor/entregas/${id}/entregar`, { method: 'PATCH' });
  }

  registrarVentaDelivery(id: number, data: {
    monto: number;
    metodoPago: 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TARJETA' | 'TRANSFERENCIA';
    referencia?: string;
  }) {
    return this.request<{
      idVenta: number;
      idPago: number;
      montoPagado: number;
      metodoPago: string;
      estado: 'P' | 'R' | 'E' | 'C';
      montoPorCobrar: number;
    }>(`/repartidor/entregas/${id}/venta`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  registrarVentaDeliveryStaff(id: number, data: {
    monto: number;
    metodoPago: 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TARJETA' | 'TRANSFERENCIA';
    referencia?: string;
  }) {
    return this.request<{
      idVenta: number;
      idPago: number;
      montoPagado: number;
      metodoPago: string;
      estado: 'P' | 'R' | 'E' | 'C';
      montoPorCobrar: number;
    }>(`/delivery/seguimiento/${id}/venta`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  actualizarUbicacion(id: number, lat: number, lng: number) {
    return this.request<{ ok: boolean }>(`/repartidor/entregas/${id}/ubicacion`, {
      method: 'POST',
      body: JSON.stringify({ lat, lng }),
    });
  }

  getPorRendir() {
    return this.request<PorRendirShared[]>('/repartidor/por-rendir');
  }

  registrarPushToken(token: string, platform: 'web' | 'android' | 'ios') {
    return this.request<{ ok: boolean }>('/repartidor/entregas/token', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    });
  }

  eliminarPushToken(token: string) {
    return this.request<{ ok: boolean }>('/repartidor/entregas/token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
    });
  }

  // Staff Seguimiento
  listarDelivery(filtros?: { page?: number; limit?: number; estado?: string }) {
    const query = buildQuery({
      page: filtros?.page ?? 1,
      limit: filtros?.limit ?? 20,
      estado: filtros?.estado,
    });
    return this.request<any>(`/delivery?${query}`);
  }

  getSeguimiento(params?: { estado?: string; repartidorId?: number; page?: number; limit?: number }) {
    const query = buildQuery(params);
    return this.request<any>(`/delivery/seguimiento${query ? `?${query}` : ''}`);
  }

  getDeliverySeguimiento(id: number) {
    return this.request<any>(`/delivery/seguimiento/${id}`);
  }

  iniciarRutaStaff(id: number) {
    return this.request<any>(`/delivery/seguimiento/${id}/ruta`, { method: 'PATCH' });
  }

  confirmarEntregaStaff(id: number) {
    return this.request<any>(`/delivery/seguimiento/${id}/entregar`, { method: 'PATCH' });
  }

  anularDelivery(id: number, motivo: string) {
    return this.request<any>(`/delivery/seguimiento/${id}/anular`, {
      method: 'PATCH',
      body: JSON.stringify({ motivo }),
    });
  }

  getUbicacionSeguimiento(id: number) {
    return this.request<any>(`/delivery/seguimiento/${id}/ubicacion`);
  }

  // Rendiciones
  getRepartidoresRendicion() {
    return this.request<RepartidorRendicion[]>('/rendiciones/repartidores');
  }

  getPendientesRendicion(repartidorId: number) {
    return this.request<PedidoPendienteRendicion[]>(
      `/rendiciones/pendientes?repartidorId=${encodeURIComponent(String(repartidorId))}`,
    );
  }

  registrarRendicion(data: { repartidorId: number; pedidoIds: number[]; montoEntregado: number; observaciones?: string }) {
    return this.request<RendicionRegistroResultado>('/rendiciones', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  marcarNoRendido(data: { repartidorId: number; pedidoDeliveryIds: number[]; motivo?: string }) {
    return this.request<{ marcados: number }>('/rendiciones/no-rendido', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  getRendiciones(filters?: {
    repartidorId?: number;
    estado?: EstadoRendicion;
    desde?: string;
    hasta?: string;
    page?: number;
    limit?: number;
  }) {
    const query = buildQuery(filters);
    return this.request<RendicionHistorialPagina>(`/rendiciones${query ? `?${query}` : ''}`);
  }

  validarRendicion(id: number) {
    return this.request<{ ok: boolean }>(`/rendiciones/${id}/validar`, { method: 'PATCH' });
  }

  observarRendicion(id: number, motivo: string) {
    return this.request<{ ok: boolean }>(`/rendiciones/${id}/observar`, {
      method: 'PATCH',
      body: JSON.stringify({ motivo }),
    });
  }

  getRendicionPdf(id: number) {
    return this.request<RendicionHistorial>(`/rendiciones/${id}/pdf`);
  }

  // Maestros
  getProductos(params?: { estado?: boolean; disponible?: boolean; carta?: boolean; tipo?: 'P' | 'B' | 'I'; page?: number; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.estado !== undefined) query.set('estado', params.estado ? 'A' : 'I');
    if (params?.disponible !== undefined) query.set('disponible', params.disponible ? 'S' : 'N');
    if (params?.carta !== undefined) query.set('carta', params.carta ? 'S' : 'N');
    if (params?.tipo !== undefined) query.set('tipo', params.tipo);
    if (params?.page !== undefined) query.set('page', String(params.page));
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    return this.request<{ data: any[] }>(`/productos?${query.toString()}`).then(r => r.data);
  }

  getCategorias() {
    return this.request<{ data: any[] }>(`/categorias`).then(r => r.data);
  }

  getDepartamentos() {
    return this.request<any[]>(`/maestros/departamentos`);
  }

  getProvincias(departamento?: number) {
    const query = departamento === undefined ? '' : `?departamento=${departamento}`;
    return this.request<any[]>(`/maestros/provincias${query}`);
  }

  getDistritos(provincia?: number) {
    const query = provincia === undefined ? '' : `?provincia=${provincia}`;
    return this.request<any[]>(`/maestros/distritos${query}`);
  }

  // Delivery Staff
  getDeliveries(params?: { page?: number; limit?: number; estado?: string; fechaDesde?: string; fechaHasta?: string }) {
    const query = buildQuery(params);
    return this.request<any>(`/delivery${query ? `?${query}` : ''}`);
  }

  getRepartidoresDisponibles() {
    return this.request<{ data: Array<{ id: number; nombre: string }> }>('/delivery/repartidores-disponibles');
  }

  asignarRepartidorDelivery(deliveryId: number, repartidorId: number) {
    return this.request<any>(`/delivery/${deliveryId}/asignar`, {
      method: 'PATCH',
      body: JSON.stringify({ repartidorId }),
    });
  }

  getDelivery(id: number) {
    return this.request<any>(`/delivery/${id}`);
  }

  getRepartidores() {
    return this.request<{ id: number; nombre: string; email: string }[]>(
      '/seguridad/usuarios?tipo=DELIVERY'
    ).then((r) => (Array.isArray(r) ? r : (r as any).data ?? []));
  }

  asignarRepartidor(deliveryId: number, repartidorId: number, costoEnvio?: number) {
    return this.request<any>(`/delivery/${deliveryId}/asignar`, {
      method: 'PATCH',
      body: JSON.stringify({ repartidorId, ...(costoEnvio !== undefined ? { costoEnvio } : {}) }),
    });
  }

  revisarSolicitudDelivery(deliveryId: number, decision: 'ACEPTAR' | 'RECHAZAR') {
    return this.request<{ id: number; estadoSolicitud: 'A' | 'R' }>(`/delivery/${deliveryId}/solicitud`, {
      method: 'PATCH',
      body: JSON.stringify({ decision }),
    });
  }
  getNotificacionesPagoDigitalCaja() {
    return this.request<NotificacionPagoDigitalCaja[]>('/caja/notificaciones/pagos-digitales');
  }

  marcarNotificacionPagoDigitalCajaLeida(id: number) {
    return this.request<void>(`/caja/notificaciones/pagos-digitales/${id}/leida`, {
      method: 'PATCH',
    });
  }
}

export const api = new ApiClient();
