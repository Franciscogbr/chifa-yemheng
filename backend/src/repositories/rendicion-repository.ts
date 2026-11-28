import { supabase } from '../config/supabase.js';
import { updateAudit } from '../utils/auditoria.js';

export type EstadoRendicionPedido = 'P' | 'R' | 'N';

export interface PendienteRendicionItem {
  idPedidoDelivery: number;
  pedidoId: number;
  cliente: string;
  direccion: string;
  total: number;
  metodoPago: string;
  fechaEntrega: string;
  estadoRendicion: EstadoRendicionPedido;
  fechaRendicion: string | null;
  motivoNoRendido: string | null;
}

export interface RendicionRegistrarInput {
  repartidorId: number;
  pedidoIds: number[];
  montoEntregado: number;
  observaciones?: string;
}

export interface RendicionResultado {
  id: number;
  estado: 'Rendido' | 'Observado';
  diferencia: number;
  totalEsperado: number;
}

export interface RendicionHistorial {
  id: number;
  repartidorId: number;
  repartidor: string;
  registradoPor?: string | null;
  validador?: string | null;
  montoEsperado: number;
  montoEntregado: number;
  diferencia: number;
  estado: 'R' | 'O' | 'V';
  observaciones: string | null;
  fecha: string;
  validadorId: number | null;
  fechaValidacion: string | null;
  pedidos: Array<{ pedidoId: number; totalEsperado: number }>;
}

export interface RendicionHistorialFiltros {
  repartidorId?: number;
  estado?: 'R' | 'O' | 'V';
  desde?: string;
  hasta?: string;
  page: number;
  limit: number;
}

export interface RendicionHistorialPagina {
  data: RendicionHistorial[];
  page: number;
  limit: number;
  hasMore: boolean;
}

interface PagoRendicionRow {
  monto: number | string;
  metodo_pago?: {
    n_metodopago: string;
    afecta_efectivo: string;
  } | null;
}

interface PersonaRendicionRow {
  nombre: string;
  ap_paterno: string | null;
}

interface PedidoRendicionRow {
  id_pedidodelivery: number;
  id_pedido: number;
  direccion_entrega: string;
  f_entrega: string | null;
  f_no_rendido: string | null;
  motivo_no_rendido: string | null;
  pedido?: {
    cliente?: {
      persona?: PersonaRendicionRow | PersonaRendicionRow[] | null;
    } | null;
    venta?: Array<{
      id_venta: number;
      pago_venta?: PagoRendicionRow[] | null;
    }> | null;
  } | null;
}

const PEDIDO_EMBED = `
  id_pedidodelivery,
  id_pedido,
  direccion_entrega,
  f_entrega,
  f_no_rendido,
  motivo_no_rendido,
  pedido:pedido!inner(
    cliente:cliente!fk_pedido_cliente!inner(
      persona:persona!inner(nombre, ap_paterno)
    ),
    venta:venta!inner(
      id_venta,
      pago_venta:pago_venta!inner(
        monto,
        metodo_pago:metodo_pago!inner(n_metodopago, afecta_efectivo)
      )
    )
  )
`;

const RENDICION_EMBED = `
  id_rendicion,
  id_empleado,
  monto_esperado,
  monto_entregado,
  diferencia,
  estado,
  observaciones,
  feccre,
  id_usuariovalida,
  f_validacion,
  repartidor:empleado!fk_rendicion_delivery_empleado(
    persona:persona(nombre, ap_paterno)
  ),
  pedidos:rendicion_delivery_detalle!fk_rendicion_detalle_cabecera(
    id_pedido,
    total_esperado
  )
`;

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function pagosEfectivo(row: PedidoRendicionRow): PagoRendicionRow[] {
  return (row.pedido?.venta ?? [])
    .flatMap((venta) => venta.pago_venta ?? [])
    .filter((pago) => pago.metodo_pago?.afecta_efectivo === 'S');
}

function totalPedido(row: PedidoRendicionRow): number {
  return pagosEfectivo(row).reduce((total, pago) => total + Number(pago.monto ?? 0), 0);
}

function nombreCliente(row: PedidoRendicionRow): string {
  const persona = one(row.pedido?.cliente?.persona);
  return persona ? `${persona.nombre} ${persona.ap_paterno ?? ''}`.trim() : 'Sin cliente';
}

