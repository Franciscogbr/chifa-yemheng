import { supabase } from '../config/supabase.js';
import { DeliveryError, type Delivery, type DeliveryLista } from '../models/delivery.js';
import type { DeliveryCreate, DeliveryQuery, ParametrosNegocioUpdate, TarifaUpsert } from '../schemas/delivery.js';
import { updateAudit } from '../utils/auditoria.js';
import { calcularDistanciaHaversineKm, calcularSugerenciaCosto } from '../utils/delivery-costo.js';

interface DeliveryRow {
  id_pedidodelivery: number;
  id_pedido: number;
  id_distrito: number | null;
  distrito: { d_distrito: string } | null;
  direccion_entrega: string;
  referencia: string | null;
  telefono_contacto: string | null;
  id_empleado: number | null;
  repartidor: { persona: { nombre: string; ap_paterno: string | null } } | null;
  costo_envio: number;
  costo_envio_confirmado: boolean;
  situacion: string;
  estado_solicitud: string;
  feccre: string;
  f_salida: string | null;
  f_entrega: string | null;
  lat_cliente: number | null;
  lng_cliente: number | null;
  lat_repartidor: number | null;
  lng_repartidor: number | null;
  f_ubicacion: string | null;
  pedido: { total: number } | null;
}

interface DistritoGPSRow {
  id_distrito: number;
  d_distrito: string;
  lat_ref: number | null;
  lng_ref: number | null;
  radio_km: number | null;
  costo_base: number | null;
  recargo_km: number | null;
}

interface ConfiguracionNegocioRow {
  lat_local: number | null;
  lng_local: number | null;
  direccion_local: string | null;
  radio_cobertura_km: number | null;
  radio_pedido_qr_metros: number | null;
}

const SELECT = 'id_pedidodelivery, id_pedido, id_distrito, distrito(d_distrito), direccion_entrega, referencia, telefono_contacto, id_empleado, repartidor:empleado(persona(nombre, ap_paterno)), costo_envio, costo_envio_confirmado, situacion, estado_solicitud, feccre, f_salida, f_entrega, lat_cliente, lng_cliente, lat_repartidor, lng_repartidor, f_ubicacion, pedido:pedido!inner(total)';

function mapRow(row: DeliveryRow): Delivery {
  const pedidoRow = row as unknown as DeliveryRow & { pedido: { total: number } | null };
  return {
    id: row.id_pedidodelivery,
    pedidoId: row.id_pedido,
    distritoId: row.id_distrito,
    distrito: row.distrito?.d_distrito ?? null,
    direccion: row.direccion_entrega,
    referencia: row.referencia,
    telefono: row.telefono_contacto,
    repartidorId: row.id_empleado,
    repartidor: row.repartidor?.persona
      ? `${row.repartidor.persona.nombre} ${row.repartidor.persona.ap_paterno ?? ''}`.trim()
      : null,
    costo: Number(row.costo_envio ?? 0),
    costoConfirmado: row.costo_envio_confirmado ?? true,
    estado: (row.situacion ?? 'P') as Delivery['estado'],
    estadoSolicitud: (row.estado_solicitud ?? 'A') as Delivery['estadoSolicitud'],
    fechaCreacion: row.feccre,
    fechaSalida: row.f_salida ?? null,
    fechaEntrega: row.f_entrega ?? null,
    latCliente: row.lat_cliente ?? null,
    lngCliente: row.lng_cliente ?? null,
    latRepartidor: row.lat_repartidor ?? null,
    lngRepartidor: row.lng_repartidor ?? null,
    totalPedido: pedidoRow.pedido ? Number(pedidoRow.pedido.total) : undefined,
  };
}

export async function listarDelivery(q: DeliveryQuery): Promise<DeliveryLista> {
  const desde = (q.page - 1) * q.limit;
  const hasta = desde + q.limit - 1;

  let query = supabase
    .from('pedido_delivery')
    .select(SELECT, { count: 'exact' })
    .order('feccre', { ascending: false })
    .order('id_pedidodelivery', { ascending: false })
    .range(desde, hasta);

  if (q.estado) query = query.eq('situacion', q.estado);
  if (q.repartidorId) query = query.eq('id_empleado', q.repartidorId);

  const { data, error, count } = await query;
  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);
  const rows = (data ?? []) as unknown as DeliveryRow[];
  const platosListosPorPedido = new Map<number, boolean>();
  const pedidoIds = [...new Set(rows.map((row) => row.id_pedido))];
  if (pedidoIds.length > 0) {
    const { data: detalles, error: detallesError } = await supabase
      .from('detalle_pedido')
      .select('id_pedido, estado_preparacion')
      .in('id_pedido', pedidoIds)
      .eq('estado', 'A')
      .neq('estado_preparacion', 'A');
    if (detallesError) throw new Error(`DB_DELIVERY_READINESS_FAIL: ${detallesError.message}`);
    for (const id of pedidoIds) platosListosPorPedido.set(id, false);
    const detalleRows = (detalles ?? []) as { id_pedido: number; estado_preparacion: string }[];
    const detallesPorPedido = new Map<number, string[]>();
    for (const detalle of detalleRows) {
      const estados = detallesPorPedido.get(Number(detalle.id_pedido)) ?? [];
      estados.push(detalle.estado_preparacion);
      detallesPorPedido.set(Number(detalle.id_pedido), estados);
    }
    for (const [id, estados] of detallesPorPedido) {
      platosListosPorPedido.set(id, estados.length > 0 && estados.every((estado) => estado === 'L'));
    }
  }
  return {
    data: rows.map((row) => ({
      ...mapRow(row),
      platosListos: platosListosPorPedido.get(row.id_pedido) ?? false,
    })),
    page: q.page,
    limit: q.limit,
    total: count ?? 0,
  };
}

