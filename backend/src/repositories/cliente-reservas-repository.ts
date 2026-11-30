import { supabase } from '../config/supabase.js';
import { capacidadMaximaMesaActiva, verificarDisponibilidad } from './reservas-repository.js';
import type { DisponibilidadMesa } from '../models/reservas.js';

export class ClienteReservaError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface ContinuacionReservaCliente {
  reservaId: number;
  mesaId: number | null;
  pedidoId: number | null;
  canalAtencion: 'QR' | 'MOZO' | null;
}

export interface MesasReservaCliente {
  mesaAsignadaId: number;
  mesas: DisponibilidadMesa[];
}

export async function listarMesasReservaCliente(
  reservaId: number,
  clienteId: number,
): Promise<MesasReservaCliente> {
  const { data: reserva, error } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, f_reserva, n_personas, situacion, f_llegada')
    .eq('id_reserva', reservaId)
    .eq('id_cliente', clienteId)
    .eq('estado', 'A')
    .maybeSingle();

  if (error) throw new Error(`DB_GET_FAIL: ${error.message}`);
  if (!reserva) throw new ClienteReservaError('RESERVA_NOT_FOUND');
  if (
    reserva.id_mesa == null
    || reserva.situacion !== 'A'
    || reserva.f_llegada == null
  ) {
    throw new ClienteReservaError('RESERVA_CONTINUAR_NO_DISPONIBLE');
  }

  const { data: pedido, error: pedidoError } = await supabase
    .from('pedido')
    .select('id_pedido')
    .eq('id_reserva', reservaId)
    .limit(1)
    .maybeSingle();
  if (pedidoError) throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);
  if (pedido) throw new ClienteReservaError('RESERVA_CONTINUAR_NO_DISPONIBLE');

  const fReserva = String(reserva.f_reserva);
  const mesas = await verificarDisponibilidad({
    fecha: fReserva.slice(0, 10),
    hora: fReserva.slice(11, 16),
    comensales: Number(reserva.n_personas),
  }, reservaId);

  return {
    mesaAsignadaId: Number(reserva.id_mesa),
    mesas,
  };
}

export async function obtenerContinuacionReservaCliente(
  reservaId: number,
  clienteId: number,
): Promise<ContinuacionReservaCliente | null> {
  const { data: reserva, error: reservaError } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, situacion, f_llegada, canal_atencion')
    .eq('id_reserva', reservaId)
    .eq('id_cliente', clienteId)
    .eq('estado', 'A')
    .maybeSingle();

  if (reservaError) throw new Error(`DB_GET_FAIL: ${reservaError.message}`);
  if (!reserva) return null;
  if (reserva.situacion !== 'A' || reserva.f_llegada == null) {
    throw new ClienteReservaError('RESERVA_CONTINUAR_NO_DISPONIBLE');
  }

  const { data: pedido, error: pedidoError } = await supabase
    .from('pedido')
    .select('id_pedido')
    .eq('id_reserva', reservaId)
    .order('id_pedido', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pedidoError) throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);
  if (pedido) {
    return {
      reservaId: Number(reserva.id_reserva),
      mesaId: reserva.id_mesa == null ? null : Number(reserva.id_mesa),
      pedidoId: Number(pedido.id_pedido),
      canalAtencion: reserva.canal_atencion === 'QR' || reserva.canal_atencion === 'MOZO'
        ? reserva.canal_atencion
        : null,
    };
  }

  if (reserva.id_mesa == null) {
    throw new ClienteReservaError('RESERVA_CONTINUAR_NO_DISPONIBLE');
  }

  return {
    reservaId: Number(reserva.id_reserva),
    mesaId: Number(reserva.id_mesa),
    pedidoId: null,
    canalAtencion: reserva.canal_atencion === 'QR' || reserva.canal_atencion === 'MOZO'
      ? reserva.canal_atencion
      : null,
  };
}

