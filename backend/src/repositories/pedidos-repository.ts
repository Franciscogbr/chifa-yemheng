import { supabase } from '../config/supabase.js';
import { PedidoError, type CuentaMesaMozo, type DetallePedido, type ModoPagoMesa, type ParticipantePedido, type Pedido, type PedidoComboLinea, type PedidoLista } from '../models/pedido.js';
import type { AtencionReservaCliente, SolicitudMozo } from '../models/reservas.js';
import type { PedidoQuery } from '../schemas/pedido.js';
import { createAudit, updateAudit } from '../utils/auditoria.js';
import { distribuirConsumoPedido } from '../utils/pedido-consumo.js';

interface DetalleRow {
  id_detallepedido: number;
  id_pedido: number;
  id_producto: number;
  cantidad: number;
  precio_unitario: number;
  descuento: number;
  sub_total: number;
  nota_cocina: string | null;
  estado_preparacion: string;
  es_cortesia: string;
  f_solicitud: string;
  f_atencion: string | null;
  f_entrega_mozo: string | null;
  id_usuario_entrega: number | null;
  id_cliente: number | null;
  id_cuenta: number | null;
  estado: string;
  id_pedido_combo: number | null;
  id_combo: number | null;
  nombre_combo_snapshot: string | null;
  combo_numero_unidad: number | null;
  producto: { n_producto: string } | null;
}

export async function registrarEntregaMozo(pedidoId: number, detalleId: number, usuarioId: number): Promise<void> {
  const fechaEntrega = new Date().toISOString();
  const { data, error } = await supabase
    .from('detalle_pedido')
    .update({
      f_entrega_mozo: fechaEntrega,
      id_usuario_entrega: usuarioId,
      usumod: 'SYSTEM',
      fecmod: fechaEntrega,
    })
    .eq('id_pedido', pedidoId)
    .eq('id_detallepedido', detalleId)
    .eq('estado_preparacion', 'S')
    .eq('estado', 'A')
    .is('f_entrega_mozo', null)
    .select('id_detallepedido')
    .maybeSingle();
  if (error) {
    throw new Error(`DB_DELIVERY_FAIL: ${error.message}`);
  }
  if (!data) {
    throw new Error('ENTREGA_NO_DISPONIBLE');
  }
}

interface PedidoRow {
  id_pedido: number;
  numero_pedido: string;
  id_cliente: number | null;
  id_mesa: number | null;
  id_tipopedido: number;
  canal_origen: 'QR' | 'WEB' | 'PRESENCIAL';
  modo_pago_mesa: ModoPagoMesa;
  id_estadopedido: number;
  id_usuario: number;
  id_empleado: number | null;
  f_pedido: string;
  f_cierre: string | null;
  n_comensales: number;
  subtotal: number;
  descuento: number;
  servicio: number;
  igv: number;
  total: number;
  facturado: string;
  anulado: string;
  motivo_anulacion: string | null;
  observacion: string | null;
  estado: string;
  tipo_pedido: { n_tipopedido: string } | null;
  estado_pedido: { descripcion: string } | null;
  mesa: { numero: string } | null;
}

const SELECT_PEDIDO =
  'id_pedido, numero_pedido, id_cliente, id_mesa, id_tipopedido, canal_origen, modo_pago_mesa, id_estadopedido, id_usuario, id_empleado, f_pedido, f_cierre, n_comensales, subtotal, descuento, servicio, igv, total, facturado, anulado, motivo_anulacion, observacion, estado, tipo_pedido(n_tipopedido), estado_pedido(descripcion), mesa(numero)';

const SELECT_DETALLE =
  'id_detallepedido, id_pedido, id_producto, cantidad, precio_unitario, descuento, sub_total, nota_cocina, estado_preparacion, es_cortesia, f_solicitud, f_atencion, f_entrega_mozo, id_usuario_entrega, id_cliente, id_cuenta, estado, id_pedido_combo, id_combo, nombre_combo_snapshot, combo_numero_unidad, producto:producto!fk_detpedido_producto(n_producto)';

const SELECT_PEDIDO_COCINA = `${SELECT_PEDIDO}, detalle_pedido(${SELECT_DETALLE})`;

function lanzarErrorComanda(error: { message: string }, fallback: string): never {
  const codigos = [
    'MESA_POR_COBRAR',
    'YA_POR_COBRAR',
    'PEDIDO_FACTURADO',
    'PEDIDO_ANULADO',
    'NO_PARTICIPANTE',
    'NO_ES_ORGANIZADOR',
    'NO_COMANDA_ACTIVA',
    'PRODUCTO_NO_DISPONIBLE',
    'STOCK_INSUFICIENTE',
    'INSUMO_INVALIDO',
    'RECETA_NO_CONFIGURADA',
    'RESERVA_STOCK_CERRADA',
    'MESA_OCUPADA',
    'MESA_CON_PEDIDO',
    'CANCELACION_MESA_NO_DISPONIBLE',
    'CIERRE_MESA_NO_DISPONIBLE',
    'CUENTA_NO_SOLICITADA',
    'CUENTA_NO_DISPONIBLE',
    'PARTICIPANTE_RETIRADO',
    'TIENE_CONSUMO',
    'PLATOS_PENDIENTES',
    'ASIGNACION_INVALIDA',
    'ASIGNACION_DUPLICADA',
    'ASIGNACION_INCOMPLETA',
    'CONSUMO_NO_ENCONTRADO',
    'CONSUMO_YA_COBRADO',
    'RESERVA_REQUIERE_ID',
    'RESERVA_NOT_FOUND',
    'RESERVA_MESA_NO_COINCIDE',
    'RESERVA_CONTINUAR_NO_DISPONIBLE',
    'RESERVA_COMANDA_NO_DISPONIBLE',
    'RESERVA_CANAL_YA_ELEGIDO',
    'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES',
    'MODO_PAGO_BLOQUEADO',
    'COMBO_CANTIDAD_INVALIDA',
    'COMBO_NO_ENCONTRADO',
    'COMBO_INACTIVO',
    'COMBO_NO_INICIADO',
    'COMBO_FINALIZADO',
    'COMBO_SIN_COMPONENTES',
    'COMBO_COMPONENTE_NO_DISPONIBLE',
    'COMBO_CLIENTE_REQUERIDO',
    'CAPACIDAD_INSUFICIENTE',
    'COMENSALES_INVALIDOS',
  ] as const;
  const codigo = codigos.find((candidate) => error.message.includes(candidate));
  if (codigo) {
    throw new PedidoError(codigo);
  }
  throw new Error(`${fallback}: ${error.message}`);
}

