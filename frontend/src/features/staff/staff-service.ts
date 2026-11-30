import { leerToken } from '../auth/login/auth-service';

import { API_URL } from '../../lib/api-url';
import type { ComprobanteData } from '../../shared/types/comprobante';
export type { ComprobanteData } from '../../shared/types/comprobante';

const BASE = API_URL;

function headers(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${leerToken() ?? ''}`,
  };
}

async function lanzar<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'NETWORK_ERROR');
  }
  return (await res.json()) as T;
}

/* ------------------------------- Tipos ------------------------------- */

export type EstadoPreparacion = 'P' | 'L' | 'A';

export interface TicketLinea {
  id: number;
  clienteId?: number | null;
  cuentaId?: number | null;
  cuentaClienteId?: number | null;
  producto: string;
  cantidad: number;
  precioUnitario: number;
  subTotal: number;
  descuento: number;
  notaCocina: string | null;
  estadoPreparacion: EstadoPreparacion;
  fechaSolicitud: string | null;
  fechaAtencion: string | null;
  fechaEntregaMozo: string | null;
  estadoRegistro?: 'A' | 'I';
  pedidoComboId?: number | null;
  comboId?: number | null;
  nombreComboSnapshot?: string | null;
  comboNumeroUnidad?: number | null;
}

export interface TicketCombo {
  id: number;
  clienteId?: number | null;
  cuentaId?: number | null;
  cuentaClienteId?: number | null;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subTotal: number;
}

export type CanalOrigenPedido = 'QR' | 'WEB' | 'PRESENCIAL';

export interface Ticket {
  id: number;
  numero: string;
  clienteId?: number | null;
  mesaId: number | null;
  mesaNumero: string | null;
  canalOrigen: CanalOrigenPedido;
  estado: string;
  fecha: string | null;
  comensales: number;
  total: number;
  modoPagoMesa: 'CUENTA_UNICA' | 'POR_CONSUMO';
  participantes?: {
    clienteId: number;
    nombre: string;
    esOrganizador: boolean;
    consumoEstimado: number;
    esComensalTemporal?: boolean;
    presente?: boolean;
    cuentaSolicitada?: boolean;
    pedidoFinalizado?: boolean;
    cuentaPagada?: boolean;
    idVenta?: number | null;
  }[];
  anulado: 'S' | 'N';
  facturado: 'S' | 'N';
  detalles: TicketLinea[];
  combos?: TicketCombo[];
}

export interface ComboMozo {
  id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  imagenUrl: string | null;
  componentes: { idProducto: number; producto: string; cantidad: number }[];
}

export interface CuentaMesaMozo {
  idCuenta: number;
  clienteId: number;
  nombre: string;
  estadoCuenta: 'ABIERTA' | 'PAGADA';
  solicitudCuenta: string | null;
  saldoPendiente: number;
  montoPagado: number;
  idVenta: number | null;
  serieComprobante: string | null;
  numeroComprobante: string | null;
  items: {
    id: number;
    nombre: string;
    cantidad: number;
    subtotal: number;
    estadoPreparacion: string;
    combo: boolean;
  }[];
}

export interface ReservaEsperandoMozo {
  reservaId: number;
  cliente: string;
  mesaId: number;
  mesa: string;
  fecha: string;
  hora: string;
  comensales: number;
  llegada: string;
}

export interface CajaInfo {
  id: number;
  nombre: string;
  aperturada: 'S' | 'N';
  montoBase: number;
  turnoId: number | null;
  montoSistema: number | null;
  cierrePendiente: boolean;
  netoPorMedio: { medio: string; total: number }[];
}

export interface MetodoPagoInfo {
  id: number;
  nombre: string;
  afectaEfectivo: boolean;
  requiereReferencia: boolean;
}

export interface CajaMaestros {
  cajas: CajaInfo[];
  metodosPago: MetodoPagoInfo[];
  conceptos: ConceptoCajaInfo[];
}

export interface ConceptoCajaInfo {
  id: number;
  nombre: string;
  tipoMovimiento: string;
  afectaEfectivo: boolean;
}

export interface CobroResult {
  idVenta: number;
  serie: string;
  numero: string;
  total: number;
  vuelto: number;
}

export interface CobroParticipanteResult {
  idCuenta: number;
  idVenta: number;
  serie: string;
  numero: string;
  total: number;
  vuelto: number;
  mesaLiquidada: boolean;
}

export interface CierrePendiente {
  id: number;
  cajaId: number;
  cajaNombre: string;
  cajero: string;
  fechaSolicitud: string;
  montoSistema: number;
  montoDeclarado: number;
  diferencia: number;
  observacion: string | null;
}

export interface HistorialTurno {
  id: number;
  cajaNombre: string;
  cajero: string;
  usuarioCierre: string | null;
  numeroTurno: string;
  fApertura: string;
  fCierre: string | null;
  montoInicial: number;
  montoSistema: number;
  montoDeclarado: number;
  diferencia: number;
  resultado: 'CUADRADO' | 'SOBRANTE' | 'FALTANTE' | null;
  observacion: string | null;
  situacion: 'A' | 'C';
}

/* ------------------------------- Cocina ------------------------------- */

export function listarPedidosCocina(): Promise<Ticket[]> {
  return fetch(`${BASE}/pedidos/cocina`, { headers: headers() })
    .then(lanzar<{ data: Ticket[] }>)
    .then((r) => r.data);
}

export function cambiarPreparacion(
  pedidoId: number,
  detalleId: number,
  estado: EstadoPreparacion,
): Promise<{ ok: true }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/detalles/${detalleId}/preparacion`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ estado }),
  }).then(lanzar<{ ok: true }>);
}

