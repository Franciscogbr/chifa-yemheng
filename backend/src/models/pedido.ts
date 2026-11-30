/** Tipos del módulo pedidos (pedido/detalle_pedido/estado_pedido/tipo_pedido). */
export type EstadoPedido = 'A' | 'I';
export type CanalPedido = 'QR' | 'WEB' | 'PRESENCIAL';
export type ModoPagoMesa = 'CUENTA_UNICA' | 'POR_CONSUMO';

export interface Pedido {
  id: number;
  numero: string;
  clienteId: number | null;
  mesaId: number | null;
  mesaNumero: string | null;
  tipoId: number;
  tipo: string;
  canalOrigen: CanalPedido;
  modoPagoMesa: ModoPagoMesa;
  estadoId: number;
  estado: string;
  usuarioId: number;
  empleadoId: number | null;
  fecha: string;
  fechaCierre: string | null;
  comensales: number;
  subtotal: number;
  descuento: number;
  servicio: number;
  igv: number;
  total: number;
  facturado: 'S' | 'N';
  anulado: 'S' | 'N';
  motivoAnulacion: string | null;
  observacion: string | null;
  estadoRegistro: EstadoPedido;
  /** Situación del delivery asociado, null cuando el pedido no tiene delivery. */
  deliverySituacion?: 'P' | 'R' | 'E' | 'C' | null;
  detalles?: DetallePedido[];
  combos?: PedidoComboLinea[];
  participantes?: ParticipantePedido[];
}

export interface PedidoComboLinea {
  id: number;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subTotal: number;
  clienteId?: number | null;
  cuentaId?: number | null;
  cuentaClienteId?: number | null;
}

export interface DetallePedido {
  id: number;
  pedidoId: number;
  productoId: number;
  producto: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  subTotal: number;
  notaCocina: string | null;
  estadoPreparacion: 'P' | 'L' | 'A';
  esCortesia: 'S' | 'N';
  fechaSolicitud: string;
  fechaAtencion: string | null;
  fechaEntregaMozo: string | null;
  clienteId: number | null;
  estadoRegistro: EstadoPedido;
  pedidoComboId?: number | null;
  cuentaId?: number | null;
  cuentaClienteId?: number | null;
  comboId?: number | null;
  nombreComboSnapshot?: string | null;
  comboNumeroUnidad?: number | null;
  comboImagenUrl?: string | null;
}

export interface PedidoLista {
  data: Pedido[];
  page: number;
  limit: number;
  total: number;
}

export type PedidoErrorCode =
  | 'YA_EXISTE'
  | 'NOT_FOUND'
  | 'TIPO_INVALIDO'
  | 'MESA_OCUPADA'
  | 'MESA_CON_PEDIDO'
  | 'CANCELACION_MESA_NO_DISPONIBLE'
  | 'CIERRE_MESA_NO_DISPONIBLE'
  | 'CUENTA_NO_SOLICITADA'
  | 'CUENTA_NO_DISPONIBLE'
  | 'CAPACIDAD_INSUFICIENTE'
  | 'COMENSALES_INVALIDOS'
  | 'RESERVA_REQUIERE_ID'
  | 'PEDIDO_FACTURADO'
  | 'PEDIDO_ANULADO'
  | 'PRODUCTO_NO_DISPONIBLE'
  | 'NO_PARTICIPANTE'
  | 'NO_ES_ORGANIZADOR'
  | 'NO_COMANDA_ACTIVA'
  | 'MESA_POR_COBRAR'
  | 'YA_POR_COBRAR'
  | 'NO_CAJA_ABIERTA'
  | 'PLATOS_PENDIENTES'
  | 'PARTICIPANTE_RETIRADO'
  | 'TIENE_CONSUMO'
  | 'MOZO_PEDIDO_DIGITAL'
  | 'ENTREGA_NO_DISPONIBLE'
  | 'RESERVA_NO_ESPERA_MOZO'
  | 'RESERVA_NO_ATENDIDA'
  | 'RESERVA_NOT_FOUND'
  | 'STOCK_INSUFICIENTE'
  | 'INSUMO_INVALIDO'
  | 'RECETA_NO_CONFIGURADA'
  | 'RESERVA_MESA_NO_COINCIDE'
  | 'RESERVA_CONTINUAR_NO_DISPONIBLE'
  | 'RESERVA_COMANDA_NO_DISPONIBLE'
  | 'RESERVA_CANAL_YA_ELEGIDO'
  | 'VALIDATION_ERROR'
  | 'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES'
  | 'MODO_PAGO_BLOQUEADO'
  | 'SIN_CUENTA'
  | 'COMBO_CANTIDAD_INVALIDA'
  | 'COMBO_NO_ENCONTRADO'
  | 'COMBO_INACTIVO'
  | 'COMBO_NO_INICIADO'
  | 'COMBO_FINALIZADO'
  | 'COMBO_SIN_COMPONENTES'
  | 'COMBO_COMPONENTE_NO_DISPONIBLE'
  | 'RESERVA_STOCK_CERRADA'
  | 'COMBO_CLIENTE_REQUERIDO'
  | 'ASIGNACION_INVALIDA'
  | 'ASIGNACION_DUPLICADA'
  | 'ASIGNACION_INCOMPLETA'
  | 'CONSUMO_NO_ENCONTRADO'
  | 'CONSUMO_YA_COBRADO';

export interface ParticipantePedido {
  clienteId: number;
  nombre: string;
  esOrganizador: boolean;
  consumoEstimado?: number;
  esComensalTemporal?: boolean;
  presente?: boolean;
  cuentaSolicitada?: boolean;
  pedidoFinalizado?: boolean;
  cuentaPagada?: boolean;
  idVenta?: number | null;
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

export class PedidoError extends Error {
  readonly code: PedidoErrorCode;

  constructor(code: PedidoErrorCode) {
    super(code);
    this.code = code;
  }
}