function mapDetalle(row: DetalleRow): DetallePedido {
  return {
    id: row.id_detallepedido,
    pedidoId: row.id_pedido,
    productoId: row.id_producto,
    producto: row.producto?.n_producto ?? '',
    cantidad: Number(row.cantidad),
    precioUnitario: Number(row.precio_unitario),
    descuento: Number(row.descuento ?? 0),
    subTotal: Number(row.sub_total ?? 0),
    notaCocina: row.nota_cocina,
    estadoPreparacion: (row.estado_preparacion ?? 'P') as DetallePedido['estadoPreparacion'],
    esCortesia: (row.es_cortesia ?? 'N') as DetallePedido['esCortesia'],
    fechaSolicitud: row.f_solicitud,
    fechaAtencion: row.f_atencion,
    fechaEntregaMozo: row.f_entrega_mozo,
    clienteId: row.id_cliente,
    cuentaId: row.id_cuenta == null ? null : Number(row.id_cuenta),
    estadoRegistro: (row.estado ?? 'A') as DetallePedido['estadoRegistro'],
    pedidoComboId: row.id_pedido_combo ?? null,
    comboId: row.id_combo ?? null,
    nombreComboSnapshot: row.nombre_combo_snapshot ?? null,
    comboNumeroUnidad: row.combo_numero_unidad ?? null,
    comboImagenUrl: null,
  };
}

function mapPedido(row: PedidoRow, detalles?: DetallePedido[]): Pedido {
  return {
    id: row.id_pedido,
    numero: row.numero_pedido,
    clienteId: row.id_cliente,
    mesaId: row.id_mesa,
    mesaNumero: row.mesa?.numero ?? null,
    tipoId: row.id_tipopedido,
    tipo: row.tipo_pedido?.n_tipopedido ?? '',
    canalOrigen: row.canal_origen ?? 'PRESENCIAL',
    modoPagoMesa: row.modo_pago_mesa ?? 'CUENTA_UNICA',
    estadoId: row.id_estadopedido,
    estado: row.estado_pedido?.descripcion ?? '',
    usuarioId: row.id_usuario,
    empleadoId: row.id_empleado,
    fecha: row.f_pedido,
    fechaCierre: row.f_cierre,
    comensales: Number(row.n_comensales ?? 1),
    subtotal: Number(row.subtotal ?? 0),
    descuento: Number(row.descuento ?? 0),
    servicio: Number(row.servicio ?? 0),
    igv: Number(row.igv ?? 0),
    total: Number(row.total ?? 0),
    facturado: (row.facturado ?? 'N') as Pedido['facturado'],
    anulado: (row.anulado ?? 'N') as Pedido['anulado'],
    motivoAnulacion: row.motivo_anulacion,
    observacion: row.observacion,
    estadoRegistro: (row.estado ?? 'A') as Pedido['estadoRegistro'],
    detalles,
  };
}

async function adjuntarDetallesYCombos(pedidos: Pedido[]): Promise<void> {
  if (pedidos.length === 0) return;
  const pedidoIds = pedidos.map((pedido) => pedido.id);
  const [detallesResult, combosResult] = await Promise.all([
    supabase
      .from('detalle_pedido')
      .select(SELECT_DETALLE)
      .in('id_pedido', pedidoIds)
      .order('f_solicitud', { ascending: true }),
    supabase
      .from('pedido_combo')
      .select('id_pedido_combo, id_pedido, id_cliente, id_cuenta, nombre_combo, cantidad, precio_unitario, subtotal')
      .in('id_pedido', pedidoIds)
      .eq('estado', 'A'),
  ]);
  if (detallesResult.error) {
    throw new Error(`DB_LIST_FAIL: ${detallesResult.error.message}`);
  }
  if (combosResult.error) {
    throw new Error(`DB_LIST_FAIL: ${combosResult.error.message}`);
  }

  const detallesPorPedido = new Map<number, DetallePedido[]>();
  for (const row of (detallesResult.data ?? []) as unknown as DetalleRow[]) {
    const detalles = detallesPorPedido.get(row.id_pedido) ?? [];
    detalles.push(mapDetalle(row));
    detallesPorPedido.set(row.id_pedido, detalles);
  }

  const combosPorPedido = new Map<number, PedidoComboLinea[]>();
  for (const row of (combosResult.data ?? []) as {
    id_pedido_combo: number;
    id_pedido: number;
    id_cliente: number | null;
    id_cuenta: number | null;
    nombre_combo: string;
    cantidad: number | string;
    precio_unitario: number | string;
    subtotal: number | string;
  }[]) {
    const combos = combosPorPedido.get(row.id_pedido) ?? [];
    combos.push({
      id: Number(row.id_pedido_combo),
      nombre: row.nombre_combo,
      cantidad: Number(row.cantidad),
      precioUnitario: Number(row.precio_unitario),
      subTotal: Number(row.subtotal),
      clienteId: row.id_cliente,
      cuentaId: row.id_cuenta == null ? null : Number(row.id_cuenta),
    });
    combosPorPedido.set(row.id_pedido, combos);
  }

  for (const pedido of pedidos) {
    pedido.detalles = detallesPorPedido.get(pedido.id) ?? [];
    pedido.combos = combosPorPedido.get(pedido.id) ?? [];
  }
}

