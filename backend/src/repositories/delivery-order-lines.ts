import { supabase } from '../config/supabase.js';
import type { PedidoCombo, PedidoItem } from '../models/delivery.js';

interface DetallePedidoRow {
  id_producto: number;
  cantidad: number;
  precio_unitario: number;
  descuento: number | null;
  sub_total: number | null;
  nota_cocina: string | null;
  producto: { n_producto: string } | { n_producto: string }[] | null;
}

interface PedidoComboRow {
  id_pedido_combo: number;
  id_combo: number;
  nombre_combo: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
}

export async function listarLineasDelivery(pedidoId: number): Promise<{
  items: PedidoItem[];
  combos: PedidoCombo[];
}> {
  const [detallesResult, combosResult] = await Promise.all([
    supabase
      .from('detalle_pedido')
      .select('id_producto, cantidad, precio_unitario, descuento, sub_total, nota_cocina, producto:producto!fk_detpedido_producto(n_producto)')
      .eq('id_pedido', pedidoId)
      .eq('estado', 'A')
      .eq('es_cortesia', 'N')
      .neq('estado_preparacion', 'A')
      .is('id_pedido_combo', null),
    supabase
      .from('pedido_combo')
      .select('id_pedido_combo, id_combo, nombre_combo, cantidad, precio_unitario, subtotal')
      .eq('id_pedido', pedidoId)
      .eq('estado', 'A')
      .order('id_pedido_combo', { ascending: true }),
  ]);

  if (detallesResult.error) {
    throw new Error(`DB_DELIVERY_ITEMS_FAIL: ${detallesResult.error.message}`);
  }
  if (combosResult.error) {
    throw new Error(`DB_DELIVERY_COMBOS_FAIL: ${combosResult.error.message}`);
  }

  const items = ((detallesResult.data ?? []) as unknown as DetallePedidoRow[]).map((row) => {
    const producto = Array.isArray(row.producto) ? row.producto[0] : row.producto;
    const cantidad = Number(row.cantidad);
    const precioUnitario = Number(row.precio_unitario);
    const descuento = Number(row.descuento ?? 0);
    return {
      idProducto: Number(row.id_producto),
      nombre: producto?.n_producto ?? `Producto #${row.id_producto}`,
      cantidad,
      precioUnitario,
      descuento,
      subTotal: Number(row.sub_total ?? cantidad * precioUnitario - descuento),
      nota: row.nota_cocina,
    };
  });

  const combos = ((combosResult.data ?? []) as unknown as PedidoComboRow[]).map((row) => ({
    idPedidoCombo: Number(row.id_pedido_combo),
    idCombo: Number(row.id_combo),
    nombre: row.nombre_combo,
    cantidad: Number(row.cantidad),
    precioUnitario: Number(row.precio_unitario),
    subTotal: Number(row.subtotal),
  }));

  return { items, combos };
}
