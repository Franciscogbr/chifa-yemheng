import type { CuentaMesaMozo, Pedido, PedidoLista } from '../models/pedido.js';
import { PedidoError } from '../models/pedido.js';
import { getComprobanteService } from './caja-service.js';
import type { ComprobanteData } from './caja-service.js';
import type { ComboPedidoAdd, DetalleAdd, PedidoAbrir, PedidoQuery } from '../schemas/pedido.js';
import {
  agregarComboDeCliente as repoAgregarCombo,
  agregarDetalle as repoAgregar,
  agregarDetalleDeCliente as repoAgregarDetalleDeCliente,
  anularPedido as repoAnular,
  abrirPedidoReservaMozo as repoAbrirPedidoReservaMozo,
  auditar,
  cambiarPreparacion as repoCambiarPrep,
  cancelarAperturaMesaVacia as repoCancelarAperturaMesaVacia,
  cerrarMesaCuentasPagadas as repoCerrarMesaCuentasPagadas,
  idEstadoMesaPorNombre,
  listarPedidos as repoListar,
  listarPedidosCocina,
  listarReservasEsperandoMozo as repoListarReservasEsperandoMozo,
  obtenerEstadoMesa,
  obtenerPedido as repoObtener,
  abrirPedido as repoAbrir,
  pedidosAbiertosPorMesa,
  pedirCuentaMesa,
  listarParticipantesPedido,
  listarCuentasMesaMozo as repoListarCuentasMesaMozo,
  solicitarCuentaParticipanteMozo as repoSolicitarCuentaParticipanteMozo,
  registrarEntregaMozo,
  recalcularPedido as repoRecalcular,
} from '../repositories/pedidos-repository.js';

export function listarService(q: PedidoQuery): Promise<PedidoLista> {
  return repoListar(q);
}

export function reservasEsperandoMozoService() {
  return repoListarReservasEsperandoMozo();
}

export async function abrirPedidoReservaMozoService(
  reservaId: number,
  usuarioId: number,
  logeo: string,
  pc: string,
): Promise<Pedido> {
  const result = await repoAbrirPedidoReservaMozo(reservaId, usuarioId, logeo, pc);
  await auditar(usuarioId, 'ABRIR_PEDIDO_RESERVA', result.id, `Reserva ${reservaId} · Pedido ${result.numero}`);
  const pedido = await repoObtener(result.id);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  return pedido;
}

/** Pedidos activos con detalle para cocina (KDS), con envoltorio paginado (spec). */
export async function cocinaService(): Promise<PedidoLista> {
  const data = await listarPedidosCocina();
  return { data, page: 1, limit: data.length || 100, total: data.length };
}

export async function obtenerService(id: number): Promise<Pedido> {
  const p = await repoObtener(id);
  if (!p) {
    throw new PedidoError('NOT_FOUND');
  }
  return p;
}

export async function abrirService(
  input: PedidoAbrir,
  idUsuario: number,
  logeo: string,
  pc = '',
): Promise<Pedido> {
  const result = await repoAbrir(
    input.tipo,
    idUsuario,
    input.mesa ?? null,
    input.cliente ?? null,
    input.empleado ?? null,
    input.comensales ?? 1,
    input.obs ?? '',
    'PRESENCIAL',
    input.nombresCuentas ?? [],
    logeo,
    pc,
  );
  await auditar(idUsuario, 'ABRIR_PEDIDO', result.id, `Pedido ${result.numero}`);
  const pedido = await repoObtener(result.id);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  return pedido;
}