export async function listarPedidos(q: PedidoQuery): Promise<PedidoLista> {
  const desde = (q.page - 1) * q.limit;
  const hasta = desde + q.limit - 1;

  let query = supabase
    .from('pedido')
    .select(SELECT_PEDIDO, { count: 'exact' })
    .order('f_pedido', { ascending: false })
    .order('id_pedido', { ascending: false })
    .range(desde, hasta);

  if (q.estado) {
    query = query.eq('estado_pedido.descripcion', q.estado);
  }
  if (q.mesa !== undefined) {
    query = query.eq('id_mesa', q.mesa);
  }
  if (q.fecha) {
    query = query.gte('f_pedido', `${q.fecha}T00:00:00`).lte('f_pedido', `${q.fecha}T23:59:59`);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  const rows = ((data ?? []) as unknown as PedidoRow[]).map((r) => mapPedido(r));
  const participantes = await listarParticipantesPedidos(rows.map((pedido) => pedido.id));
  for (const pedido of rows) {
    pedido.participantes = (participantes.get(pedido.id) ?? []).map((participante) => ({
      ...participante,
      consumoEstimado: participante.consumoEstimado ?? 0,
    }));
  }
  if (q.mesa !== undefined) {
    await adjuntarDetallesYCombos(rows);
  }
  await adjuntarSituacionDelivery(rows);
  return { data: rows, page: q.page, limit: q.limit, total: count ?? 0 };
}

async function adjuntarSituacionDelivery(pedidos: Pedido[]): Promise<void> {
  if (pedidos.length === 0) return;
  const { data, error } = await supabase
    .from('pedido_delivery')
    .select('id_pedido, situacion')
    .in('id_pedido', pedidos.map((pedido) => pedido.id))
    .eq('estado', 'A');
  if (error) throw new Error(`DB_DELIVERY_STATE_FAIL: ${error.message}`);

  const estados = new Map<number, Pedido['deliverySituacion']>();
  for (const row of (data ?? []) as { id_pedido: number; situacion: string }[]) {
    estados.set(Number(row.id_pedido), row.situacion as Pedido['deliverySituacion']);
  }
  for (const pedido of pedidos) {
    pedido.deliverySituacion = estados.get(pedido.id) ?? null;
  }
}

export async function obtenerPedido(id: number): Promise<Pedido | null> {
  const { data, error } = await supabase.from('pedido').select(SELECT_PEDIDO).eq('id_pedido', id).maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  const pedido = mapPedido(data as unknown as PedidoRow);
  await adjuntarSituacionDelivery([pedido]);
  pedido.participantes = (await listarParticipantesPedido(pedido.id)).map((participante) => ({
    ...participante,
    consumoEstimado: participante.consumoEstimado ?? 0,
  }));

  const { data: det, error: detError } = await supabase
    .from('detalle_pedido')
    .select(SELECT_DETALLE)
    .eq('id_pedido', id)
    .order('f_solicitud', { ascending: true });
  if (detError) {
    throw new Error(`DB_GET_FAIL: ${detError.message}`);
  }
  pedido.detalles = ((det ?? []) as unknown as DetalleRow[]).map(mapDetalle);
  const comboIds = [...new Set(pedido.detalles
    .map((detalle) => detalle.comboId)
    .filter((comboId): comboId is number => comboId !== null && comboId !== undefined))];
  if (comboIds.length > 0) {
    const { data: combos, error: comboError } = await supabase
      .from('combo')
      .select('id_combo, imagen_url')
      .in('id_combo', comboIds);
    if (comboError) {
      throw new Error(`DB_GET_FAIL: ${comboError.message}`);
    }
    const imagenes = new Map(
      (combos ?? []).map((combo) => [Number(combo.id_combo), combo.imagen_url ?? null]),
    );
    for (const detalle of pedido.detalles) {
      if (detalle.comboId != null) {
        detalle.comboImagenUrl = imagenes.get(detalle.comboId) ?? null;
      }
    }
  }
  return pedido;
}

export async function abrirPedido(
  tipo: number,
  usuario: number,
  mesa: number | null,
  cliente: number | null,
  empleado: number | null,
  comensales: number,
  obs: string,
  canalOrigen: 'QR' | 'WEB' | 'PRESENCIAL' = 'PRESENCIAL',
  nombresCuentas: string[] = [],
  logeo = 'SYSTEM',
  pc = '',
): Promise<{ id: number; numero: string }> {
  if (canalOrigen === 'PRESENCIAL' && mesa !== null) {
    const { data: mozoData, error: mozoError } = await supabase.rpc('fn_abrir_pedido_mozo', {
      p_tipo: tipo,
      p_usuario: usuario,
      p_mesa: mesa,
      p_comensales: comensales,
      p_obs: obs,
      p_nombres_comensales: nombresCuentas,
      p_logeo: logeo,
      p_pc: pc,
    });
    if (mozoError) {
      lanzarErrorComanda(mozoError, 'DB_OPEN_FAIL');
    }
    const mozoResult = (Array.isArray(mozoData) ? mozoData[0] : mozoData) as {
      o_id: number;
      o_num: string;
    } | null;
    if (!mozoResult?.o_id || !mozoResult.o_num) {
      throw new Error('DB_OPEN_FAIL: sin retorno');
    }
    return { id: Number(mozoResult.o_id), numero: mozoResult.o_num };
  }
  const { data, error } = await supabase.rpc('fn_abrir_pedido_validado', {
    p_tipo: tipo,
    p_usuario: usuario,
    p_mesa: mesa,
    p_cliente: cliente,
    p_empleado: empleado,
    p_comensales: comensales,
    p_obs: obs,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_OPEN_FAIL');
  }
  const result = (Array.isArray(data) ? data[0] : data) as { o_id: number; o_num: string } | null;
  if (!result || !result.o_id) {
    throw new Error('DB_OPEN_FAIL: sin retorno');
  }
  if (canalOrigen === 'WEB') {
    const { error: origenError } = await supabase
      .from('pedido')
      .update({ canal_origen: canalOrigen, ...updateAudit('SYSTEM', '') })
      .eq('id_pedido', result.o_id);
    if (origenError) {
      throw new Error(`DB_UPDATE_FAIL: ${origenError.message}`);
    }
  }
  return { id: result.o_id, numero: result.o_num };
}

export async function abrirOUnirseComandaQR(args: {
  tipo: number;
  usuario: number;
  mesa: number;
  cliente: number;
  comensales: number;
  obs: string;
}): Promise<{ id: number; numero: string; esNuevo: boolean }> {
  const { data, error } = await supabase.rpc('fn_abrir_o_unirse_comanda_cliente_seguro', {
    p_tipo: args.tipo,
    p_usuario: args.usuario,
    p_mesa: args.mesa,
    p_cliente: args.cliente,
    p_comensales: args.comensales,
    p_obs: args.obs,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_OPEN_FAIL');
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    id_pedido?: number;
    numero_pedido?: string;
    es_nuevo?: boolean;
  } | null;
  if (!row?.id_pedido || !row.numero_pedido) {
    throw new Error('DB_OPEN_FAIL: sin retorno');
  }
  return { id: Number(row.id_pedido), numero: row.numero_pedido, esNuevo: row.es_nuevo === true };
}

export async function abrirComandaReservaCliente(args: {
  reserva: number;
  cliente: number;
  tipo: number;
  usuario: number;
  obs: string;
}): Promise<{ id: number; numero: string; esNuevo: boolean }> {
  const { data, error } = await supabase.rpc('fn_abrir_comanda_reserva_cliente', {
    p_reserva: args.reserva,
    p_cliente: args.cliente,
    p_tipo: args.tipo,
    p_usuario: args.usuario,
    p_obs: args.obs,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_OPEN_FAIL');
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    id_pedido?: number;
    numero_pedido?: string;
    es_nuevo?: boolean;
  } | null;
  if (!row?.id_pedido || !row.numero_pedido) {
    throw new Error('DB_OPEN_FAIL: sin retorno');
  }
  return { id: Number(row.id_pedido), numero: row.numero_pedido, esNuevo: row.es_nuevo === true };
}

export async function unirseComandaReservaQr(
  mesaId: number,
  clienteId: number,
): Promise<{ reservaId: number; pedidoId: number }> {
  const { data, error } = await supabase.rpc('fn_unirse_comanda_reserva_qr', {
    p_mesa: mesaId,
    p_cliente: clienteId,
  });
  if (error) lanzarErrorComanda(error, 'DB_JOIN_FAIL');

  const row = (Array.isArray(data) ? data[0] : data) as {
    id_reserva?: number;
    id_pedido?: number;
  } | null;
  if (!row?.id_reserva || !row.id_pedido) {
    throw new Error('DB_JOIN_FAIL: sin retorno');
  }
  return {
    reservaId: Number(row.id_reserva),
    pedidoId: Number(row.id_pedido),
  };
}

function fechaActualLima(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values['year']}-${values['month']}-${values['day']}`;
}

export async function elegirCanalReservaClientePorMesa(
  mesaId: number,
  clienteId: number,
  canal: 'QR' | 'MOZO',
): Promise<number | null> {
  const fecha = fechaActualLima();
  const { data: reserva, error } = await supabase
    .from('reserva')
    .select('id_reserva, situacion, f_llegada')
    .eq('id_mesa', mesaId)
    .eq('id_cliente', clienteId)
    .eq('estado', 'A')
    .in('situacion', ['C', 'A'])
    .gte('f_reserva', `${fecha}T00:00:00`)
    .lte('f_reserva', `${fecha}T23:59:59`)
    .order('f_reserva', { ascending: false })
    .order('id_reserva', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!reserva) return null;
  if (reserva.situacion !== 'A' || reserva.f_llegada == null) {
    throw new PedidoError('RESERVA_NO_ATENDIDA');
  }

  const { data: pedido, error: pedidoError } = await supabase
    .from('pedido')
    .select('facturado')
    .eq('id_reserva', Number(reserva.id_reserva))
    .order('id_pedido', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pedidoError) {
    throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);
  }
  if (pedido?.facturado === 'S') return null;

  const seleccion = await elegirCanalReservaCliente(
    Number(reserva.id_reserva),
    mesaId,
    clienteId,
    canal,
  );
  return seleccion.reservaId;
}

export async function elegirCanalReservaCliente(
  reservaId: number,
  mesaId: number,
  clienteId: number,
  canal: 'QR' | 'MOZO',
): Promise<{ reservaId: number; mesaId: number }> {
  const { data, error } = await supabase.rpc('fn_elegir_canal_reserva_cliente', {
    p_reserva: reservaId,
    p_cliente: clienteId,
    p_mesa: mesaId,
    p_canal: canal,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ARRIVAL_FAIL');
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    id_reserva?: number;
    id_mesa?: number;
  } | null;
  if (!row?.id_reserva || !row.id_mesa) {
    throw new Error('DB_ARRIVAL_FAIL: sin retorno');
  }
  return { reservaId: Number(row.id_reserva), mesaId: Number(row.id_mesa) };
}

export async function obtenerAtencionReservaCliente(
  reservaId: number,
  clienteId: number,
): Promise<AtencionReservaCliente | null> {
  const { data: reserva, error: reservaError } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, situacion, canal_atencion')
    .eq('id_reserva', reservaId)
    .eq('id_cliente', clienteId)
    .maybeSingle();

  if (reservaError) throw new Error(`DB_GET_FAIL: ${reservaError.message}`);
  if (!reserva || reserva.id_mesa == null) return null;

  const { data: pedido, error: pedidoError } = await supabase
    .from('pedido')
    .select('id_pedido')
    .eq('id_reserva', reservaId)
    .order('id_pedido', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pedidoError) throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);

  let estado: AtencionReservaCliente['estado'];
  if (pedido) {
    estado = 'PEDIDO_TOMADO';
  } else if (reserva.situacion === 'X') {
    estado = 'RESERVA_CANCELADA';
  } else if (reserva.situacion !== 'A' || reserva.canal_atencion !== 'MOZO') {
    estado = 'ATENCION_NO_DISPONIBLE';
  } else {
    estado = 'ESPERANDO_MOZO';
  }

  return {
    reservaId: Number(reserva.id_reserva),
    mesaId: Number(reserva.id_mesa),
    estado,
    pedidoId: pedido ? Number(pedido.id_pedido) : null,
  };
}

export async function listarReservasEsperandoMozo(): Promise<SolicitudMozo[]> {
  const { data, error } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, f_reserva, n_personas, f_llegada, cliente:cliente(persona(nombre, ap_paterno)), mesa(numero)')
    .eq('situacion', 'A')
    .eq('canal_atencion', 'MOZO')
    .not('f_llegada', 'is', null)
    .order('f_llegada', { ascending: true });
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }

  const reservas = (data ?? []) as unknown as {
    id_reserva: number;
    id_mesa: number | null;
    f_reserva: string;
    n_personas: number;
    f_llegada: string;
    cliente: { persona: { nombre: string; ap_paterno: string | null } } | null;
    mesa: { numero: string } | null;
  }[];
  if (reservas.length === 0) return [];

  const { data: pedidos, error: pedidosError } = await supabase
    .from('pedido')
    .select('id_reserva')
    .in('id_reserva', reservas.map((reserva) => reserva.id_reserva))
    .eq('facturado', 'N')
    .eq('anulado', 'N')
    .eq('estado', 'A');
  if (pedidosError) {
    throw new Error(`DB_LIST_FAIL: ${pedidosError.message}`);
  }
  const pedidosAbiertos = new Set((pedidos ?? []).map((pedido) => Number(pedido.id_reserva)));

  return reservas
    .filter((reserva) => reserva.id_mesa !== null && !pedidosAbiertos.has(reserva.id_reserva))
    .map((reserva) => ({
      reservaId: reserva.id_reserva,
      cliente: reserva.cliente?.persona
        ? `${reserva.cliente.persona.nombre} ${reserva.cliente.persona.ap_paterno ?? ''}`.trim()
        : 'Cliente',
      mesaId: reserva.id_mesa as number,
      mesa: reserva.mesa?.numero ?? String(reserva.id_mesa),
      fecha: reserva.f_reserva.slice(0, 10),
      hora: reserva.f_reserva.slice(11, 16),
      comensales: Number(reserva.n_personas ?? 1),
      llegada: reserva.f_llegada,
    }));
}

export async function abrirPedidoReservaMozo(
  reservaId: number,
  usuarioId: number,
  logeo: string,
  pc: string,
): Promise<{ id: number; numero: string }> {
  const { data, error } = await supabase.rpc('fn_abrir_pedido_reserva_mozo', {
    p_reserva: reservaId,
    p_tipo: 1,
    p_usuario: usuarioId,
    p_comensales: null,
    p_obs: null,
    p_logeo: logeo,
    p_pc: pc,
  });
  if (error) {
    if (error.message.includes('RESERVA_NOT_FOUND')) throw new PedidoError('NOT_FOUND');
    if (error.message.includes('RESERVA_NO_ESPERA_MOZO')) throw new PedidoError('RESERVA_NO_ESPERA_MOZO');
    if (error.message.includes('MESA_OCUPADA')) throw new PedidoError('MESA_OCUPADA');
    throw new Error(`DB_OPEN_FAIL: ${error.message}`);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { o_id?: number; o_num?: string } | null;
  if (!row?.o_id || !row.o_num) {
    throw new Error('DB_OPEN_FAIL: sin retorno');
  }
  return { id: Number(row.o_id), numero: row.o_num };
}

export async function agregarDetalle(
  pedido: number,
  producto: number,
  cantidad: number,
  nota: string,
  descuento: number,
): Promise<void> {
  const { error } = await supabase.rpc('fn_agregar_detalle_pedido', {
    p_pedido: pedido,
    p_prod: producto,
    p_cant: cantidad,
    p_nota: nota,
    p_desc: descuento,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ADD_FAIL');
  }
}

export async function agregarDetalleDeCliente(
  pedidoId: number,
  productoId: number,
  cantidad: number,
  nota: string,
  descuento: number,
  clienteId: number,
): Promise<void> {
  const { error } = await supabase.rpc('fn_agregar_detalle_pedido_cliente', {
    p_pedido: pedidoId,
    p_prod: productoId,
    p_cant: cantidad,
    p_nota: nota,
    p_desc: descuento,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ADD_FAIL');
  }
}

export async function agregarTandaClienteAtomica(args: {
  mesa: number | null;
  reserva: number | null;
  cliente: number;
  usuario: number;
  comensales: number;
  obs: string;
  detalles: Array<{ producto: number; cantidad: number; nota: string; descuento: number }>;
  combos: Array<{ combo: number; cantidad: number; nota: string }>;
}): Promise<{ id: number; numero: string }> {
  const { data, error } = await supabase.rpc('fn_agregar_tanda_cliente_atomica', {
    p_mesa: args.mesa,
    p_reserva: args.reserva,
    p_cliente: args.cliente,
    p_usuario: args.usuario,
    p_comensales: args.comensales,
    p_obs: args.obs,
    p_detalles: args.detalles,
    p_combos: args.combos,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ADD_BATCH_FAIL');
  }

  const row = (Array.isArray(data) ? data[0] : data) as {
    pedido_id?: number;
    pedido_numero?: string;
  } | null;
  if (!row?.pedido_id || !row.pedido_numero) {
    throw new Error('DB_ADD_BATCH_FAIL: sin resultado');
  }
  return { id: Number(row.pedido_id), numero: row.pedido_numero };
}

export async function agregarComboDeCliente(
  pedidoId: number,
  clienteId: number | null,
  comboId: number,
  cantidad: number,
  nota: string,
): Promise<{ pedidoComboId: number; totalCombo: number; mesaId: number | null }> {
  const { data, error } = await supabase.rpc('fn_agregar_combo_a_pedido', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
    p_combo: comboId,
    p_cantidad: cantidad,
    p_nota: nota,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ADD_COMBO_FAIL');
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) throw new Error('DB_ADD_COMBO_FAIL: sin resultado');
  return {
    pedidoComboId: Number(row['out_pedido_combo']),
    totalCombo: Number(row['out_total_combo']),
    mesaId: row['out_mesa_id'] == null ? null : Number(row['out_mesa_id']),
  };
}

export async function recalcularPedido(pedido: number): Promise<void> {
  const { error } = await supabase.rpc('fn_recalcular_pedido', { p_id: pedido });
  if (error) {
    throw new Error(`DB_RECALC_FAIL: ${error.message}`);
  }
}

export async function anularPedido(pedido: number, usuario: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('fn_anular_pedido_rpc', {
    p_pedido: pedido,
    p_usuario: usuario,
    p_motivo: motivo,
  });
  if (error) {
    throw new Error(`DB_ANULAR_FAIL: ${error.message}`);
  }
}

export async function cancelarAperturaMesaVacia(pedidoId: number, usuarioId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_cancelar_apertura_mesa_vacia_mozo', {
    p_pedido: pedidoId,
    p_usuario: usuarioId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_CANCEL_OPEN_TABLE_FAIL');
  }
}

export async function cambiarPreparacion(
  detalleId: number,
  estado: string,
  usuarioId: number,
  usucre: string,
  pc = '',
): Promise<string[]> {
  const { data, error } = await supabase.rpc('fn_cambiar_preparacion_con_stock', {
    p_detalle: detalleId,
    p_estado: estado,
    p_usuario: usuarioId,
    p_usucre: usucre,
    p_pc: pc,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_PREP_FAIL');
  }
  return Array.isArray(data) ? data.filter((producto): producto is string => typeof producto === 'string') : [];
}

export async function auditar(
  idUsuario: number,
  accion: string,
  idRegistro: number,
  valor: string,
): Promise<void> {
  const { error } = await supabase.from('auditoria').insert({
    id_usuario: idUsuario,
    n_tabla: 'PEDIDO',
    accion,
    id_registro: idRegistro,
    valor_nuevo: valor,
    ...createAudit('SYSTEM', ''),
  });
  if (error) {
    throw new Error(`DB_AUDIT_FAIL: ${error.message}`);
  }
}

export async function obtenerEstadoMesa(
  mesaId: number,
): Promise<{ id: number | null; descripcion: string | null }> {
  const { data, error } = await supabase
    .from('mesa')
    .select('id_estadomesa, estado_mesa(descripcion)')
    .eq('id_mesa', mesaId)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    return { id: null, descripcion: null };
  }
  const row = data as unknown as {
    id_estadomesa: number | null;
    estado_mesa: { descripcion: string } | { descripcion: string }[] | null;
  };
  const rel = row.estado_mesa;
  const descripcion = Array.isArray(rel) ? (rel[0]?.descripcion ?? null) : (rel?.descripcion ?? null);
  return { id: row.id_estadomesa, descripcion };
}

export async function idEstadoMesaPorNombre(descripcion: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('estado_mesa')
    .select('id_estadomesa')
    .eq('descripcion', descripcion)
    .eq('estado', 'A')
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    throw new Error(`DB_CAT_FAIL: estado de mesa ${descripcion} no existe`);
  }
  return (data as { id_estadomesa: number }).id_estadomesa;
}

export async function clienteParticipa(pedidoId: number, clienteId: number): Promise<boolean> {
  const { data, error } = await supabase
    .from('pedido_participante')
    .select('id_cliente')
    .eq('id_pedido', pedidoId)
    .eq('id_cliente', clienteId)
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  return data != null;
}

export async function presenciaParticipante(pedidoId: number, clienteId: number): Promise<boolean> {
  const { data, error } = await supabase
    .from('pedido_participante')
    .select('fecha_salida')
    .eq('id_pedido', pedidoId)
    .eq('id_cliente', clienteId)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  return data != null && (data as { fecha_salida: string | null }).fecha_salida === null;
}

export async function participanteTieneConsumo(pedidoId: number, clienteId: number): Promise<boolean> {
  const { data, error } = await supabase.rpc('fn_participante_tiene_consumo', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  return data === true;
}

export async function registrarParticipanteMesa(
  pedidoId: number,
  clienteId: number,
): Promise<{ organizadorClienteId: number; esOrganizador: boolean; modoPagoMesa: ModoPagoMesa }> {
  const { data, error } = await supabase.rpc('fn_registrar_participante_comanda', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_JOIN_FAIL');
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    organizador_cliente_id?: number;
    es_organizador?: boolean;
    modo_pago_mesa?: ModoPagoMesa;
  } | null;
  if (!row?.organizador_cliente_id) {
    throw new Error('DB_JOIN_FAIL: no se pudo registrar la participación');
  }
  return {
    organizadorClienteId: Number(row.organizador_cliente_id),
    esOrganizador: row.es_organizador === true,
    modoPagoMesa: row.modo_pago_mesa ?? 'CUENTA_UNICA',
  };
}

export async function retirarParticipanteMesa(pedidoId: number, clienteId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_retirar_participante_mesa', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_RETIRAR_PARTICIPANTE_FAIL');
  }
}

export async function listarParticipantesPedido(pedidoId: number): Promise<ParticipantePedido[]> {
  const participantes = await listarParticipantesPedidos([pedidoId]);
  return participantes.get(pedidoId) ?? [];
}

export async function listarParticipantesPedidos(
  pedidoIds: number[],
): Promise<Map<number, ParticipantePedido[]>> {
  const result = new Map<number, ParticipantePedido[]>();
  if (pedidoIds.length === 0) {
    return result;
  }
  const { data, error } = await supabase
    .from('pedido_participante')
    .select('id_pedido, id_cliente, es_organizador, pedido_finalizado, fecha_salida, cliente:cliente(es_comensal_temporal, persona(nombre, ap_paterno, ap_materno))')
    .in('id_pedido', pedidoIds)
    .order('id_cliente', { ascending: true });
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  for (const pedidoId of pedidoIds) {
    result.set(pedidoId, []);
  }
  for (const row of ((data ?? []) as unknown as {
    id_pedido: number;
    id_cliente: number;
    es_organizador: boolean;
    pedido_finalizado: boolean;
    fecha_salida?: string | null;
    cliente: {
      es_comensal_temporal?: boolean;
      persona: { nombre: string; ap_paterno: string | null; ap_materno: string | null } | null;
    } | {
      es_comensal_temporal?: boolean;
      persona: { nombre: string; ap_paterno: string | null; ap_materno: string | null } | null;
    }[] | null;
  }[])) {
    const cliente = Array.isArray(row.cliente) ? row.cliente[0] : row.cliente;
    const persona = cliente?.persona;
    const participantes = result.get(row.id_pedido);
    participantes?.push({
      clienteId: row.id_cliente,
      nombre: persona
        ? `${persona.nombre} ${persona.ap_paterno ?? ''} ${persona.ap_materno ?? ''}`.trim()
        : `Cliente ${row.id_cliente}`,
      esOrganizador: row.es_organizador,
      esComensalTemporal: cliente?.es_comensal_temporal === true,
      pedidoFinalizado: row.pedido_finalizado === true,
      presente: row.fecha_salida === null || row.fecha_salida === undefined,
    });
  }
  return result;
}

/** S3: consulta la cuenta individual del participante (fn_saldo_participante). */
export interface CuentaParticipanteSaldo {
  idCuenta: number;
  idVenta: number | null;
  estadoCuenta: 'ABIERTA' | 'PAGADA';
  saldoPendiente: number;
  montoPagado: number;
  cuentaSolicitada: boolean;
  platos: {
    id: number;
    producto: string;
    cantidad: number;
    precioUnitario: number;
    subTotal: number;
    estadoPreparacion: string;
  }[];
}

export async function saldoParticipante(
  pedidoId: number,
  clienteId: number,
): Promise<CuentaParticipanteSaldo | null> {
  const { data, error } = await supabase.rpc('fn_saldo_participante', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    throw new Error(`DB_SALDO_FAIL: ${error.message}`);
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) {
    return null;
  }
  const idCuenta = Number(row['id_cuenta']);
  const { data: cuentaData, error: cuentaError } = await supabase
    .from('cuenta_participante')
    .select('id_venta, solicitud_cuenta')
    .eq('id', idCuenta)
    .maybeSingle();
  if (cuentaError) {
    throw new Error(`DB_SALDO_FAIL: ${cuentaError.message}`);
  }
  const idVenta = cuentaData?.id_venta ? Number(cuentaData.id_venta) : null;
  const platosRaw = (row['platos'] ?? []) as unknown as CuentaParticipanteSaldo['platos'];
  return {
    idCuenta,
    idVenta,
    estadoCuenta: (row['estado_cuenta'] === 'PAGADA' ? 'PAGADA' : 'ABIERTA') as 'ABIERTA' | 'PAGADA',
    saldoPendiente: Number(row['consumo_abierto'] ?? 0),
    montoPagado: Number(row['monto_pagado'] ?? 0),
    cuentaSolicitada: cuentaData?.solicitud_cuenta != null,
    platos: platosRaw,
  };
}

export async function listarCuentasMesaMozo(pedidoId: number): Promise<CuentaMesaMozo[]> {
  const { data, error } = await supabase.rpc('fn_estado_cuentas_mozo', {
    p_pedido: pedidoId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_CUENTAS_MESA_FAIL');
  }
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    idCuenta: Number(row['id_cuenta']),
    clienteId: Number(row['id_cliente']),
    nombre: String(row['nombre'] ?? ''),
    estadoCuenta: row['estado_cuenta'] === 'PAGADA' ? 'PAGADA' : 'ABIERTA',
    solicitudCuenta: typeof row['solicitud_cuenta'] === 'string' ? row['solicitud_cuenta'] : null,
    saldoPendiente: Number(row['saldo_pendiente'] ?? 0),
    montoPagado: Number(row['monto_pagado'] ?? 0),
    idVenta: row['id_venta'] == null ? null : Number(row['id_venta']),
    serieComprobante: typeof row['serie_comprobante'] === 'string' ? row['serie_comprobante'] : null,
    numeroComprobante: typeof row['numero_comprobante'] === 'string' ? row['numero_comprobante'] : null,
    items: ((row['items'] ?? []) as Record<string, unknown>[]).map((item) => ({
      id: Number(item['id']),
      nombre: String(item['nombre'] ?? ''),
      cantidad: Number(item['cantidad'] ?? 0),
      subtotal: Number(item['subtotal'] ?? 0),
      estadoPreparacion: String(item['estado_preparacion'] ?? ''),
      combo: item['combo'] === true,
    })),
  }));
}

export async function solicitarCuentaParticipanteMozo(pedidoId: number, cuentaId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_solicitar_cuenta_participante_mozo', {
    p_pedido: pedidoId,
    p_cuenta: cuentaId,
  });
  if (error) lanzarErrorComanda(error, 'DB_SOLICITUD_CUENTA_FAIL');
}

export async function cerrarMesaCuentasPagadas(pedidoId: number, usuarioId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_cerrar_mesa_cuentas_pagadas_mozo', {
    p_pedido: pedidoId,
    p_usuario: usuarioId,
  });
  if (error) lanzarErrorComanda(error, 'DB_CIERRE_MESA_FAIL');
}

export async function configurarModoPagoMesa(
  pedidoId: number,
  clienteId: number,
  modo: ModoPagoMesa,
): Promise<ModoPagoMesa> {
  const { data, error } = await supabase.rpc('fn_configurar_modo_pago_comanda', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
    p_modo: modo,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_PAYMENT_MODE_FAIL');
  }
  return data as ModoPagoMesa;
}

/** Actualiza el modo de pago de un pedido directamente en la tabla. */
export async function actualizarModoPagoMesa(
  pedidoId: number,
  modo: ModoPagoMesa,
): Promise<void> {
  const { error } = await supabase
    .from('pedido')
    .update({ modo_pago_mesa: modo, ...updateAudit('SYSTEM', '') })
    .eq('id_pedido', pedidoId);
  if (error) {
    throw new Error(`DB_PAYMENT_MODE_UPDATE_FAIL: ${error.message}`);
  }
}

export async function pedirCuentaMesa(
  mesaId: number,
  idEstadoPorCobrar: number,
  logeo: string,
  pc: string,
): Promise<void> {
  const { error } = await supabase
    .from('mesa')
    .update({ id_estadomesa: idEstadoPorCobrar, ...updateAudit(logeo, pc) })
    .eq('id_mesa', mesaId);
  if (error) {
    throw new Error(`DB_CUENTA_FAIL: ${error.message}`);
  }
}

export async function pedirCuentaComanda(pedidoId: number, clienteId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_pedir_cuenta_comanda', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_CUENTA_FAIL');
  }
}

export async function pedirCuentaParticipante(pedidoId: number, clienteId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_pedir_cuenta_participante_cliente', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_CUENTA_PARTICIPANTE_FAIL');
  }
}

export async function solicitarCuentaCaja(pedidoId: number, clienteId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_solicitar_cuenta_caja', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_SOLICITAR_CUENTA_CAJA_FAIL');
  }
}

export async function asignarConsumosCaja(
  pedidoId: number,
  asignaciones: {
    clienteId: number | null;
    detalleUnidades: { id: number; cantidad: number }[];
    comboIds: number[];
  }[],
): Promise<void> {
  const { error } = await supabase.rpc('fn_asignar_consumos_caja_unidades_parcial', {
    p_pedido: pedidoId,
    p_asignaciones: asignaciones,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_ASIGNAR_CONSUMOS_FAIL');
  }
}

export async function finalizarPedidoParticipante(pedidoId: number, clienteId: number): Promise<void> {
  const { error } = await supabase.rpc('fn_finalizar_pedido_participante', {
    p_pedido: pedidoId,
    p_cliente: clienteId,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_FINALIZAR_PEDIDO_FAIL');
  }
}

export async function finalizarParticipantesCaja(
  pedidoId: number,
  clienteId?: number,
): Promise<number> {
  const { data, error } = await supabase.rpc('fn_finalizar_pedidos_mesa_caja', {
    p_pedido: pedidoId,
    p_cliente: clienteId ?? null,
  });
  if (error) {
    lanzarErrorComanda(error, 'DB_FINALIZAR_PEDIDOS_CAJA_FAIL');
  }
  return Number(data ?? 0);
}

export async function pedidosAbiertosPorMesa(mesaId: number): Promise<Pedido[]> {
  const { data, error } = await supabase
    .from('pedido')
    .select(SELECT_PEDIDO)
    .eq('id_mesa', mesaId)
    .eq('facturado', 'N')
    .eq('anulado', 'N')
    .eq('estado', 'A')
    .order('f_pedido', { ascending: false });
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  return ((data ?? []) as unknown as PedidoRow[]).map((r) => mapPedido(r));
}

/** Pedidos activos con detalle para cocina (KDS). */
export async function listarPedidosCocina(): Promise<Pedido[]> {
  const { data, error } = await supabase
    .from('pedido')
    .select(SELECT_PEDIDO_COCINA)
    .eq('facturado', 'N')
    .eq('anulado', 'N')
    .eq('estado', 'A')
    .order('f_pedido', { ascending: false })
    .order('id_pedido', { ascending: false });
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  const { data: solicitudesNoAprobadas, error: solicitudesError } = await supabase
    .from('pedido_delivery')
    .select('id_pedido')
    .eq('estado', 'A')
    .in('estado_solicitud', ['P', 'R']);
  if (solicitudesError) {
    throw new Error(`DB_DELIVERY_APPROVAL_FAIL: ${solicitudesError.message}`);
  }
  const pedidosNoAprobados = new Set(
    ((solicitudesNoAprobadas ?? []) as { id_pedido: number }[]).map((row) => Number(row.id_pedido)),
  );
  const pedidos = ((data ?? []) as unknown as (PedidoRow & { detalle_pedido: DetalleRow[] | null })[])
    .filter((row) => !pedidosNoAprobados.has(row.id_pedido))
    .map(
    (row) => {
      const detalles = ((row.detalle_pedido ?? []) as unknown as DetalleRow[]).map(mapDetalle);
      return mapPedido(row, detalles);
    },
  );
  const participantes = await listarParticipantesPedidos(pedidos.map((pedido) => pedido.id));
  for (const pedido of pedidos) {
    pedido.participantes = participantes.get(pedido.id) ?? [];
  }
  return pedidos;
}

/** Pedidos de mesas activas con consumos por cobrar o cuentas solicitadas. */
export async function listarPedidosPorCobrar(): Promise<Pedido[]> {
  const pedidos = await listarPedidosCocina();
  const mesaIds = Array.from(
    new Set(pedidos.flatMap((pedido) => (pedido.mesaId == null ? [] : [pedido.mesaId]))),
  );
  if (mesaIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from('mesa')
    .select('id_mesa, estado_mesa(descripcion)')
    .in('id_mesa', mesaIds);
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }

  const estadosMesa = new Map(
    ((data ?? []) as unknown as {
      id_mesa: number;
      estado_mesa: { descripcion: string } | { descripcion: string }[] | null;
    }[]).map((mesa) => {
      const estado = Array.isArray(mesa.estado_mesa)
        ? mesa.estado_mesa[0]?.descripcion
        : mesa.estado_mesa?.descripcion;
      return [Number(mesa.id_mesa), estado?.trim().toUpperCase() ?? ''];
    }),
  );
  const mesasActivas = new Set(
    [...estadosMesa]
      .filter(([, estado]) => estado === 'OCUPADA' || estado === 'POR COBRAR')
      .map(([mesaId]) => mesaId),
  );
  const mesasPorCobrar = new Set(
    [...estadosMesa]
      .filter(([, estado]) => estado === 'POR COBRAR')
      .map(([mesaId]) => mesaId),
  );
  const participantesPorPedido = await listarParticipantesPedidos(
    pedidos.map((pedido) => pedido.id),
  );

  const { data: cuentasSolicitadas, error: cuentasError } = await supabase
    .from('cuenta_participante')
    .select('id_pedido, id_cliente')
    .in('id_pedido', pedidos.map((pedido) => pedido.id))
    .eq('estado_cuenta', 'ABIERTA')
    .not('solicitud_cuenta', 'is', null);
  if (cuentasError) {
    throw new Error(`DB_LIST_FAIL: ${cuentasError.message}`);
  }
  const solicitadasPorPedido = new Map<number, Set<number>>();
  for (const cuenta of (cuentasSolicitadas ?? []) as { id_pedido: number; id_cliente: number }[]) {
    const solicitadas = solicitadasPorPedido.get(Number(cuenta.id_pedido)) ?? new Set<number>();
    solicitadas.add(Number(cuenta.id_cliente));
    solicitadasPorPedido.set(Number(cuenta.id_pedido), solicitadas);
  }

  const pendientes = pedidos.filter((pedido) =>
    pedido.mesaId != null &&
    mesasActivas.has(pedido.mesaId) &&
    (
      mesasPorCobrar.has(pedido.mesaId) ||
      (solicitadasPorPedido.get(pedido.id)?.size ?? 0) > 0 ||
      (pedido.canalOrigen === 'QR' &&
        (participantesPorPedido.get(pedido.id) ?? []).some((participante) => participante.presente)) ||
      (pedido.modoPagoMesa === 'POR_CONSUMO' &&
        (pedido.detalles ?? []).some((detalle) => detalle.estadoRegistro === 'A'))
    ),
  );
  if (pendientes.length === 0) {
    return [];
  }

  const pedidoIds = pendientes.map((pedido) => pedido.id);
  const { data: combosData, error: combosError } = await supabase
    .from('pedido_combo')
    .select('id_pedido_combo, id_pedido, id_cliente, id_cuenta, nombre_combo, cantidad, precio_unitario, subtotal')
    .in('id_pedido', pedidoIds)
    .eq('estado', 'A');
  if (combosError) {
    throw new Error(`DB_LIST_FAIL: ${combosError.message}`);
  }

  const combosPorPedido = new Map<number, PedidoComboLinea[]>();
  for (const combo of (combosData ?? []) as {
    id_pedido_combo: number;
    id_pedido: number;
    id_cliente: number | null;
    id_cuenta: number | null;
    nombre_combo: string;
    cantidad: number | string;
    precio_unitario: number | string;
    subtotal: number | string;
  }[]) {
    const combos = combosPorPedido.get(combo.id_pedido) ?? [];
    combos.push({
      id: Number(combo.id_pedido_combo),
      nombre: combo.nombre_combo,
      cantidad: Number(combo.cantidad),
      precioUnitario: Number(combo.precio_unitario),
      subTotal: Number(combo.subtotal),
      clienteId: combo.id_cliente == null ? null : Number(combo.id_cliente),
      cuentaId: combo.id_cuenta == null ? null : Number(combo.id_cuenta),
    });
    combosPorPedido.set(combo.id_pedido, combos);
  }

  const cuentaIds = Array.from(new Set([
    ...pendientes.flatMap((pedido) => (pedido.detalles ?? [])
      .flatMap((detalle) => detalle.cuentaId == null ? [] : [detalle.cuentaId])),
    ...Array.from(combosPorPedido.values()).flatMap((combos) =>
      combos.flatMap((combo) => combo.cuentaId == null ? [] : [combo.cuentaId])),
  ]));
  const clientePorCuenta = new Map<number, number>();
  if (cuentaIds.length > 0) {
    const { data: cuentas, error: cuentasLookupError } = await supabase
      .from('cuenta_participante')
      .select('id, id_cliente')
      .in('id', cuentaIds);
    if (cuentasLookupError) {
      throw new Error(`DB_LIST_FAIL: ${cuentasLookupError.message}`);
    }
    for (const cuenta of (cuentas ?? []) as { id: number; id_cliente: number }[]) {
      clientePorCuenta.set(Number(cuenta.id), Number(cuenta.id_cliente));
    }
  }

  const conSaldos = await Promise.all(pendientes.map(async (pedido) => {
    pedido.detalles = (pedido.detalles ?? []).map((detalle) => ({
      ...detalle,
      cuentaClienteId: detalle.cuentaId == null
        ? null
        : clientePorCuenta.get(detalle.cuentaId) ?? null,
    }));
    const participantes = distribuirConsumoPedido(
      pedido,
      participantesPorPedido.get(pedido.id) ?? [],
    );
    const combos = (combosPorPedido.get(pedido.id) ?? []).map((combo) => ({
      ...combo,
      cuentaClienteId: combo.cuentaId == null
        ? null
        : clientePorCuenta.get(combo.cuentaId) ?? null,
    }));
    if (pedido.modoPagoMesa !== 'POR_CONSUMO') {
      return { ...pedido, participantes, combos };
    }

    const solicitadas = solicitadasPorPedido.get(pedido.id);
    const haySolicitudIndividual = (solicitadas?.size ?? 0) > 0;
    const seSolicitoTodaLaMesa = !haySolicitudIndividual && mesasPorCobrar.has(pedido.mesaId!);
    const cuentas = await Promise.all(participantes.map(async (participante) => ({
      participante,
      saldo: await saldoParticipante(pedido.id, participante.clienteId),
    })));
    const abiertas = cuentas.map(({ participante, saldo }) => ({
        ...participante,
        consumoEstimado: saldo?.estadoCuenta === 'PAGADA'
          ? 0
          : saldo?.saldoPendiente ?? participante.consumoEstimado ?? 0,
        cuentaPagada: saldo?.estadoCuenta === 'PAGADA',
        idVenta: saldo?.idVenta ?? null,
        cuentaSolicitada: seSolicitoTodaLaMesa ||
          solicitadas?.has(participante.clienteId) === true ||
          saldo?.cuentaSolicitada === true,
      }));
    return {
      ...pedido,
      total: abiertas.reduce((sum, participante) => sum + participante.consumoEstimado, 0),
      participantes: abiertas,
      combos,
    };
  }));
  return conSaldos.filter((pedido) => {
    if (pedido.modoPagoMesa !== 'POR_CONSUMO') return true;

    const hayParticipantePresente = (pedido.participantes ?? []).some(
      (participante) => participante.presente,
    );
    const clientesPagados = new Set(
      (pedido.participantes ?? [])
        .filter((participante) => participante.cuentaPagada)
        .map((participante) => participante.clienteId),
    );
    const saldoPendiente = (pedido.participantes ?? []).some(
      (participante) => !participante.cuentaPagada && participante.consumoEstimado > 0,
    );
    const platosPendientes = (pedido.detalles ?? []).some((detalle) => {
      const importe = Number(detalle.subTotal || detalle.cantidad * detalle.precioUnitario);
      const clienteId = detalle.cuentaClienteId ?? detalle.clienteId;
      return detalle.estadoRegistro === 'A'
        && detalle.estadoPreparacion !== 'A'
        && detalle.esCortesia !== 'S'
        && !detalle.pedidoComboId
        && importe > 0
        && (clienteId == null || !clientesPagados.has(clienteId));
    });
    const combosPendientes = (pedido.combos ?? []).some((combo) => {
      const clienteId = combo.cuentaClienteId ?? combo.clienteId;
      return combo.subTotal > 0
        && (clienteId == null || !clientesPagados.has(clienteId));
    });

    return hayParticipantePresente || saldoPendiente || platosPendientes || combosPendientes;
  });
}