export async function crearDelivery(
  input: DeliveryCreate,
  usuarioId: number,
  usucre: string,
  pc = '',
): Promise<{ idPedidoDelivery: number; pedidoId: number; situacion: string; costoEnvio: number }> {
  const { data, error } = await supabase.rpc('fn_crear_delivery_admin', {
    p_cliente: input.clienteId,
    p_usuario: usuarioId,
    p_distrito: input.distritoId,
    p_direccion: input.direccion,
    p_referencia: input.referencia ?? null,
    p_telefono: input.telefono,
    p_costo_envio: input.costoEnvio,
    p_items: input.items,
    p_actor: usucre,
    p_pc: pc || null,
  });

  if (error) {
    const message = error.message;
    if (message.includes('CLIENTE_NOT_FOUND')) throw new DeliveryError('CLIENTE_NOT_FOUND');
    if (message.includes('DISTRITO_NOT_FOUND')) throw new DeliveryError('DISTRITO_NOT_FOUND');
    if (message.includes('PRODUCTO_NO_DISPONIBLE') || message.includes('Producto no disponible.')) {
      throw new DeliveryError('PRODUCTO_NO_DISPONIBLE');
    }
    if (message.includes('DELIVERY_VALIDATION_ERROR') || message.includes('DELIVERY_ITEMS_INVALID')) {
      throw new DeliveryError('VALIDATION_ERROR');
    }
    throw new Error(`DB_CREATE_FAIL: ${message}`);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') throw new Error('DB_CREATE_FAIL: DELIVERY_ID_NOT_RETURNED');
  const created = row as {
    id_pedidodelivery?: number;
    id_pedido?: number;
    situacion?: string;
    costo_envio?: number;
  };
  if (!created.id_pedidodelivery || !created.id_pedido) {
    throw new Error('DB_CREATE_FAIL: DELIVERY_ID_NOT_RETURNED');
  }

  return {
    idPedidoDelivery: Number(created.id_pedidodelivery),
    pedidoId: Number(created.id_pedido),
    situacion: created.situacion ?? 'P',
    costoEnvio: Number(created.costo_envio ?? 0),
  };
}

export async function asignarRepartidor(
  id: number,
  repartidorId: number,
  usumod: string,
  pc = '',
  costoEnvio?: number,
): Promise<Delivery | null> {
  const { data, error } = await supabase.rpc('fn_designar_repartidor_delivery', {
    p_delivery: id,
    p_repartidor: repartidorId,
    p_costo_envio: costoEnvio ?? null,
    p_actor: usumod,
    p_pc: pc || null,
  });
  if (error) {
    if (error.message.includes('DELIVERY_DISHES_NOT_READY')) throw new DeliveryError('DISHES_NOT_READY');
    if (error.message.includes('REPARTIDOR_NO_DISPONIBLE')) throw new DeliveryError('REPARTIDOR_NO_DISPONIBLE');
    throw new Error(`DB_ASSIGN_FAIL: ${error.message}`);
  }
  if (data !== true) return null;

  const { data: delivery, error: deliveryError } = await supabase
    .from('pedido_delivery')
    .select(SELECT)
    .eq('id_pedidodelivery', id)
    .maybeSingle();
  if (deliveryError) throw new Error(`DB_GET_FAIL: ${deliveryError.message}`);
  if (!delivery) return null;
  return { ...mapRow(delivery as unknown as DeliveryRow), platosListos: true };
}

export async function listarRepartidoresDisponibles(): Promise<Array<{ id: number; nombre: string }>> {
  const { data: cargo, error: cargoError } = await supabase
    .from('cargo')
    .select('id_cargo')
    .ilike('n_cargo', 'REPARTIDOR')
    .eq('estado', 'A')
    .maybeSingle();

  if (cargoError) throw new Error(`DB_DELIVERY_DRIVERS_ROLE_FAIL: ${cargoError.message}`);
  if (!cargo) return [];

  const { data: empleados, error: empleadosError } = await supabase
    .from('empleado')
    .select('id_empleado, persona:persona(nombre, ap_paterno)')
    .eq('id_cargo', cargo.id_cargo)
    .eq('estado', 'A')
    .order('id_empleado', { ascending: true });

  if (empleadosError) throw new Error(`DB_DELIVERY_DRIVERS_FAIL: ${empleadosError.message}`);
  if (!empleados?.length) return [];

  const ids = empleados.map((empleado) => empleado.id_empleado);
  const { data: asignaciones, error: asignacionesError } = await supabase
    .from('pedido_delivery')
    .select('id_empleado')
    .in('id_empleado', ids)
    .eq('estado', 'A')
    .in('situacion', ['P', 'R']);

  if (asignacionesError) throw new Error(`DB_DELIVERY_DRIVER_AVAILABILITY_FAIL: ${asignacionesError.message}`);
  const ocupados = new Set((asignaciones ?? []).map((asignacion) => asignacion.id_empleado));

  return empleados
    .filter((empleado) => !ocupados.has(empleado.id_empleado))
    .map((empleado) => {
      const persona = Array.isArray(empleado.persona) ? empleado.persona[0] : empleado.persona;
      return {
        id: empleado.id_empleado,
        nombre: `${persona?.nombre ?? ''} ${persona?.ap_paterno ?? ''}`.trim(),
      };
    });
}

export async function revisarSolicitudDelivery(
  id: number,
  estadoSolicitud: 'A' | 'R',
  usumod: string,
  pc = '',
): Promise<boolean> {
  const { data, error } = await supabase.rpc('fn_revisar_solicitud_delivery', {
    p_delivery: id,
    p_estado_solicitud: estadoSolicitud,
    p_actor: usumod,
    p_pc: pc || null,
  });
  if (error) throw new Error(`DB_APPROVAL_FAIL: ${error.message}`);
  return data === true;
}

export async function despacharDelivery(id: number, usumod: string, pc = ''): Promise<Delivery | null> {
  const { data, error } = await supabase
    .from('pedido_delivery')
    .update({ situacion: 'R', f_salida: new Date().toISOString(), ...updateAudit(usumod, pc) })
    .eq('id_pedidodelivery', id)
    .eq('situacion', 'P')
    .eq('estado', 'A')
    .not('id_empleado', 'is', null)
    .select(SELECT)
    .maybeSingle();
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  if (!data) return null;
  return mapRow(data as unknown as DeliveryRow);
}

export async function entregarDelivery(id: number, usumod: string, pc = ''): Promise<Delivery | null> {
  const { data, error } = await supabase
    .from('pedido_delivery')
    .update({ situacion: 'E', f_entrega: new Date().toISOString(), ...updateAudit(usumod, pc) })
    .eq('id_pedidodelivery', id)
    .eq('situacion', 'R')
    .eq('estado', 'A')
    .select(SELECT)
    .maybeSingle();
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  if (!data) return null;
  return mapRow(data as unknown as DeliveryRow);
}

export interface SugerirCostoResult {
  distanciaKm: number | null;
  fueraRadio: boolean;
  dentroCobertura: boolean;
  costoSugerido: number;
}

export async function sugerirCosto(lat: number | null, lng: number | null, distritoId: number): Promise<SugerirCostoResult> {
  const { data: distrito, error } = await supabase
    .from('distrito')
    .select('id_distrito, costo_base, radio_km, recargo_km, lat_ref, lng_ref')
    .eq('id_distrito', distritoId)
    .eq('estado', 'A')
    .maybeSingle();

  if (error) throw new Error(`DB_DISTRITO_FAIL: ${error.message}`);
  if (!distrito) throw new DeliveryError('DISTRITO_NOT_FOUND');

  const d = distrito as unknown as DistritoGPSRow;
  const costoBase = Number(d.costo_base ?? 0);
  const radioKm = Number(d.radio_km ?? 0);
  // Recargo por km fuera de radio: dato de negocio (distrito.recargo_km), nunca constante (BR-GPS-002).
  const recargoKm = Number(d.recargo_km ?? 0);

  const { data: cfg, error: cfgError } = await supabase
    .from('configuracion_negocio')
    .select('lat_local, lng_local, radio_cobertura_km')
    .eq('id', 1)
    .maybeSingle();
  if (cfgError) throw new Error(`DB_CONFIG_FAIL: ${cfgError.message}`);

  const local = cfg as unknown as ConfiguracionNegocioRow | null;

  // Sin GPS del cliente (BR-GPS-001), no se estima distancia ni se bloquea el pedido.
  if (lat === null || lng === null) {
    return calcularSugerenciaCosto({
      costoBase,
      radioKm,
      recargoKm,
      distanciaTarifaKm: null,
      distanciaCoberturaKm: null,
      radioCoberturaKm: local?.radio_cobertura_km ?? null,
    });
  }

  const calcularDistancia = async (
    latOrigen: number | null | undefined,
    lngOrigen: number | null | undefined,
  ): Promise<number | null> => {
    if (latOrigen == null || lngOrigen == null) return null;

    return calcularDistanciaHaversineKm(latOrigen, lngOrigen, lat, lng);
  };

  const [distanciaTarifaKm, distanciaCoberturaKm] = await Promise.all([
    calcularDistancia(d.lat_ref, d.lng_ref),
    calcularDistancia(local?.lat_local, local?.lng_local),
  ]);

  // La tarifa usa el centro de referencia del distrito (BR-GPS-002); el límite
  // duro de entrega se mide desde el local según la configuración del negocio.
  return calcularSugerenciaCosto({
    costoBase,
    radioKm,
    recargoKm,
    distanciaTarifaKm,
    distanciaCoberturaKm,
    radioCoberturaKm: local?.radio_cobertura_km ?? null,
  });
}

export interface ParametrosNegocioResult {
  latLocal: number | null;
  lngLocal: number | null;
  direccionLocal: string | null;
  radioCoberturaKm: number | null;
  radioPedidoQrMetros: number | null;
}

export interface TarifaDistritoResult {
  distritoId: number;
  distrito: string;
  costoBase: number;
  radioKm: number;
  recargoKm: number;
}

export async function getParametrosNegocio(): Promise<ParametrosNegocioResult> {
  const { data, error } = await supabase
    .from('configuracion_negocio')
    .select('lat_local, lng_local, direccion_local, radio_cobertura_km, radio_pedido_qr_metros')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`DB_CONFIG_FAIL: ${error.message}`);
  const c = data as unknown as ConfiguracionNegocioRow | null;
  return {
    latLocal: c?.lat_local ?? null,
    lngLocal: c?.lng_local ?? null,
    direccionLocal: c?.direccion_local ?? null,
    radioCoberturaKm: c?.radio_cobertura_km ?? null,
    radioPedidoQrMetros: c?.radio_pedido_qr_metros ?? null,
  };
}