/* -------------------------------- Mozo -------------------------------- */

export function listarPedidoPorMesa(mesaId: number): Promise<Ticket[]> {
  return fetch(`${BASE}/pedidos?mesa=${mesaId}&limit=20`, { headers: headers() })
    .then(lanzar<{ data: Ticket[] }>)
    .then((r) => r.data);
}

export function listarReservasEsperandoMozo(): Promise<ReservaEsperandoMozo[]> {
  return fetch(`${BASE}/pedidos/mozo/reservas-pendientes`, { headers: headers() })
    .then(lanzar<ReservaEsperandoMozo[]>);
}

export function abrirPedidoReservaMozo(reservaId: number): Promise<Ticket> {
  return fetch(`${BASE}/pedidos/mozo/reservas/${reservaId}/abrir`, {
    method: 'POST',
    headers: headers(),
  }).then(lanzar<Ticket>);
}

export function agregarLinea(
  pedidoId: number,
  productoId: number,
  cantidad: number,
  nota: string,
  clienteId?: number,
): Promise<Ticket> {
  return fetch(`${BASE}/pedidos/${pedidoId}/detalles`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ producto: productoId, cantidad, nota, ...(clienteId ? { cliente: clienteId } : {}) }),
  }).then(lanzar<Ticket>);
}

export function listarCombosMozo(): Promise<ComboMozo[]> {
  return fetch(`${BASE}/combos/activos`, { headers: headers() }).then(lanzar<ComboMozo[]>);
}

export function agregarComboPedido(
  pedidoId: number,
  combo: number,
  cantidad: number,
  nota: string,
  clienteId?: number,
): Promise<Ticket> {
  return fetch(`${BASE}/pedidos/${pedidoId}/combos`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ combo, cantidad, nota, ...(clienteId ? { cliente: clienteId } : {}) }),
  }).then(lanzar<Ticket>);
}

export function abrirPedidoMesa(
  mesaId: number,
  obs = '',
  nombresCuentas: string[] = [],
): Promise<Ticket> {
  return fetch(`${BASE}/pedidos`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ tipo: 1, mesa: mesaId, obs, nombresCuentas }),
  }).then(lanzar<Ticket>);
}

