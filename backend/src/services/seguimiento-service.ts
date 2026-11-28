import type { Delivery, DeliveryLista } from '../models/delivery.js';
import type { SeguimientoFiltros } from '../repositories/seguimiento-repository.js';
import { listarSeguimiento, iniciarRutaStaff, confirmarEntregaStaff, anularDelivery, getUbicacionSeguimiento } from '../repositories/seguimiento-repository.js';
import { DeliveryError } from '../models/delivery.js';
import { supabase } from '../config/supabase.js';
import { ejecutarVentaDeliveryAtomic } from './repartidor-service.js';

export async function listarSeguimientoService(f: SeguimientoFiltros): Promise<DeliveryLista> {
  return listarSeguimiento(f);
}

export async function iniciarRutaStaffService(id: number, usumod: string, pc?: string): Promise<Delivery> {
  const r = await iniciarRutaStaff(id, usumod, pc);
  if (!r) throw new DeliveryError('NOT_FOUND');
  return r;
}

export async function confirmarEntregaStaffService(id: number, usumod: string, pc?: string): Promise<Delivery> {
  const { data: delivery, error: deliveryError } = await supabase
    .from('pedido_delivery')
    .select('id_pedido, situacion')
    .eq('id_pedidodelivery', id)
    .eq('estado', 'A')
    .maybeSingle();

  if (deliveryError) throw new Error(`DB_GET_FAIL: ${deliveryError.message}`);
  if (!delivery) throw new DeliveryError('NOT_FOUND');
  if (delivery.situacion !== 'R') throw new DeliveryError('INVALID_STATE');

  const { data: venta, error: ventaError } = await supabase
    .from('venta')
    .select('id_venta')
    .eq('id_pedido', delivery.id_pedido)
    .eq('estado', 'A')
    .eq('anulada', 'N')
    .maybeSingle();

  if (ventaError) throw new Error(`DB_VENTA_EXISTENTE_FAIL: ${ventaError.message}`);
  if (!venta) throw new DeliveryError('VENTA_NO_EXISTE');

  const r = await confirmarEntregaStaff(id, usumod, pc);
  if (!r) throw new DeliveryError('NOT_FOUND');
  return r;
}

export async function anularDeliveryService(id: number, motivo: string, usumod: string, pc?: string): Promise<Delivery> {
  const r = await anularDelivery(id, motivo, usumod, pc);
  if (!r) throw new DeliveryError('NOT_FOUND');
  return r;
}

export async function getUbicacionSeguimientoService(id: number) {
  const r = await getUbicacionSeguimiento(id);
  if (!r) throw new DeliveryError('NOT_FOUND');
  return r;
}

export async function registrarVentaStaffService(
  id: number,
  monto: number,
  metodoPago: string,
  referencia: string | null,
  usumod: string,
  pc?: string,
): Promise<{ idVenta: number; idPago: number; montoPagado: number; metodoPago: string; estado: Delivery['estado']; montoPorCobrar: number }> {
  const { data: delivery, error } = await supabase
    .from('pedido_delivery')
    .select('id_pedidodelivery, id_empleado, situacion')
    .eq('id_pedidodelivery', id)
    .eq('estado', 'A')
    .maybeSingle();

  if (error) throw new Error(`DB_GET_FAIL: ${error.message}`);
  if (!delivery) throw new DeliveryError('NOT_FOUND');

  const d = delivery as unknown as {
    id_pedidodelivery: number;
    id_empleado: number | null;
    situacion: string;
  };

  if (!d.id_empleado) {
    throw new DeliveryError('INVALID_STATE');
  }

  return ejecutarVentaDeliveryAtomic(id, d.id_empleado, monto, metodoPago, referencia, usumod, pc);
}