export async function agregarDetalleService(
  pedidoId: number,
  input: DetalleAdd,
  idUsuario: number,
  _logeo: string,
  _pc = '',
  roles: string[] = [],
): Promise<Pedido> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.facturado === 'S' || pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  if (roles.includes('MOZO') && pedido.canalOrigen !== 'PRESENCIAL') {
    throw new PedidoError('MOZO_PEDIDO_DIGITAL');
  }
  const participantes = input.cliente !== undefined || pedido.modoPagoMesa === 'POR_CONSUMO'
    ? await listarParticipantesPedido(pedidoId)
    : [];
  if (input.cliente !== undefined && !participantes.some((participante) => participante.clienteId === input.cliente)) {
    throw new PedidoError('NO_PARTICIPANTE');
  }
  if (pedido.modoPagoMesa === 'POR_CONSUMO' && input.cliente === undefined) {
    throw new PedidoError('COMBO_CLIENTE_REQUERIDO');
  }
  if (input.cliente !== undefined) {
    await repoAgregarDetalleDeCliente(
      pedidoId,
      input.producto,
      input.cantidad,
      input.nota ?? '',
      input.descuento ?? 0,
      input.cliente,
    );
  } else {
    await repoAgregar(pedidoId, input.producto, input.cantidad, input.nota ?? '', input.descuento ?? 0);
  }
  await repoRecalcular(pedidoId);
  await auditar(idUsuario, 'AGREGAR_DETALLE', pedidoId, `Producto ${input.producto} x${input.cantidad}`);
  const updated = await repoObtener(pedidoId);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function agregarComboService(
  pedidoId: number,
  input: ComboPedidoAdd,
  idUsuario: number,
): Promise<Pedido> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  if (pedido.facturado === 'S') throw new PedidoError('PEDIDO_FACTURADO');
  if (pedido.anulado === 'S') throw new PedidoError('PEDIDO_ANULADO');
  if (pedido.canalOrigen !== 'PRESENCIAL' || pedido.mesaId === null) {
    throw new PedidoError('MOZO_PEDIDO_DIGITAL');
  }

  const participantes = await listarParticipantesPedido(pedidoId);
  const clienteId = input.cliente ?? null;
  if (clienteId === null && pedido.modoPagoMesa === 'POR_CONSUMO') {
    throw new PedidoError('COMBO_CLIENTE_REQUERIDO');
  }
  if (clienteId !== null && !participantes.some((participante) => participante.clienteId === clienteId)) {
    throw new PedidoError('NO_PARTICIPANTE');
  }

  await repoAgregarCombo(pedidoId, clienteId, input.combo, input.cantidad, input.nota ?? '');
  await auditar(idUsuario, 'AGREGAR_COMBO_MOZO', pedidoId, `Combo ${input.combo} x${input.cantidad}`);
  const updated = await repoObtener(pedidoId);
  if (!updated) throw new PedidoError('NOT_FOUND');
  return updated;
}

export async function entregasPendientesMozoService(): Promise<Pedido[]> {
  const pedidos = await listarPedidosCocina();
  return pedidos
    .filter((pedido) => pedido.mesaId !== null)
    .map((pedido) => ({
      ...pedido,
      detalles: pedido.detalles?.filter(
        (detalle) =>
          detalle.estadoRegistro === 'A' &&
          detalle.estadoPreparacion === 'L' &&
          detalle.fechaEntregaMozo === null,
      ),
    }))
    .filter((pedido) => (pedido.detalles?.length ?? 0) > 0);
}

export async function confirmarEntregaMozoService(
  pedidoId: number,
  detalleId: number,
  usuarioId: number,
): Promise<void> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.mesaId === null || pedido.facturado === 'S' || pedido.anulado === 'S') {
    throw new PedidoError('ENTREGA_NO_DISPONIBLE');
  }
  const detalle = pedido.detalles?.find((item) => item.id === detalleId);
  if (
    !detalle ||
    detalle.estadoRegistro !== 'A' ||
    detalle.estadoPreparacion !== 'L' ||
    detalle.fechaEntregaMozo !== null
  ) {
    throw new PedidoError('ENTREGA_NO_DISPONIBLE');
  }
  await registrarEntregaMozo(pedidoId, detalleId, usuarioId);
  await auditar(usuarioId, 'ENTREGAR_PLATO', detalleId, `Pedido ${pedido.numero}, producto ${detalle.productoId}`);
}

export async function recalcularService(pedidoId: number, roles: string[] = []): Promise<Pedido> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (roles.includes('MOZO') && pedido.canalOrigen !== 'PRESENCIAL') {
    throw new PedidoError('MOZO_PEDIDO_DIGITAL');
  }
  await repoRecalcular(pedidoId);
  const updated = await repoObtener(pedidoId);
  if (!updated) {
    throw new PedidoError('NOT_FOUND');
  }
  return updated;
}

export async function pedirCuentaStaffService(
  pedidoId: number,
  idUsuario: number,
  logeo: string,
  pc = '',
  roles: string[] = [],
): Promise<{ ok: true; pedidoId: number; estado: string }> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.mesaId === null) {
    throw new PedidoError('VALIDATION_ERROR');
  }
  if (pedido.facturado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  if (pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_ANULADO');
  }
  if (roles.includes('MOZO') && pedido.canalOrigen !== 'PRESENCIAL') {
    throw new PedidoError('MOZO_PEDIDO_DIGITAL');
  }
  const estadoMesa = await obtenerEstadoMesa(pedido.mesaId);
  if (estadoMesa.descripcion === 'POR COBRAR') {
    throw new PedidoError('YA_POR_COBRAR');
  }
  const idPorCobrar = await idEstadoMesaPorNombre('POR COBRAR');
  if (!idPorCobrar) {
    throw new PedidoError('VALIDATION_ERROR');
  }
  await pedirCuentaMesa(pedido.mesaId, idPorCobrar, logeo, pc);
  await auditar(idUsuario, 'PEDIR_CUENTA_STAFF', pedidoId, `Mesa ${pedido.mesaId}`);
  return { ok: true as const, pedidoId, estado: 'POR COBRAR' };
}

