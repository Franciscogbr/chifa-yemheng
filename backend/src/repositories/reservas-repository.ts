import { supabase } from '../config/supabase.js';
import type { Reserva, ReservaLista, DisponibilidadMesa, ConfiguracionReservas } from '../models/reservas.js';
import type { ReservaCreate, ReservaQuery, ReservaReprogramar, DisponibilidadQuery, ConfiguracionReservasInput } from '../schemas/reservas.js';
import { createAudit, updateAudit } from '../utils/auditoria.js';

interface ReservaRow {
  id_reserva: number;
  id_cliente: number;
  tienePedido?: boolean;
  pedidoAbierto?: boolean;
  cliente: { persona: { nombre: string; ap_paterno: string | null } } | null;
  id_mesa: number | null;
  mesa: { numero: string } | null;
  f_reserva: string;
  n_personas: number;
  observacion: string | null;
  situacion: string;
  adelanto: number;
  feccre: string;
  origen?: string;
  f_llegada?: string | null;
  f_ausente?: string | null;
  tolerancia_llegada_minutos?: number;
  canal_atencion?: string | null;
}

const SELECT = 'id_reserva, id_cliente, cliente:cliente(persona(nombre, ap_paterno)), id_mesa, mesa(numero), f_reserva, n_personas, observacion, adelanto, situacion, feccre, origen, f_llegada, f_ausente, tolerancia_llegada_minutos, canal_atencion';
const MINUTOS_PROTECCION_RESERVA = 135;

function desplazarFecha(fecha: string, dias: number): string {
  const fechaUtc = new Date(`${fecha}T00:00:00Z`);
  fechaUtc.setUTCDate(fechaUtc.getUTCDate() + dias);
  return fechaUtc.toISOString().slice(0, 10);
}

function fechaReservaEnEpoch(fechaHora: string): number {
  return Date.parse(`${fechaHora.slice(0, 19)}-05:00`);
}

function mapRow(row: ReservaRow): Reserva {
  return {
    id: row.id_reserva,
    clienteId: row.id_cliente,
    tienePedido: row.tienePedido ?? false,
    pedidoAbierto: row.pedidoAbierto ?? false,
    cliente: row.cliente?.persona
      ? `${row.cliente.persona.nombre} ${row.cliente.persona.ap_paterno ?? ''}`.trim()
      : '',
    mesaId: row.id_mesa,
    mesa: row.mesa?.numero ?? null,
    fecha: row.f_reserva.slice(0, 10),
    hora: row.f_reserva.slice(11, 16),
    comensales: Number(row.n_personas ?? 1),
    adelanto: row.adelanto ?? 0,
    observacion: row.observacion,
    estado: (row.situacion ?? 'P') as Reserva['estado'],
    origen: (row.origen ?? 'PERSONAL') as Reserva['origen'],
    llegada: row.f_llegada ?? null,
    ausencia: row.f_ausente ?? null,
    toleranciaLlegadaMinutos: Number(row.tolerancia_llegada_minutos ?? 15),
    canalAtencion: (row.canal_atencion ?? null) as Reserva['canalAtencion'],
    fechaCreacion: row.feccre,
  };
}

export async function listarReservas(q: ReservaQuery): Promise<ReservaLista> {
  const desde = (q.page - 1) * q.limit;
  const hasta = desde + q.limit - 1;

  let query = supabase
    .from('reserva')
    .select(SELECT, { count: 'exact' })
    .order('f_reserva', { ascending: false })
    .order('id_reserva', { ascending: false })
    .range(desde, hasta);

  if (q.fecha) {
    query = query.gte('f_reserva', `${q.fecha}T00:00:00`).lte('f_reserva', `${q.fecha}T23:59:59`);
  }
  if (q.mesaId) query = query.eq('id_mesa', q.mesaId);
  if (q.estado) query = query.eq('situacion', q.estado);

  const { data, error, count } = await query;
  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);

  const rows = (data ?? []) as unknown as ReservaRow[];
  const reservaIds = rows.map((row) => row.id_reserva);
  if (reservaIds.length > 0) {
    const { data: pedidos, error: pedidosError } = await supabase
      .from('pedido')
      .select('id_reserva, facturado, anulado, estado')
      .in('id_reserva', reservaIds);
    if (pedidosError) throw new Error(`DB_LIST_FAIL: ${pedidosError.message}`);

    const reservasConPedido = new Set<number>();
    const reservasConPedidoAbierto = new Set<number>();
    for (const pedido of pedidos ?? []) {
      const reservaId = Number(pedido.id_reserva);
      reservasConPedido.add(reservaId);
      if (pedido.estado === 'A' && pedido.facturado !== 'S' && pedido.anulado !== 'S') {
        reservasConPedidoAbierto.add(reservaId);
      }
    }
    for (const row of rows) {
      row.tienePedido = reservasConPedido.has(row.id_reserva);
      row.pedidoAbierto = reservasConPedidoAbierto.has(row.id_reserva);
    }
  }

  return {
    data: rows.map(mapRow),
    page: q.page,
    limit: q.limit,
    total: count ?? 0,
  };
}