export function pedirCuenta(pedidoId: number): Promise<{ ok: true; pedidoId: number; estado: string }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/pedir-cuenta`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({}),
  }).then(lanzar<{ ok: true; pedidoId: number; estado: string }>);
}

export function listarCuentasMesaMozo(pedidoId: number): Promise<CuentaMesaMozo[]> {
  return fetch(`${BASE}/pedidos/${pedidoId}/cuentas`, { headers: headers() })
    .then(lanzar<CuentaMesaMozo[]>);
}

export function solicitarCuentaParticipante(pedidoId: number, cuentaId: number): Promise<{ ok: true }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/cuentas/${cuentaId}/solicitar`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({}),
  }).then(lanzar<{ ok: true }>);
}

export function cerrarMesaCuentasPagadas(pedidoId: number): Promise<{ ok: true }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/cerrar-mesa-cuentas-pagadas`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({}),
  }).then(lanzar<{ ok: true }>);
}

export function cancelarAperturaMesaVacia(pedidoId: number): Promise<{ ok: true }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/cancelar-apertura-mesa-vacia`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({}),
  }).then(lanzar<{ ok: true }>);
}

export function listarEntregasMozo(): Promise<Ticket[]> {
  return fetch(`${BASE}/pedidos/mozo/entregas`, { headers: headers() }).then(lanzar<Ticket[]>);
}

export function confirmarEntregaMozo(pedidoId: number, detalleId: number): Promise<{ ok: true }> {
  return fetch(`${BASE}/pedidos/${pedidoId}/detalles/${detalleId}/entrega`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({}),
  }).then(lanzar<{ ok: true }>);
}

/* -------------------------------- Caja -------------------------------- */

export function listarCajaMaestros(): Promise<CajaMaestros> {
  return fetch(`${BASE}/caja/maestros`, { headers: headers() }).then(lanzar<CajaMaestros>);
}

export function listarCajaPendientes(): Promise<Ticket[]> {
  return fetch(`${BASE}/caja/pendientes`, { headers: headers() }).then(lanzar<Ticket[]>);
}

export function finalizarPedidoCaja(
  pedidoId: number,
  clienteId?: number,
): Promise<{ pedidoId: number; finalizados: number }> {
  return fetch(`${BASE}/caja/pedidos/finalizar`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      pedidoId,
      ...(clienteId == null ? {} : { clienteId }),
    }),
  }).then(lanzar<{ pedidoId: number; finalizados: number }>);
}

export function asignarConsumosCaja(input: {
  pedidoId: number;
  asignaciones: {
    clienteId: number | null;
    detalleUnidades: { id: number; cantidad: number }[];
    comboIds: number[];
  }[];
}): Promise<{ pedidoId: number }> {
  return fetch(`${BASE}/caja/pedidos/asignar-consumos`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<{ pedidoId: number }>);
}

export function aperturarCaja(cajaId: number, montoInicial: number, observacion = ''): Promise<{ id: number; mensaje: string }> {
  return fetch(`${BASE}/caja/turno`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ cajaId, montoInicial, observacion }),
  }).then(lanzar<{ id: number; mensaje: string }>);
}

export function registrarCobro(input: {
  pedidoId: number;
  cajaId: number;
  tipoDocumento: string;
  clienteId: number | null;
  empresa?: { razonSocial: string; direccion: string; ruc: string };
  pagos: {
    metodoPagoId: number;
    monto: number;
    montoRecibido: number | null;
    referencia: string;
    banco: string;
    clienteId: number | null;
  }[];
  aportes?: { clienteId: number; monto: number; referencia: string }[];
}): Promise<CobroResult> {
  return fetch(`${BASE}/caja/cobro`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<CobroResult>);
}

export function registrarCobroParticipante(input: {
  pedidoId: number;
  clienteId: number;
  cajaId: number;
  tipoDocumento: '03' | '01';
  participanteNombre: string;
  empresa?: {
    ruc: string;
    razonSocial: string;
    direccionFiscal: string;
  };
  pagos: {
    metodoPagoId: number;
    monto: number;
    montoRecibido: number | null;
    referencia: string;
    banco: string;
  }[];
}): Promise<CobroParticipanteResult> {
  return fetch(`${BASE}/caja/cobro-participante`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<CobroParticipanteResult>);
}

