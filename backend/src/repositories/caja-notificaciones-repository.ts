import { supabase } from '../config/supabase.js';

export interface NotificacionPagoDigitalCaja {
  idNotificacion: number;
  idVenta: number;
  idPedido: number;
  metodoPago: string;
  monto: number;
  fechaPago: string;
}

interface NotificacionPagoDigitalRow {
  id_notificacion: number | string;
  id_venta: number | string;
  id_pedido: number | string;
  metodo_pago: string;
  monto: number | string;
  fecha_pago: string;
}

export async function listarNotificacionesPagoDigitalCaja(
  usuarioId: number,
): Promise<NotificacionPagoDigitalCaja[]> {
  const { data, error } = await supabase.rpc('fn_listar_notificaciones_caja_pagos_digitales', {
    p_id_usuario: usuarioId,
  });
  if (error) throw new Error(`DB_LIST_FAIL: ${error.message}`);

  return ((data ?? []) as NotificacionPagoDigitalRow[]).map((row) => ({
    idNotificacion: Number(row.id_notificacion),
    idVenta: Number(row.id_venta),
    idPedido: Number(row.id_pedido),
    metodoPago: row.metodo_pago,
    monto: Number(row.monto),
    fechaPago: row.fecha_pago,
  }));
}

export async function marcarNotificacionPagoDigitalCajaLeida(
  notificacionId: number,
  usuarioId: number,
): Promise<void> {
  const { data, error } = await supabase
    .from('notificacion_caja_pago_digital_delivery')
    .select('id_notificacion')
    .eq('id_notificacion', notificacionId)
    .maybeSingle();
  if (error) throw new Error(`DB_GET_FAIL: ${error.message}`);
  if (!data) throw new Error('NOTIFICACION_NO_ENCONTRADA');

  const { error: readError } = await supabase
    .from('notificacion_caja_pago_digital_delivery_leida')
    .upsert(
      { id_notificacion: notificacionId, id_usuario: usuarioId },
      { onConflict: 'id_notificacion,id_usuario', ignoreDuplicates: true },
    );
  if (readError) throw new Error(`DB_UPDATE_FAIL: ${readError.message}`);
}