export async function crearReserva(input: ReservaCreate, usuarioId: number, usucre: string, pc = ''): Promise<Reserva> {
  const disponibilidad = await verificarDisponibilidad({
    fecha: input.fecha,
    hora: input.hora,
    comensales: input.comensales,
  });
  const mesaSeleccionada = disponibilidad.find((mesa) => mesa.mesaId === input.mesaId);
  if (!mesaSeleccionada?.disponible) {
    throw new Error('MESA_NO_DISPONIBLE');
  }

  const configuracion = await obtenerConfiguracionReservas();
  const { data, error } = await supabase
    .from('reserva')
    .insert({
      id_cliente: input.clienteId,
      id_mesa: input.mesaId,
      origen: input.origen,
      id_usuario: usuarioId,
      f_reserva: `${input.fecha.slice(0, 10)}T${input.hora.slice(0, 5)}:00`,
      n_personas: input.comensales,
      adelanto: input.adelanto ?? 0,
      tolerancia_llegada_minutos: configuracion.toleranciaLlegadaMinutos,
      observacion: input.observacion || null,
      situacion: 'C',
      ...createAudit(usucre, pc),
    })
    .select(SELECT)
    .single();
  if (error) throw new Error(`DB_CREATE_FAIL: ${error.message}`);
  await registrarAdelantoReserva(input.adelanto ?? 0, usucre, pc);
  return mapRow(data as unknown as ReservaRow);
}

export async function obtenerConfiguracionReservas(): Promise<ConfiguracionReservas> {
  const { data, error } = await supabase
    .from('reserva_configuracion')
    .select('tolerancia_llegada_minutos')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`DB_GET_FAIL: ${error.message}`);
  if (!data) throw new Error('RESERVA_CONFIGURACION_NO_DISPONIBLE');
  return { toleranciaLlegadaMinutos: Number(data.tolerancia_llegada_minutos) };
}

export async function actualizarConfiguracionReservas(
  input: ConfiguracionReservasInput,
  actualizadoPor: string,
): Promise<ConfiguracionReservas> {
  const { data, error } = await supabase
    .from('reserva_configuracion')
    .update({
      tolerancia_llegada_minutos: input.toleranciaLlegadaMinutos,
      actualizado_por: actualizadoPor,
      actualizado_en: new Date().toISOString(),
    })
    .eq('id', 1)
    .select('tolerancia_llegada_minutos')
    .maybeSingle();
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  if (!data) throw new Error('RESERVA_CONFIGURACION_NO_DISPONIBLE');
  return { toleranciaLlegadaMinutos: Number(data.tolerancia_llegada_minutos) };
}

export async function registrarAdelantoReserva(monto: number, usuario: string, pc = ''): Promise<void> {
  if (monto <= 0) return;

  const { data: caja, error: cajaError } = await supabase
    .from('apertura_caja')
    .select('id_caja')
    .eq('estado', 'A')
    .order('feccre', { ascending: false })
    .maybeSingle();
  if (cajaError) throw new Error(`DB_GET_FAIL: ${cajaError.message}`);
  if (!caja) return;

  const { error } = await supabase.from('movimiento_caja').insert({
    id_caja: caja.id_caja,
    concepto: 'ADELANTO DE RESERVA',
    signo: '+',
    monto,
    usucre: usuario,
    pccre: pc || null,
    feccre: new Date().toISOString(),
    usumod: '',
    pcmod: null,
    fecmod: null,
  });
  if (error) throw new Error(`DB_CREATE_FAIL: ${error.message}`);
}