export function registrarMovimientoCaja(input: {
  cajaId: number;
  conceptoId: number;
  metodoPagoId: number;
  monto: number;
  descripcion: string;
  referencia: string;
  banco: string;
}): Promise<{ movimientoId: number }> {
  return fetch(`${BASE}/caja/movimientos`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<{ movimientoId: number }>);
}

  export function listarCierresPendientes(): Promise<CierrePendiente[]> {
    return fetch(`${BASE}/caja/cierres/pendientes`, { headers: headers() }).then(lanzar<CierrePendiente[]>);
  }

  export function solicitarCierreCaja(input: {
    cajaId: number;
    montoDeclarado: number;
    observacion: string;
  }): Promise<{ aperturaId: number; sistema: number; declarado: number; diferencia: number; resultado: string }> {
    return fetch(`${BASE}/caja/turno/cierre`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(input),
    }).then(lanzar<{ aperturaId: number; sistema: number; declarado: number; diferencia: number; resultado: string }>);
  }

  export function confirmarCierreCaja(aperturaId: number): Promise<{ sistema: number; declarado: number; diferencia: number; resultado: string }> {
    return fetch(`${BASE}/caja/turno/cierre/confirmar`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ aperturaId }),
    }).then(lanzar<{ sistema: number; declarado: number; diferencia: number; resultado: string }>);
  }

/* ------------------------- Arqueo e incidencias (S5) ------------------------- */

export interface DenominacionInput {
  valor: number;
  cantidad: number;
  tipo: 'BILLETE' | 'MONEDA';
}

export interface ArqueoResultado {
  aperturaId: number;
  sistema: number;
  declarado: number;
  diferencia: number;
  resultado: 'CUADRADA' | 'SOBRANTE' | 'FALTANTE';
  idIncidencia: number | null;
  requiereSupervisor: boolean;
}

export interface IncidenciaCajaInfo {
  id: number;
  aperturaId: number;
  cajaId: number;
  cajeroId: number;
  diferencia: number;
  nivel: 'MEDIA' | 'CRITICA';
  estado: 'PENDIENTE' | 'EN_REVISION' | 'JUSTIFICADA' | 'CERRADA';
  motivo: string;
  resueltaPor: number | null;
  fecha: string;
}

export interface MovimientoResumenItem {
  medio: string;
  cantidad: number;
  monto: number;
  afectaEfectivo: boolean;
}

export interface MovimientoResumen {
  movimientos: MovimientoResumenItem[];
  total: number;
}

export interface MovimientoCajaTurno {
  id: number;
  fecha: string;
  tipoMovimiento: string;
  concepto: string;
  metodoPago: string;
  monto: number;
  afectaEfectivo: boolean;
  descripcion: string | null;
  documento: string | null;
  referencia: string | null;
  usuario: string;
}

export function listarMovimientosTurno(aperturaId: number): Promise<MovimientoCajaTurno[]> {
  return fetch(`${BASE}/caja/turno/${aperturaId}/movimientos`, { headers: headers() })
    .then(lanzar<MovimientoCajaTurno[]>);
}

export function verMovimientosResumen(aperturaId: number): Promise<MovimientoResumen> {
  return fetch(`${BASE}/caja/turno/${aperturaId}/movimientos-resumen`, { headers: headers() })
    .then(lanzar<MovimientoResumen>);
}

export function registrarArqueo(input: {
  cajaId: number;
  denominaciones: DenominacionInput[];
  observacion: string;
}): Promise<ArqueoResultado> {
  return fetch(`${BASE}/caja/cierre/arqueo`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<ArqueoResultado>);
}

export function historialCajaService(): Promise<HistorialTurno[]> {
  return fetch(`${BASE}/caja/cierres/cerrados`, { headers: headers() }).then(lanzar<HistorialTurno[]>);
}

export function listarIncidencias(pendientes = true): Promise<IncidenciaCajaInfo[]> {
  return fetch(`${BASE}/caja/incidencias?pendientes=${pendientes}`, { headers: headers() })
    .then(lanzar<{ data: IncidenciaCajaInfo[] }>)
    .then((r) => r.data);
}

