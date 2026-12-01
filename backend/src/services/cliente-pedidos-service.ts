import type { ModoPagoMesa, Pedido, ParticipantePedido } from '../models/pedido.js';
import { PedidoError } from '../models/pedido.js';
import type { DetalleAdd, PedidoAbrir } from '../schemas/pedido.js';
import {
  agregarDetalleDeCliente as repoAgregarDeCliente,
  agregarComboDeCliente as repoAgregarComboDeCliente,
  auditar,
  obtenerPedido as repoObtener,
  abrirOUnirseComandaQR,
  abrirComandaReservaCliente,
  unirseComandaReservaQr,
  pedidosAbiertosPorMesa,
  elegirCanalReservaClientePorMesa,
  elegirCanalReservaCliente,
  obtenerAtencionReservaCliente,
  recalcularPedido as repoRecalcular,
  obtenerEstadoMesa as repoEstadoMesa,
  clienteParticipa,
  presenciaParticipante,
  participanteTieneConsumo,
  pedirCuentaParticipante,
  retirarParticipanteMesa,
  finalizarPedidoParticipante,
  saldoParticipante, type CuentaParticipanteSaldo,
  registrarParticipanteMesa,
  listarParticipantesPedido,
  configurarModoPagoMesa,
  actualizarModoPagoMesa,
} from '../repositories/pedidos-repository.js';
import { distribuirConsumoPedido } from '../utils/pedido-consumo.js';
import {
  clienteTieneCuentaVentaService,
  comprobantesClienteService,
  getComprobanteService,
  hayCajaAbiertaService,
  listarComprobantesMesaClienteService,
  type ComprobanteData,
} from './caja-service.js';
import type { ReservaAtencionCliente } from '../schemas/pedido.js';

const AUTOSERVICIO_USER_ID = 1;

export interface PedidoClienteDetalle extends Pedido {
  estadoComandaDerivado: string;
  mesaEstado: string | null;
}

export interface ComandaActivaCliente {
  id: number;
  numero: string;
  mesaId: number;
  estado: string;
  estadoComandaDerivado: string;
  total: number;
  cantidadDetalles: number;
  mesaEstado: string | null;
  modoPagoMesa: ModoPagoMesa;
  esOrganizador: boolean;
  participantes: (ParticipantePedido & { consumoEstimado: number })[];
}

export async function elegirAtencionClienteService(
  input: ReservaAtencionCliente,
  clienteId: number,
): Promise<{ reservaId: number | null; canal: ReservaAtencionCliente['canal'] }> {
  if (input.reservaId != null) {
    const seleccion = await elegirCanalReservaCliente(
      input.reservaId,
      input.mesaId,
      clienteId,
      input.canal,
    );
    return { reservaId: seleccion.reservaId, canal: input.canal };
  }
  const reservaId = await elegirCanalReservaClientePorMesa(input.mesaId, clienteId, input.canal);
  if (input.canal === 'MOZO' && reservaId === null) {
    throw new PedidoError('RESERVA_NO_ESPERA_MOZO');
  }
  return { reservaId, canal: input.canal };
}

export async function estadoAtencionReservaClienteService(
  reservaId: number,
  clienteId: number,
) {
  const atencion = await obtenerAtencionReservaCliente(reservaId, clienteId);
  if (!atencion) throw new PedidoError('NOT_FOUND');
  return atencion;
}

export async function unirseComandaReservaQrService(mesaId: number, clienteId: number) {
  return unirseComandaReservaQr(mesaId, clienteId);
}

/** BR-INF-047/048: estado de la comanda derivado de sus ítems. */
function derivarEstadoComanda(pedido: Pedido): string {
  if (pedido.anulado === 'S') {
    return 'ANULADO';
  }
  if (pedido.facturado === 'S') {
    return 'FACTURADO';
  }
  const activos = (pedido.detalles ?? []).filter(
    (d) => d.estadoRegistro === 'A' && d.estadoPreparacion !== 'A',
  );
  if (activos.length === 0) {
    return pedido.estado;
  }
  if (activos.every((d) => d.estadoPreparacion === 'L')) {
    return 'SERVIDO';
  }
  if (activos.some((d) => d.estadoPreparacion === 'L')) {
    return 'EN PREPARACION';
  }
  return pedido.estado;
}

/** El cliente o un participante QR del pedido (BR-EST-013) puede verlo. */
async function validarParticipacion(pedido: Pedido, clienteId: number): Promise<void> {
  if (pedido.clienteId === clienteId) {
    return;
  }
  const participa = await clienteParticipa(pedido.id, clienteId);
  if (!participa) {
    throw new PedidoError('NO_PARTICIPANTE');
  }
}