export async function listarCuentasMesaMozoService(pedidoId: number): Promise<CuentaMesaMozo[]> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  if (pedido.canalOrigen !== 'PRESENCIAL' || pedido.mesaId === null || pedido.modoPagoMesa !== 'POR_CONSUMO') {
    throw new PedidoError('CUENTA_NO_DISPONIBLE');
  }
  return repoListarCuentasMesaMozo(pedidoId);
}

export async function getComprobanteCuentaMozoService(
  pedidoId: number,
  cuentaId: number,
): Promise<ComprobanteData> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  if (pedido.canalOrigen !== 'PRESENCIAL' || pedido.mesaId === null || pedido.modoPagoMesa !== 'POR_CONSUMO') {
    throw new PedidoError('CUENTA_NO_DISPONIBLE');
  }

  const cuenta = (await repoListarCuentasMesaMozo(pedidoId))
    .find((item) => item.idCuenta === cuentaId);
  if (!cuenta || cuenta.estadoCuenta !== 'PAGADA' || cuenta.idVenta === null) {
    throw new PedidoError('CUENTA_NO_DISPONIBLE');
  }

  return getComprobanteService(cuenta.idVenta);
}

export async function solicitarCuentaParticipanteMozoService(
  pedidoId: number,
  cuentaId: number,
  idUsuario: number,
): Promise<void> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  if (pedido.canalOrigen !== 'PRESENCIAL' || pedido.mesaId === null || pedido.modoPagoMesa !== 'POR_CONSUMO') {
    throw new PedidoError('CUENTA_NO_DISPONIBLE');
  }
  await repoSolicitarCuentaParticipanteMozo(pedidoId, cuentaId);
  await auditar(idUsuario, 'PEDIR_CUENTA_STAFF', pedidoId, `Cuenta ${cuentaId} solicitada desde Mozo`);
}

export async function cerrarMesaCuentasPagadasService(
  pedidoId: number,
  idUsuario: number,
): Promise<void> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) throw new PedidoError('NOT_FOUND');
  if (pedido.canalOrigen !== 'PRESENCIAL' || pedido.mesaId === null || pedido.modoPagoMesa !== 'POR_CONSUMO') {
    throw new PedidoError('CIERRE_MESA_NO_DISPONIBLE');
  }
  await repoCerrarMesaCuentasPagadas(pedidoId, idUsuario);
  await auditar(idUsuario, 'CERRAR_MESA', pedidoId, 'Todas las cuentas individuales pagadas');
}

export async function anularService(
  pedidoId: number,
  idUsuario: number,
  motivo: string,
  _pc = '',
  roles: string[] = [],
): Promise<void> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.facturado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  if (pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_ANULADO');
  }
  if (roles.includes('MOZO') && pedido.canalOrigen !== 'PRESENCIAL') {
    throw new PedidoError('MOZO_PEDIDO_DIGITAL');
  }
  await repoAnular(pedidoId, idUsuario, motivo);
  await auditar(idUsuario, 'ANULAR_PEDIDO', pedidoId, motivo);
}

export async function cancelarAperturaMesaVaciaService(
  pedidoId: number,
  idUsuario: number,
): Promise<void> {
  const pedido = await repoObtener(pedidoId);
  if (!pedido) {
    throw new PedidoError('NOT_FOUND');
  }
  if (pedido.mesaId === null || pedido.canalOrigen !== 'PRESENCIAL') {
    throw new PedidoError('CANCELACION_MESA_NO_DISPONIBLE');
  }
  if (pedido.facturado === 'S') {
    throw new PedidoError('PEDIDO_FACTURADO');
  }
  if (pedido.anulado === 'S') {
    throw new PedidoError('PEDIDO_ANULADO');
  }
  await repoCancelarAperturaMesaVacia(pedidoId, idUsuario);
  await auditar(idUsuario, 'ANULAR_PEDIDO', pedidoId, 'Cierre de mesa sin pedido');
}

export async function cambiarPreparacionService(
  detalleId: number,
  estado: string,
  idUsuario: number,
  usucre: string,
  pc = '',
): Promise<void> {
  const productosDescontados = await repoCambiarPrep(detalleId, estado, idUsuario, usucre, pc);
  if (estado === 'L') {
    await auditar(
      idUsuario,
      'DESCUENTO_STOCK',
      detalleId,
      productosDescontados.length > 0
        ? `Stock descontado: ${productosDescontados.join(', ')}`
        : 'No se generó movimiento de stock',
    );
  } else {
    await auditar(idUsuario, 'CAMBIAR_PREPARACION', detalleId, estado);
  }
}

export async function pedidosAbiertosPorMesaService(mesaId: number): Promise<Pedido[]> {
  return pedidosAbiertosPorMesa(mesaId);
}