export async function cancelarReservaCliente(
  reservaId: number,
  clienteId: number,
  usuario: string,
  pc: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc('fn_cancelar_reserva_cliente', {
    p_reserva: reservaId,
    p_cliente: clienteId,
    p_usuario: usuario,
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
    if (code) throw new ClienteReservaError(code);
    throw new Error(`DB_CANCEL_FAIL: ${error.message}`);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    throw new Error('DB_CANCEL_FAIL: no se recibió la reserva cancelada');
  }
  return row as Record<string, unknown>;
}

export async function reprogramarReservaCliente(
  reservaId: number,
  clienteId: number,
  input: { fecha?: string; hora?: string; comensales?: number; mesaId?: number; observacion?: string },
  usuario: string,
  pc: string,
): Promise<Record<string, unknown>> {
  // 1. Obtener la reserva actual del cliente
  const { data: reservaActual, error: getError } = await supabase
    .from('reserva')
    .select('id_reserva, id_mesa, f_reserva, n_personas, situacion, id_cliente, estado')
    .eq('id_reserva', reservaId)
    .eq('id_cliente', clienteId)
    .eq('estado', 'A')
    .maybeSingle();

  if (getError) throw new Error(`DB_GET_FAIL: ${getError.message}`);
  if (!reservaActual) throw new ClienteReservaError('RESERVA_NOT_FOUND');

  // 2. Solo permitir reprogramar en estado P o C
  const situacion = String(reservaActual.situacion);
  if (!['P', 'C'].includes(situacion)) {
    throw new ClienteReservaError('RESERVA_ESTADO_INVALIDO');
  }

  // 3. Validar que no tenga pedido asociado
  const { data: pedidoExistente, error: pedidoError } = await supabase
    .from('pedido')
    .select('id_pedido')
    .eq('id_reserva', reservaId)
    .limit(1)
    .maybeSingle();
  if (pedidoError) throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);
  if (pedidoExistente) throw new ClienteReservaError('RESERVA_CON_PEDIDO');

  // 4. Determinar nuevos valores (mantener actual si no se envía)
  const fReservaActual = String(reservaActual.f_reserva);
  const nuevaFecha = input.fecha ?? fReservaActual.slice(0, 10);
  const nuevaHora = input.hora ?? fReservaActual.slice(11, 16);
  const nuevosComensales = input.comensales ?? Number(reservaActual.n_personas);

  // 5. Validar capacidad máxima
  const capacidadMaxima = await capacidadMaximaMesaActiva();
  if (capacidadMaxima === 0 || nuevosComensales > capacidadMaxima) {
    throw new ClienteReservaError('CAPACIDAD_SUPERIOR_A_MESA_MAXIMA');
  }

  // 6. Revalidar disponibilidad excluyendo la reserva actual
  const mesasDisponibles = await verificarDisponibilidad(
    { fecha: nuevaFecha, hora: nuevaHora, comensales: nuevosComensales },
    reservaId,
  );

  // 7. Determinar mesa final
  let mesaFinal: number | null = null;
  if (input.mesaId !== undefined) {
    const mesaElegida = mesasDisponibles.find((m) => m.mesaId === input.mesaId);
    if (!mesaElegida?.disponible) {
      throw new ClienteReservaError('MESA_NO_DISPONIBLE');
    }
    mesaFinal = input.mesaId;
  } else {
    const mesaActualId = Number(reservaActual.id_mesa);
    const mesaActualDisponible = mesasDisponibles.find((m) => m.mesaId === mesaActualId);
    if (mesaActualDisponible?.disponible) {
      mesaFinal = mesaActualId;
    } else {
      const primeraDisponible = mesasDisponibles.find((m) => m.disponible);
      if (!primeraDisponible) {
        throw new ClienteReservaError('SIN_MESAS_DISPONIBLES');
      }
      mesaFinal = primeraDisponible.mesaId;
    }
  }

  // 8. Actualizar la reserva
  const patch: Record<string, unknown> = {
    f_reserva: `${nuevaFecha}T${nuevaHora}:00`,
    n_personas: nuevosComensales,
    id_mesa: mesaFinal,
    usumod: usuario,
    pcmod: pc,
    fecmod: new Date().toISOString(),
  };
  if (input.observacion !== undefined) {
    patch.observacion = input.observacion || null;
  }

  const { data, error } = await supabase
    .from('reserva')
    .update(patch)
    .eq('id_reserva', reservaId)
    .select()
    .maybeSingle();

  if (error) {
    if (error.message.includes('conflict') || error.message.includes('duplicate')) {
      throw new ClienteReservaError('MESA_NO_DISPONIBLE');
    }
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  if (!data) throw new ClienteReservaError('RESERVA_NOT_FOUND');

  return data as unknown as Record<string, unknown>;
}