function nombreRepartidor(row: Record<string, unknown>): string {
  const empleado = one(row.repartidor as { persona?: PersonaRendicionRow | PersonaRendicionRow[] | null } | Array<{ persona?: PersonaRendicionRow | PersonaRendicionRow[] | null }> | null);
  const persona = one(empleado?.persona);
  return persona ? `${persona.nombre} ${persona.ap_paterno ?? ''}`.trim() : 'Sin repartidor';
}

function mapHistorial(row: Record<string, unknown>): RendicionHistorial {
  const pedidos = (row.pedidos as Array<{ id_pedido: number; total_esperado: number | string }> | null) ?? [];
  const cajero = one(row.cajero as { logeo: string } | Array<{ logeo: string }> | null);
  const validador = one(row.validador as { logeo: string } | Array<{ logeo: string }> | null);
  return {
    id: Number(row.id_rendicion),
    repartidorId: Number(row.id_empleado),
    repartidor: nombreRepartidor(row),
    registradoPor: cajero?.logeo ?? null,
    validador: validador?.logeo ?? null,
    montoEsperado: Number(row.monto_esperado),
    montoEntregado: Number(row.monto_entregado),
    diferencia: Number(row.diferencia),
    estado: row.estado as RendicionHistorial['estado'],
    observaciones: (row.observaciones as string | null) ?? null,
    fecha: String(row.feccre),
    validadorId: row.id_usuariovalida === null ? null : Number(row.id_usuariovalida),
    fechaValidacion: (row.f_validacion as string | null) ?? null,
    pedidos: pedidos.map((pedido) => ({
      pedidoId: Number(pedido.id_pedido),
      totalEsperado: Number(pedido.total_esperado),
    })),
  };
}

