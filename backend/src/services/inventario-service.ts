import type { MovimientoCreate, MovimientoQuery, RecetaCostoQuery, RecetaCreate, RecetaEstado, RecetaQuery, RecetaReplace, StockQuery } from '../schemas/inventario.js';
import {
  actualizarEstadoReceta,
  crearMovimiento,
  guardarRecetaCompleta,
  getStockInsumos,
  listarMovimientos,
  listarRecetas,
} from '../repositories/inventario-repository.js';
import { obtenerProducto } from '../repositories/productos-repository.js';
import { InventarioError, type RecetaCostoDetalle, type RecetaCostoResultado, type StockInsumo } from '../models/inventario.js';

export async function listarMovimientosService(q: MovimientoQuery) {
  return listarMovimientos(q);
}
export async function crearMovimientoService(input: MovimientoCreate, usuarioId: number, usucre: string, pc?: string) {
  try {
    return await crearMovimiento(input, usuarioId, usucre, pc);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('PRODUCTO_INVALIDO')) throw new InventarioError('PRODUCTO_INVALIDO');
    if (msg.includes('STOCK_INSUFICIENTE')) throw new InventarioError('STOCK_INSUFICIENTE');
    if (msg.includes('STOCK_RESERVADO')) throw new InventarioError('STOCK_RESERVADO');
    if (msg.includes('STOCK_NO_CONTROLADO')) throw new InventarioError('STOCK_NO_CONTROLADO');
    throw err;
  }
}
export async function listarRecetasService(q: RecetaQuery) {
  return listarRecetas(q);
}
export async function crearRecetaService(input: RecetaCreate, usucre: string, pc?: string) {
  try {
    return await guardarRecetaCompleta(input, usucre, pc, true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('INSUMO_INVALIDO')) throw new InventarioError('INSUMO_INVALIDO');
    if (msg.includes('PRODUCTO_INVALIDO')) throw new InventarioError('PRODUCTO_INVALIDO');
    if (msg.includes('RECETA_EXISTENTE')) throw new InventarioError('RECETA_DUPLICADA');
    throw err;
  }
}

export async function reemplazarRecetaService(productoId: number, input: RecetaReplace, usumod: string, pc?: string) {
  try {
    return await guardarRecetaCompleta({ ...input, productoId }, usumod, pc);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('INSUMO_INVALIDO')) throw new InventarioError('INSUMO_INVALIDO');
    if (msg.includes('PRODUCTO_INVALIDO')) throw new InventarioError('PRODUCTO_INVALIDO');
    throw err;
  }
}

export async function actualizarRecetaService(productoId: number, input: RecetaEstado, usumod: string, pc?: string) {
  try {
    const receta = await actualizarEstadoReceta(productoId, input, usumod, pc);
    if (!receta) throw new InventarioError('NOT_FOUND');
    return receta;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('RECETA_DUPLICADA')) throw new InventarioError('RECETA_DUPLICADA');
    if (msg.includes('PRODUCTO_INVALIDO')) throw new InventarioError('PRODUCTO_INVALIDO');
    if (msg.includes('INSUMO_INVALIDO')) throw new InventarioError('INSUMO_INVALIDO');
    if (msg.includes('RECETA_SIN_INSUMOS_ACTIVOS')) throw new InventarioError('RECETA_SIN_INSUMOS_ACTIVOS');
    if (msg.includes('RECETA_NO_CONFIGURADA')) throw new InventarioError('NOT_FOUND');
    throw err;
  }
}

export async function getStockInsumosService(q: StockQuery): Promise<StockInsumo[]> {
  return getStockInsumos(q);
}

export async function getCostoRecetaService(q: RecetaCostoQuery): Promise<RecetaCostoResultado> {
  const { data: grupos } = await listarRecetas({ page: 1, limit: 1, productoId: q.productoId });

  const grupo = grupos[0];
  const insumosActivos = grupo?.insumos.filter((insumo) => insumo.estado === 'A') ?? [];
  if (!grupo || insumosActivos.length === 0) {
    throw new Error('RECETA_NO_ENCONTRADA');
  }

  const detalles: RecetaCostoDetalle[] = [];
  let costoTotal = 0;

  for (const receta of insumosActivos) {
    const insumo = await obtenerProducto(receta.insumoId);
    if (!insumo) {
      continue;
    }
    const subtotal = Number(insumo.costo) * Number(receta.cantidad);
    costoTotal += subtotal;
    detalles.push({
      insumoId: insumo.id,
      insumo: insumo.nombre,
      cantidad: Number(receta.cantidad),
      unidad: insumo.unidad,
      costoUnitario: Number(insumo.costo),
      subtotal,
    });
  }

  return {
    productoId: grupo.productoId,
    producto: grupo.producto,
    costoTotal,
    detalles,
  };
}