export async function upsertParametrosNegocio(input: ParametrosNegocioUpdate, usumod: string, pc = ''): Promise<ParametrosNegocioResult> {
  const patch: Record<string, unknown> = { ...updateAudit(usumod, pc) };
  if (input.latLocal !== undefined) patch['lat_local'] = input.latLocal;
  if (input.lngLocal !== undefined) patch['lng_local'] = input.lngLocal;
  if (input.direccionLocal !== undefined) patch['direccion_local'] = input.direccionLocal;
  if (input.radioCoberturaKm !== undefined) patch['radio_cobertura_km'] = input.radioCoberturaKm;
  if (input.radioPedidoQrMetros !== undefined) patch['radio_pedido_qr_metros'] = input.radioPedidoQrMetros;
  const { error } = await supabase.from('configuracion_negocio').update(patch).eq('id', 1);
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  return getParametrosNegocio();
}

export async function listarTarifasDistrito(): Promise<TarifaDistritoResult[]> {
  const { data, error } = await supabase
    .from('distrito')
    .select('id_distrito, d_distrito, costo_base, radio_km, recargo_km')
    .eq('estado', 'A')
    .order('d_distrito', { ascending: true });
  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);
  return ((data ?? []) as unknown as DistritoGPSRow[]).map((r) => ({
    distritoId: r.id_distrito,
    distrito: r.d_distrito,
    costoBase: Number(r.costo_base ?? 0),
    radioKm: Number(r.radio_km ?? 0),
    recargoKm: Number(r.recargo_km ?? 0),
  }));
}

export async function upsertTarifaDistrito(distritoId: number, input: TarifaUpsert, usumod: string, pc = ''): Promise<TarifaDistritoResult> {
  const { data, error } = await supabase
    .from('distrito')
    .update({ costo_base: input.costoBase, radio_km: input.radioKm, recargo_km: input.recargoKm, ...updateAudit(usumod, pc) })
    .eq('id_distrito', distritoId)
    .select('id_distrito, d_distrito, costo_base, radio_km, recargo_km')
    .maybeSingle();
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  if (!data) throw new Error('DISTRITO_NOT_FOUND');
  const r = data as unknown as DistritoGPSRow;
  return {
    distritoId: r.id_distrito,
    distrito: r.d_distrito,
    costoBase: Number(r.costo_base ?? 0),
    radioKm: Number(r.radio_km ?? 0),
    recargoKm: Number(r.recargo_km ?? 0),
  };
}