export async function abrirClienteService(
  input: PedidoAbrir,
  clienteId: number,
  _pc = '',
): Promise<Pedido> {
  if (input.mesa == null && input.reservaId == null) {
    throw new PedidoError('TIPO_INVALIDO');
  }
  let result: { id: number; numero: string; esNuevo: boolean };
  if (input.reservaId != null) {
    result = await abrirComandaReservaCliente({
      tipo: input.tipo,
      usuario: AUTOSERVICIO_USER_ID,
      reserva: input.reservaId,
      cliente: clienteId,
      obs: input.obs ?? '',
    });
  } else {
    if (input.mesa == null) {
      throw new PedidoError('TIPO_INVALIDO');
    }
    result = await abrirOUnirseComandaQR({
        tipo: input.tipo,
        usuario: AUTOSERVICIO_USER_ID,
        mesa: input.mesa,
        cliente: clienteId,
        comensales: input.comensales ?? 1,
        obs: input.obs ?? '',
      });
  }
  const pedido = await repoObtener(result.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.facturado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  if (pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_ANULADO');
  }
  if (input.mesa != null && pedido.mesaId !== input.mesa) {
    throw new PedidoError('RESERVA_MESA_NO_COINCIDE');
  }
  if (input.reservaId != null) {
    await registrarParticipanteMesa(result.id, clienteId);
  }
  await auditar(
    AUTOSERVICIO_USER_ID,
    result.esNuevo ? 'ABRIR_PEDIDO_CLIENTE' : 'UNIRSE_COMANDA_CLIENTE',
    result.id,
    `Pedido ${result.numero} (cliente ${clienteId})`,
  );
  if (input.reservaId == null) {
    return pedido;
  }
  const updated = await repoObtener(result.id);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function agregarDetalleClienteService(
  pedidoId: number,
  input: DetalleAdd,
  clienteId: number,
  _pc = '',
): Promise<Pedido> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.facturado === 'S' || pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  // BR-RES-029: una mesa POR COBRAR no admite nuevos productos (el SP no lo valida).
  if (pedido.mesaId != null) {
    const mesa = await repoEstadoMesa(pedido.mesaId);
    if (mesa.descripcion === 'POR COBRAR') {
      throw new PedidoError('MESA_POR_COBRAR');
    }
  }
  if (pedido.mesaId != null) {
    await registrarParticipanteMesa(pedidoId, clienteId);
  }
  await repoAgregarDeCliente(
    pedidoId,
    input.producto,
    input.cantidad,
    input.nota ?? '',
    input.descuento ?? 0,
    clienteId,
  );
  await repoRecalcular(pedidoId);
  await auditar(AUTOSERVICIO_USER_ID, 'AGREGAR_DETALLE_CLIENTE', pedidoId, `Producto ${input.producto} x${input.cantidad} (cliente ${clienteId})`);
  const updated = await repoObtener(pedidoId);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function recalcularClienteService(pedidoId: number, clienteId: number): Promise<Pedido> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  await validarParticipacion(pedido, clienteId);
  await repoRecalcular(pedidoId);
  const updated = await repoObtener(pedidoId);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function pedidosAbiertosPorMesaService(mesaId: number): Promise<Pedido[]> {
  return pedidosAbiertosPorMesa(mesaId);
}

export interface DetalleTandaInput {
  producto: number;
  cantidad: number;
  nota?: string;
  descuento?: number;
}

export interface TandaInput {
  mesa?: number;
  reservaId?: number;
  comensales?: number;
  obs?: string;
  detalles: DetalleTandaInput[];
}

export interface ComboTandaInput {
  mesa?: number;
  reservaId?: number;
  combo: number;
  cantidad: number;
  nota?: string;
}

export async function abrirPedidoComboTandaService(
  input: ComboTandaInput,
  clienteId: number,
): Promise<{ pedido: Pedido; pedidoComboId: number; totalCombo: number }> {
  if (input.mesa == null && input.reservaId == null) {
    throw new PedidoError('TIPO_INVALIDO');
  }

  let result: { id: number; numero: string; esNuevo: boolean };
  if (input.reservaId != null) {
    result = await abrirComandaReservaCliente({
      tipo: 1,
      usuario: AUTOSERVICIO_USER_ID,
      reserva: input.reservaId,
      cliente: clienteId,
      obs: '',
    });
  } else {
    if (input.mesa == null) {
      throw new PedidoError('TIPO_INVALIDO');
    }
    result = await abrirOUnirseComandaQR({
      tipo: 1,
      usuario: AUTOSERVICIO_USER_ID,
      mesa: input.mesa,
      cliente: clienteId,
      comensales: 1,
      obs: '',
    });
  }

  const comboResult = await repoAgregarComboDeCliente(
    result.id,
    clienteId,
    input.combo,
    input.cantidad,
    input.nota ?? '',
  );
  await auditar(
    AUTOSERVICIO_USER_ID,
    'AGREGAR_COMBO_TANDA',
    result.id,
    `Combo ${input.combo} x${input.cantidad} (cliente ${clienteId})`,
  );

  const pedido = await repoObtener(result.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  return {
    pedido,
    pedidoComboId: comboResult.pedidoComboId,
    totalCombo: comboResult.totalCombo,
  };
}

export async function abrirPedidoTandaService(
  input: TandaInput,
  clienteId: number,
): Promise<Pedido> {
  if (input.mesa == null && input.reservaId == null) {
    throw new PedidoError('TIPO_INVALIDO');
  }
  if (input.detalles.length === 0) {
    throw new PedidoError('TIPO_INVALIDO');
  }
  // Abrir o unirse a la comanda QR (una sola operación)
  let result: { id: number; numero: string; esNuevo: boolean };
  if (input.reservaId != null) {
    result = await abrirComandaReservaCliente({
      tipo: 1,
      usuario: AUTOSERVICIO_USER_ID,
      reserva: input.reservaId,
      cliente: clienteId,
      obs: input.obs ?? '',
    });
  } else {
    if (input.mesa == null) {
      throw new PedidoError('TIPO_INVALIDO');
    }
    result = await abrirOUnirseComandaQR({
      tipo: 1,
      usuario: AUTOSERVICIO_USER_ID,
      mesa: input.mesa,
      cliente: clienteId,
      comensales: input.comensales ?? 1,
      obs: input.obs ?? '',
    });
  }
  if (input.reservaId != null && !result.esNuevo) {
    const pedidoExistente = await repoObtener(result.id);
    if (!pedidoExistente) {
      throw new PedidoError('NOT_FOUND');
    }
    if (pedidoExistente.facturado === 'S') {
      throw new PedidoError('PEDIDO_FACTURADO');
    }
    if (pedidoExistente.anulado === 'S') {
      throw new PedidoError('PEDIDO_ANULADO');
    }
  }
  await auditar(
    AUTOSERVICIO_USER_ID,
    'ABRIR_PEDIDO_TANDA',
    result.id,
    `Pedido ${result.numero} (cliente ${clienteId}, ${input.detalles.length} platos)`,
  );
  // Agregar cada detalle al pedido (una operación por plato, dentro de la misma comanda)
  for (const d of input.detalles) {
    await repoAgregarDeCliente(
      result.id,
      d.producto,
      d.cantidad,
      d.nota ?? '',
      d.descuento ?? 0,
      clienteId,
    );
  }
  await repoRecalcular(result.id);
  await auditar(AUTOSERVICIO_USER_ID, 'AGREGAR_TANDA_DETALLES', result.id, `${input.detalles.length} detalles`);
  const updated = await repoObtener(result.id);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function detalleClienteService(
  pedidoId: number,
  clienteId: number,
): Promise<PedidoClienteDetalle> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  await validarParticipacion(pedido, clienteId);
  const mesaEstado = pedido.mesaId == null
    ? null
    : (await repoEstadoMesa(pedido.mesaId)).descripcion;
  const esConsumoPropio = (clienteDelConsumo: number | null | undefined) =>
    clienteDelConsumo === clienteId ||
    (clienteDelConsumo == null && pedido.clienteId === clienteId);
  const detalles = (pedido.detalles ?? []).filter((detalle) => esConsumoPropio(detalle.clienteId));
  const combos = (pedido.combos ?? []).filter((combo) => esConsumoPropio(combo.clienteId));
  const totalPropio = detalles
    .filter((detalle) => detalle.pedidoComboId == null)
    .reduce((total, detalle) => total + detalle.subTotal, 0) +
    combos.reduce((total, combo) => total + combo.subTotal, 0);
  const pedidoPropio = { ...pedido, detalles, combos, total: totalPropio };
  return {
    ...pedidoPropio,
    estadoComandaDerivado: derivarEstadoComanda(pedidoPropio),
    mesaEstado,
  };
}

export async function comandaActivaClienteService(
  mesaId: number,
  clienteId: number,
  pedidoId?: number,
): Promise<ComandaActivaCliente | null> {
  const abiertos = await pedidosAbiertosPorMesa(mesaId);
  const activo = pedidoId == null
    ? abiertos[0]
    : abiertos.find((pedidoAbierto) => pedidoAbierto.id === pedidoId);
  if (!activo) {
    return null;
  }
  const pedido = await repoObtener(activo.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.mesaId !== mesaId) {
    throw new PedidoError('NOT_FOUND');
  }
  const mesa = await repoEstadoMesa(mesaId);
  const participantesPrevios = await listarParticipantesPedido(pedido.id);
  const participantePrevio = participantesPrevios.find(
    (participante) => participante.clienteId === clienteId,
  );
  const membresiaExistente = participantePrevio != null;
  if (!membresiaExistente && mesa.descripcion === 'POR COBRAR') {
    throw new PedidoError('MESA_POR_COBRAR');
  }
  const membresia = participantePrevio?.presente === false
    ? { esOrganizador: participantePrevio.esOrganizador }
    : await registrarParticipanteMesa(pedido.id, clienteId);
  const participantes = participantePrevio?.presente === false
    ? participantesPrevios
    : await listarParticipantesPedido(pedido.id);
  const participantesConImportes = distribuirConsumoPedido(pedido, participantes);
  // Once participant accounts are enabled, keep them enabled for this order.
  const modoCalculado =
    pedido.modoPagoMesa === 'POR_CONSUMO' || participantes.length > 1
      ? 'POR_CONSUMO'
      : 'CUENTA_UNICA';
  if (pedido.modoPagoMesa !== modoCalculado) {
    await actualizarModoPagoMesa(pedido.id, modoCalculado);
  }
  return {
    id: pedido.id,
    numero: pedido.numero,
    mesaId: pedido.mesaId ?? mesaId,
    estado: pedido.estado,
    estadoComandaDerivado: derivarEstadoComanda(pedido),
    total: pedido.total,
    cantidadDetalles: (pedido.detalles ?? []).filter((d) => d.estadoRegistro === 'A').length,
    mesaEstado: mesa.descripcion,
    modoPagoMesa: modoCalculado,
    esOrganizador: membresia.esOrganizador,
    participantes: participantesConImportes,
  };
}

export async function configurarModoPagoClienteService(
  pedidoId: number,
  clienteId: number,
  _modo: ModoPagoMesa,
): Promise<{ pedidoId: number; modoPagoMesa: ModoPagoMesa }> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  const participantes = await listarParticipantesPedido(pedido.id);
  const modoCalculado =
    pedido.modoPagoMesa === 'POR_CONSUMO' || participantes.length > 1
      ? 'POR_CONSUMO'
      : 'CUENTA_UNICA';
  const nuevoModo = await configurarModoPagoMesa(pedidoId, clienteId, modoCalculado);
  return { pedidoId, modoPagoMesa: nuevoModo };
}

/** S3/S2: la vista "Mi cuenta" del participante: solo lo suyo. */
export async function miCuentaClienteService(
  pedidoId: number,
  clienteId: number,
): Promise<{
  pedido: { id: number; mesaId: number | null; modoPagoMesa: ModoPagoMesa; mesaLiquidada: boolean };
  presente: boolean;
  cuenta: CuentaParticipanteSaldo | null;
  sinConsumo?: true;
}> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  // Validar permiso de ese cliente sobre el pedido sin traer datos ajenos.
  if (pedido.clienteId !== clienteId) {
    await validarParticipacion(pedido, clienteId);
  }
  const presente = await presenciaParticipante(pedidoId, clienteId);
  const cuenta = await saldoParticipante(pedidoId, clienteId);
  if (!cuenta) {
    const tieneConsumoPropio = await participanteTieneConsumo(pedidoId, clienteId);
    if (!tieneConsumoPropio) {
      return {
        pedido: {
          id: pedido.id,
          mesaId: pedido.mesaId,
          modoPagoMesa: pedido.modoPagoMesa,
          mesaLiquidada: false,
        },
        presente,
        cuenta: null,
        sinConsumo: true,
      };
    }
    throw new PedidoError('SIN_CUENTA');
  }
  return {
    pedido: {
      id: pedido.id,
      mesaId: pedido.mesaId,
      modoPagoMesa: pedido.modoPagoMesa,
      mesaLiquidada: false,
    },
    presente,
    cuenta,
  };
}

export async function pedirCuentaClienteService(mesaId: number, clienteId: number): Promise<{
  ok: boolean;
  pedidoId: number;
  estado: string;
}> {
  const abiertos = await pedidosAbiertosPorMesa(mesaId);
  const activo = abiertos[0];
  if (!activo) {
    throw new PedidoError('NO_COMANDA_ACTIVA');
  }
  const pedido = await repoObtener(activo.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  await validarParticipacion(pedido, clienteId);
  if (!(await hayCajaAbiertaService())) {
    throw new PedidoError('NO_CAJA_ABIERTA');
  }
  await pedirCuentaParticipante(pedido.id, clienteId);
  await auditar(
    AUTOSERVICIO_USER_ID,
    'PEDIR_CUENTA_PARTICIPANTE',
    pedido.id,
    `Mesa ${mesaId}, cuenta individual (cliente ${clienteId})`,
  );
  return { ok: true, pedidoId: pedido.id, estado: 'POR COBRAR' };
}

export async function finalizarPedidoClienteService(mesaId: number, clienteId: number): Promise<{
  ok: boolean;
  pedidoId: number;
  pedidoFinalizado: true;
}> {
  const abiertos = await pedidosAbiertosPorMesa(mesaId);
  const activo = abiertos[0];
  if (!activo) {
    throw new PedidoError('NO_COMANDA_ACTIVA');
  }
  const pedido = await repoObtener(activo.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  await validarParticipacion(pedido, clienteId);
  await finalizarPedidoParticipante(pedido.id, clienteId);
  await auditar(
    AUTOSERVICIO_USER_ID,
    'FINALIZAR_PEDIDO_PARTICIPANTE',
    pedido.id,
    `Mesa ${mesaId}, participante ${clienteId} terminó de pedir`,
  );
  return { ok: true, pedidoId: pedido.id, pedidoFinalizado: true };
}

export async function retirarseMesaClienteService(mesaId: number, clienteId: number): Promise<{
  ok: boolean;
  pedidoId: number;
  participanteRetirado: true;
}> {
  const abiertos = await pedidosAbiertosPorMesa(mesaId);
  if (abiertos.length === 0) {
    throw new PedidoError('NO_COMANDA_ACTIVA');
  }
  let pedidoParticipante: Pedido | null = null;
  for (const activo of abiertos) {
    if (await clienteParticipa(activo.id, clienteId)) {
      pedidoParticipante = activo;
      break;
    }
  }
  if (!pedidoParticipante) {
    throw new PedidoError('NO_PARTICIPANTE');
  }
  const pedido = await repoObtener(pedidoParticipante.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  await retirarParticipanteMesa(pedido.id, clienteId);
  await auditar(
    AUTOSERVICIO_USER_ID,
    'RETIRAR_PARTICIPANTE_MESA',
    pedido.id,
    `Mesa ${mesaId}, participante ${clienteId} se retiró sin consumo`,
  );
  return { ok: true, pedidoId: pedido.id, participanteRetirado: true };
}

export async function hayCajaAbiertaClienteService(): Promise<boolean> {
  return hayCajaAbiertaService();
}

export async function getClienteComprobanteService(ventaId: number, clienteId: number): Promise<ComprobanteData> {
  const comprobante = await getComprobanteService(ventaId);
  if (!comprobante.venta) {
    throw new PedidoError('NOT_FOUND');
  }
  if (
    Number(comprobante.venta.id_cliente) !== clienteId &&
    !(await clienteTieneCuentaVentaService(ventaId, clienteId))
  ) {
    throw new PedidoError('NO_PARTICIPANTE');
  }
  return comprobante;
}

export async function comprobanteMesaClienteService(
  clienteId: number,
  mesaId: number,
  pedidoId?: number,
): Promise<{
  idVenta: number;
  total: number;
  comprobantes: Awaited<ReturnType<typeof listarComprobantesMesaClienteService>>;
} | null> {
  if (pedidoId == null) {
    return null;
  }
  const pedido = await repoObtener(pedidoId);
  if (!pedido || pedido.mesaId !== mesaId) {
    throw new PedidoError('NOT_FOUND');
  }
  await validarParticipacion(pedido, clienteId);
  const comprobantes = await listarComprobantesMesaClienteService(clienteId, pedidoId);
  const comprobanteReciente = comprobantes[0];
  if (!comprobanteReciente) return null;
  return {
    idVenta: comprobanteReciente.idVenta,
    total: comprobanteReciente.total,
    comprobantes,
  };
}

export function historialComprasClienteService(
  clienteId: number,
  offset: number,
  limit: number,
) {
  return comprobantesClienteService(clienteId, offset, limit);
}