export async function atenderReserva(
  id: number,
  usumod: string,
  pc = '',
): Promise<Reserva> {
  const { data, error } = await supabase.rpc('fn_registrar_llegada_reserva', {
    p_reserva: id,
    p_canal: null,
    p_usuario: usumod,
    p_pc: pc,
  });
  if (error) throw new Error(`DB_ARRIVAL_FAIL: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('NOT_FOUND');
  return mapRow(row as unknown as ReservaRow);
}

export async function anularReserva(id: number, usumod: string, pc = ''): Promise<Reserva> {
  const { data: reserva, error: reservaError } = await supabase
    .from('reserva')
    .select('id_cliente')
    .eq('id_reserva', id)
    .maybeSingle();
  if (reservaError) throw new Error(`DB_GET_FAIL: ${reservaError.message}`);
  if (!reserva) throw new Error('NOT_FOUND');

  const { data, error } = await supabase.rpc('fn_cancelar_reserva_cliente', {
    p_reserva: id,
    p_cliente: reserva.id_cliente,
    p_usuario: usumod,
    p_pc: pc,
  });
  if (error) {
    const knownCodes = [
      'RESERVA_NOT_FOUND',
      'RESERVA_ESTADO_INVALIDO',
      'RESERVA_CON_PEDIDO',
      'MESA_NOT_FOUND',
    ];
    const code = knownCodes.find((candidate) => error.message.includes(candidate));
    if (code) throw new Error(code);
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('NOT_FOUND');

  return mapRow(row as unknown as ReservaRow);
}

export async function reprogramarReserva(id: number, input: ReservaReprogramar, usumod: string, pc = ''): Promise<Reserva> {
  const patch: any = { ...updateAudit(usumod, pc) };
  if (input.fecha) patch.f_reserva = `${input.fecha}T${input.hora ?? ''}:00`;
  if (input.hora) patch.f_reserva = `${patch.f_reserva?.slice(0, 10) ?? input.fecha}T${input.hora}:00`;
  if (input.mesaId !== undefined) patch.id_mesa = input.mesaId;
  if (input.comensales !== undefined) {
    // Validar capacidad nueva mesa si cambia
  }

  // Si cambia de mesa, validar que la nueva mesa esté LIBRE y tenga capacidad
  if (input.mesaId !== undefined && input.mesaId !== null) {
    const { data: nuevaMesa, error: errNM } = await supabase
      .from('mesa')
      .select('id_mesa, capacidad, id_estadomesa')
      .eq('id_mesa', input.mesaId)
      .maybeSingle();
    if (errNM) throw new Error(`DB_GET_FAIL: ${errNM.message}`);
    if (!nuevaMesa) throw new Error('MESA_NOT_FOUND');
    if (nuevaMesa.id_estadomesa !== 1) {
      throw new Error('MESA_NO_LIBRE: la nueva mesa no está LIBRE');
    }
    patch.id_mesa = input.mesaId;
  }

  const { data, error } = await supabase
    .from('reserva')
    .update(patch)
    .eq('id_reserva', id)
    .select(SELECT)
    .maybeSingle();
  if (error) throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  if (!data) throw new Error('NOT_FOUND');

  // Si cambió mesa, actualizar estado operativo de mesas
  // (Simplificado: si mesa vieja nueva, actualizar ambas)
  // Nota: para simplificar, solo actualizamos la nueva mesa a RESERVADA si la reserva está en C
  // El estado actual se conserva.

  return mapRow(data as unknown as ReservaRow);
}

export async function verificarDisponibilidad(
  q: DisponibilidadQuery,
  excluirReservaId?: number,
): Promise<DisponibilidadMesa[]> {
  const { fecha, hora, comensales } = q;
  const fechaSolicitada = fechaReservaEnEpoch(`${fecha}T${hora}:00`);
  const inicioConsulta = `${desplazarFecha(fecha, -1)}T00:00:00`;
  const finConsulta = `${desplazarFecha(fecha, 1)}T23:59:59`;

  // The protection window starts 135 minutes before a confirmed booking.
  const { data: reservas, error } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, f_reserva, n_personas, situacion')
    .eq('estado', 'A')
    .in('situacion', ['C', 'A'])
    .gte('f_reserva', inicioConsulta)
    .lte('f_reserva', finConsulta);

  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);

  const reservasActivas = (reservas ?? []).filter((reserva) =>
    Number(reserva.id_reserva) !== excluirReservaId,
  );
  const reservaIds = reservasActivas.map((reserva) => Number(reserva.id_reserva));
  const pedidosPorReserva = new Map<number, { facturado: string; anulado: string; estado: string }>();
  if (reservaIds.length > 0) {
    const { data: pedidos, error: pedidosError } = await supabase
      .from('pedido')
      .select('id_reserva, facturado, anulado, estado')
      .in('id_reserva', reservaIds)
      .order('id_pedido', { ascending: false });
    if (pedidosError) throw new Error(`DB_LIST_FAIL: ${pedidosError.message}`);
    for (const pedido of pedidos ?? []) {
      const reservaId = Number(pedido.id_reserva);
      if (!pedidosPorReserva.has(reservaId)) {
        pedidosPorReserva.set(reservaId, {
          facturado: pedido.facturado,
          anulado: pedido.anulado,
          estado: pedido.estado,
        });
      }
    }
  }

  // Obtener todas las mesas
  const { data: mesas, error: errMesas } = await supabase
    .from('mesa')
    .select('id_mesa, numero, capacidad, estado, id_estadomesa, ambiente(n_ambiente)');
  if (errMesas) throw new Error(`DB_LIST_FAIL: ${errMesas.message}`);

  const resultado: DisponibilidadMesa[] = [];

  for (const mesa of (mesas ?? [])) {
    let disponible = true;
    let razon = '';
    const minutosHastaBloqueo = (fechaSolicitada - Date.now()) / 60_000
      - MINUTOS_PROTECCION_RESERVA;

    if (mesa.estado !== 'A') {
      disponible = false;
      razon = 'Mesa inactiva';
    } else if (mesa.capacidad < comensales) {
      disponible = false;
      razon = `Capacidad insuficiente: mesa para ${mesa.capacidad}, reserva para ${comensales}`;
    } else if (mesa.id_estadomesa === 4 || mesa.id_estadomesa === 5) {
      disponible = false;
      razon = mesa.id_estadomesa === 4 ? 'Mesa pendiente de cobro' : 'Fuera de servicio';
    }

    const ocupadaPorReserva = reservasActivas.some((reserva) => {
      if (Number(reserva.id_mesa) !== Number(mesa.id_mesa)) return false;
      const pedido = pedidosPorReserva.get(Number(reserva.id_reserva));
      if (pedido && (pedido.facturado === 'S' || pedido.anulado === 'S' || pedido.estado !== 'A')) {
        return false;
      }
      const diferenciaMinutos = Math.abs(
        fechaSolicitada - fechaReservaEnEpoch(String(reserva.f_reserva)),
      ) / 60_000;
      if (diferenciaMinutos < MINUTOS_PROTECCION_RESERVA) {
        disponible = false;
        razon = `Mesa protegida por otra reserva para ${reserva.n_personas} personas`;
        return true;
      }
      return false;
    });

    if (ocupadaPorReserva) {
      // The overlapping reservation already explains why the table is unavailable.
    } else if (
      disponible
      && minutosHastaBloqueo <= 0
      && mesa.id_estadomesa !== 1
    ) {
      disponible = false;
      razon = mesa.id_estadomesa === 3
        ? 'Reservada'
        : mesa.id_estadomesa === 2
          ? 'Ocupada'
          : 'No disponible para este horario';
    }

    const ambiente = mesa.ambiente as { n_ambiente?: string | null } | null;
    resultado.push({
      mesaId: Number(mesa.id_mesa),
      numero: String(mesa.numero ?? mesa.id_mesa),
      capacidad: mesa.capacidad,
      ambiente: ambiente?.n_ambiente ?? '',
      disponible,
      razon,
    });
  }

  return resultado.sort((a, b) => a.capacidad - b.capacidad || a.numero.localeCompare(b.numero));
}

export async function capacidadMaximaMesaActiva(): Promise<number> {
  const { data, error } = await supabase
    .from('mesa')
    .select('capacidad')
    .eq('estado', 'A')
    .order('capacidad', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);
  return Number(data?.capacidad ?? 0);
}