export function resolverIncidencia(
  id: number,
  input: { estado: 'EN_REVISION' | 'JUSTIFICADA' | 'CERRADA'; comentario: string },
): Promise<{ ok: true }> {
  return fetch(`${BASE}/caja/incidencias/${id}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<{ ok: true }>);
}

export function rechazarArqueo(aperturaId: number): Promise<{ ok: true }> {
  return fetch(`${BASE}/caja/turno/cierre/rechazar`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ aperturaId }),
  }).then(lanzar<{ ok: true }>);
}

/* ------------------------- Acta Z (T15a5) ------------------------- */

export interface ActaCierreInfo {
  aperturaId: number;
  caja: string;
  numeroTurno: string | null;
  cajero: string;
  validador: string | null;
  fechaApertura: string | null;
  fechaCierre: string | null;
  saldoInicial: number;
  totalIngresos: number;
  totalEgresos: number;
  saldoTeorico: number;
  dineroContado: number;
  diferencia: number;
  resultado: 'CUADRADA' | 'SOBRANTE' | 'FALTANTE';
  situacion: 'A' | 'P' | 'C';
  observacion: string | null;
  conteo: { valor: number; tipo: string; cantidad: number }[];
  incidencia: { id: number; nivel: string; estado: string; motivo: string; comentarioResolucion: string | null } | null;
}

export function verActaCierre(aperturaId: number): Promise<ActaCierreInfo> {
  return fetch(`${BASE}/caja/turno/${aperturaId}/acta`, { headers: headers() })
    .then(lanzar<ActaCierreInfo>);
}

/* ------------------------- T16: Mi cuenta del cliente ------------------------- */

export interface MiCuentaInfo {
  pedido: {
    id: number;
    mesaId: number | null;
    modoPagoMesa: 'CUENTA_UNICA' | 'POR_CONSUMO';
    mesaLiquidada: boolean;
  };
  cuenta: {
    idCuenta: number;
    estadoCuenta: 'ABIERTA' | 'PAGADA';
    saldoPendiente: number;
    montoPagado: number;
    platos: {
      id: number;
      producto: string;
      cantidad: number;
      precioUnitario: number;
      subTotal: number;
      estadoPreparacion: string;
    }[];
  };
}

export function miCuentaClienteService(pedidoId: number): Promise<MiCuentaInfo> {
  return fetch(`${BASE}/cliente/pedidos/${pedidoId}/mi-cuenta`, { headers: headers() })
    .then(lanzar<MiCuentaInfo>);
}

/* ------------------------- Comprobante (T17) ------------------------- */

export interface ComprobanteHistorialItem {
  idVenta: number;
  fecha: string;
  tipoDocumento: '01' | '03';
  serie: string;
  numero: string;
  total: number;
  anulada: boolean;
}

export interface ComprobanteHistorialPagina {
  data: ComprobanteHistorialItem[];
  total: number;
  offset: number;
  limit: number;
}

export function listarComprobantesCajaTurno(
  aperturaId: number,
  offset: number,
  limit: number,
): Promise<ComprobanteHistorialPagina> {
  return fetch(`${BASE}/caja/turno/${aperturaId}/comprobantes?offset=${offset}&limit=${limit}`, { headers: headers() })
    .then(lanzar<ComprobanteHistorialPagina>);
}

export function listarComprobantesCajaDia(
  cajaId: number,
  fecha: string,
  offset = 0,
  limit = 100,
): Promise<ComprobanteHistorialPagina> {
  const params = new URLSearchParams({ fecha, offset: String(offset), limit: String(limit) });
  return fetch(`${BASE}/caja/comprobantes-dia/${cajaId}?${params}`, { headers: headers() })
    .then(lanzar<ComprobanteHistorialPagina>);
}

export function verComprobante(ventaId: number): Promise<ComprobanteData> {
  return fetch(`${BASE}/caja/comprobante/${ventaId}`, { headers: headers() })
    .then(lanzar<ComprobanteData>);
}

export function verComprobanteReporte(ventaId: number): Promise<ComprobanteData> {
  return fetch(`${BASE}/reportes/comprobantes/${ventaId}`, { headers: headers() })
    .then(lanzar<ComprobanteData>);
}