async function rendicionesPorPedido(pedidoIds: number[]): Promise<Map<number, string>> {
  if (pedidoIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from('rendicion_delivery_detalle')
    .select('id_pedido, rendicion:rendicion_delivery!fk_rendicion_detalle_cabecera(feccre)')
    .in('id_pedido', pedidoIds);
  if (error) throw new Error(`RENDIDOS_FAIL: ${error.message}`);

  const { data: legacy, error: legacyError } = await supabase
    .from('movimiento_caja')
    .select('id_pedido, feccre')
    .in('id_pedido', pedidoIds)
    .eq('estado', 'A')
    .ilike('descripcion', 'Rendición delivery repartidor %');
  if (legacyError) throw new Error(`RENDIDOS_LEGACY_FAIL: ${legacyError.message}`);

  const mapa = new Map<number, string>();
  for (const row of (legacy ?? []) as Array<{ id_pedido: number; feccre: string | null }>) {
    mapa.set(Number(row.id_pedido), row.feccre ?? '');
  }
  const detalle = (data ?? []) as unknown as Array<{ id_pedido: number; rendicion: { feccre: string } | { feccre: string }[] | null }>;
  for (const row of detalle) {
    mapa.set(Number(row.id_pedido), one(row.rendicion)?.feccre ?? '');
  }
  return mapa;
}

export async function listarRepartidoresRendicion(): Promise<Array<{ id: number; nombre: string }>> {
  const { data: cargo, error: cargoError } = await supabase
    .from('cargo')
    .select('id_cargo')
    .ilike('n_cargo', 'REPARTIDOR')
    .eq('estado', 'A')
    .maybeSingle();
  if (cargoError) throw new Error(`REPARTIDORES_RENDICION_CARGO_FAIL: ${cargoError.message}`);
  if (!cargo) return [];

  const { data, error } = await supabase
    .from('empleado')
    .select('id_empleado, persona:persona(nombre, ap_paterno)')
    .eq('id_cargo', cargo.id_cargo)
    .eq('estado', 'A')
    .order('id_empleado', { ascending: true });
  if (error) throw new Error(`REPARTIDORES_RENDICION_FAIL: ${error.message}`);

  return (data ?? []).map((row) => {
    const persona = one(row.persona);
    return {
      id: Number(row.id_empleado),
      nombre: persona ? `${persona.nombre} ${persona.ap_paterno ?? ''}`.trim() : 'Sin nombre',
    };
  });
}

export async function listarRendicionRepartidor(repartidorId: number): Promise<PendienteRendicionItem[]> {
  const { data, error } = await supabase
    .from('pedido_delivery')
    .select(PEDIDO_EMBED)
    .eq('id_empleado', repartidorId)
    .eq('estado', 'A')
    .eq('situacion', 'E')
    .eq('pedido.venta.pago_venta.metodo_pago.afecta_efectivo', 'S')
    .order('f_entrega', { ascending: true });
  if (error) throw new Error(`PENDIENTES_RENDICION_FAIL: ${error.message}`);

  const filas = (data ?? []) as unknown as PedidoRendicionRow[];
  const rendidos = await rendicionesPorPedido(filas.map((row) => Number(row.id_pedido)));
  return filas.map((row) => {
    const pedidoId = Number(row.id_pedido);
    const fechaRendicion = rendidos.get(pedidoId) ?? null;
    const noRendido = (row.f_no_rendido ?? null) !== null;
    const estado: EstadoRendicionPedido = fechaRendicion ? 'R' : noRendido ? 'N' : 'P';
    return {
      idPedidoDelivery: Number(row.id_pedidodelivery),
      pedidoId,
      cliente: nombreCliente(row),
      direccion: row.direccion_entrega,
      total: totalPedido(row),
      metodoPago: [...new Set(pagosEfectivo(row).map((pago) => pago.metodo_pago?.n_metodopago).filter(Boolean))].join(', ') || 'Efectivo',
      fechaEntrega: row.f_entrega ?? '',
      estadoRendicion: estado,
      fechaRendicion,
      motivoNoRendido: row.motivo_no_rendido ?? null,
    };
  });
}

export async function listarPendientesRendicion(repartidorId: number): Promise<PendienteRendicionItem[]> {
  const items = await listarRendicionRepartidor(repartidorId);
  return items.filter((item) => item.estadoRendicion === 'P');
}

export async function avisarEntregaEfectivo(
  idPedidoDelivery: number,
  empleadoId: number,
  usuarioId: number,
  logeo: string,
  pc = '',
): Promise<void> {
  const { data, error } = await supabase.rpc('fn_avisar_entrega_efectivo_delivery', {
    p_id_pedidodelivery: idPedidoDelivery,
    p_id_empleado: empleadoId,
    p_id_usuario: usuarioId,
    p_logeo: logeo,
    p_pc: pc || null,
  });
  if (error) throw new Error(`AVISO_RENDICION_FAIL: ${error.message}`);
  if (data !== true) throw new Error('AVISO_RENDICION_FAIL: NO_CONFIRMADO');
}

export async function marcarNoRendido(
  repartidorId: number,
  idsDelivery: number[],
  motivo: string | undefined,
  usuarioId: number,
  logeo: string,
  pc = '',
): Promise<number> {
  const ids = [...idsDelivery];
  if (
    !Number.isInteger(repartidorId) || repartidorId <= 0
    || ids.length === 0 || ids.length > 100
    || new Set(ids).size !== ids.length
    || (motivo ?? '').length > 500
  ) {
    throw new Error('VALIDATION_ERROR');
  }

  const { data, error } = await supabase.rpc('fn_marcar_no_rendido_delivery', {
    p_id_empleado: repartidorId,
    p_ids_delivery: ids,
    p_motivo: motivo?.trim() || null,
    p_id_usuario: usuarioId,
    p_logeo: logeo,
    p_pc: pc || null,
  });
  if (error) throw new Error(`MARCAR_NO_RENDIDO_FAIL: ${error.message}`);
  const marcados = (data as { marcados?: number } | null)?.marcados;
  if (typeof marcados !== 'number') throw new Error('MARCAR_NO_RENDIDO_FAIL: RESULTADO_INVALIDO');
  return marcados;
}

export async function registrarRendicion(
  input: RendicionRegistrarInput,
  usuarioId: number,
  logeo: string,
  pc = '',
): Promise<RendicionResultado> {
  const pedidoIds = [...input.pedidoIds];
  if (
    pedidoIds.length === 0
    || pedidoIds.length > 100
    || new Set(pedidoIds).size !== pedidoIds.length
    || !Number.isFinite(input.montoEntregado)
    || input.montoEntregado < 0
  ) {
    throw new Error('VALIDATION_ERROR');
  }

  const { data, error } = await supabase.rpc('fn_registrar_rendicion_delivery', {
    p_id_empleado: input.repartidorId,
    p_pedido_ids: pedidoIds,
    p_monto_entregado: Number(input.montoEntregado.toFixed(2)),
    p_observaciones: input.observaciones?.trim() || null,
    p_id_usuario: usuarioId,
    p_logeo: logeo,
    p_pc: pc || null,
  });
  if (error) throw new Error(`REGISTRAR_RENDICION_FAIL: ${error.message}`);
  if (!data || typeof data !== 'object') {
    throw new Error('REGISTRAR_RENDICION_FAIL: RESULTADO_INVALIDO');
  }

  const result = data as Record<string, unknown>;
  if (
    typeof result.id !== 'number'
    || !['Rendido', 'Observado'].includes(String(result.estado))
    || typeof result.diferencia !== 'number'
    || typeof result.totalEsperado !== 'number'
  ) {
    throw new Error('REGISTRAR_RENDICION_FAIL: RESULTADO_INVALIDO');
  }
  return {
    id: result.id,
    estado: result.estado as RendicionResultado['estado'],
    diferencia: result.diferencia,
    totalEsperado: result.totalEsperado,
  };
}

export async function listarRendiciones(
  filtros: RendicionHistorialFiltros,
): Promise<RendicionHistorialPagina> {
  const desde = (filtros.page - 1) * filtros.limit;
  const hasta = desde + filtros.limit - 1;
  let query = supabase
    .from('rendicion_delivery')
    .select(RENDICION_EMBED, { count: 'exact' })
    .order('feccre', { ascending: false })
    .range(desde, hasta);

  if (filtros.repartidorId) query = query.eq('id_empleado', filtros.repartidorId);
  if (filtros.estado) query = query.eq('estado', filtros.estado);
  if (filtros.desde) query = query.gte('feccre', `${filtros.desde}T00:00:00`);
  if (filtros.hasta) {
    const fin = new Date(`${filtros.hasta}T00:00:00Z`);
    fin.setUTCDate(fin.getUTCDate() + 1);
    query = query.lt('feccre', fin.toISOString().slice(0, 19));
  }

  const { data, error, count } = await query;
  if (error) throw new Error(`LISTAR_RENDICIONES_FAIL: ${error.message}`);
  const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
  return {
    data: rows.map(mapHistorial),
    page: filtros.page,
    limit: filtros.limit,
    hasMore: (count ?? 0) > desde + rows.length,
  };
}

export async function validarRendicion(
  id: number,
  usuarioId: number,
  logeo: string,
  pc = '',
): Promise<void> {
  const { data, error } = await supabase
    .from('rendicion_delivery')
    .update({
      estado: 'V',
      id_usuariovalida: usuarioId,
      f_validacion: new Date().toISOString(),
      ...updateAudit(logeo, pc),
    })
    .eq('id_rendicion', id)
    .in('estado', ['R', 'O'])
    .select('id_rendicion')
    .maybeSingle();
  if (error) throw new Error(`VALIDAR_RENDICION_FAIL: ${error.message}`);
  if (!data) throw new Error('RENDICION_NOT_FOUND_OR_ALREADY_VALIDATED');
}

export async function observarRendicion(
  id: number,
  motivo: string,
  logeo: string,
  pc = '',
): Promise<void> {
  const { data, error } = await supabase
    .from('rendicion_delivery')
    .update({ estado: 'O', observaciones: motivo.trim().slice(0, 500), ...updateAudit(logeo, pc) })
    .eq('id_rendicion', id)
    .in('estado', ['R', 'O'])
    .select('id_rendicion')
    .maybeSingle();
  if (error) throw new Error(`OBSERVAR_RENDICION_FAIL: ${error.message}`);
  if (!data) throw new Error('RENDICION_NOT_FOUND_OR_ALREADY_VALIDATED');
}

export async function getRendicionPdf(id: number): Promise<RendicionHistorial> {
  const select = `
    ${RENDICION_EMBED},
    cajero:usuario!fk_rendicion_delivery_usuario(logeo),
    validador:usuario!fk_rendicion_delivery_validador(logeo)
  `;
  const { data, error } = await supabase
    .from('rendicion_delivery')
    .select(select)
    .eq('id_rendicion', id)
    .single();
  if (error) throw new Error(`PDF_RENDICION_FAIL: ${error.message}`);
  return mapHistorial(data as unknown as Record<string, unknown>);
}
