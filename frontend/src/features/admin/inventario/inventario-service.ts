import { leerToken } from '../../auth/login/auth-service';

import { API_URL } from '../../../lib/api-url';

const BASE = `${API_URL}/inventario`;
const PRODUCTOS_BASE = `${API_URL}/productos`;

function headers(): HeadersInit {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${leerToken() ?? ''}` };
}

async function lanzar<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? 'NETWORK_ERROR');
  }
  return (await res.json()) as T;
}

export interface Movimiento {
  id: number;
  productoId: number;
  producto: string;
  tipo: string;
  cantidad: number;
  costo: number;
  motivo: string | null;
  fecha: string;
}

export interface MovimientoLista {
  data: Movimiento[];
  page: number;
  limit: number;
  total: number;
}

export interface Receta {
  id: number;
  insumoId: number;
  insumo: string;
  cantidad: number;
  unidad: string;
  estado: 'A' | 'I';
}

export interface RecetaGrupo {
  productoId: number;
  producto: string;
  estado: 'A' | 'I' | 'M';
  insumos: Receta[];
}

export interface RecetaLista {
  data: RecetaGrupo[];
  page: number;
  limit: number;
  total: number;
}

export interface OpcionProducto {
  id: number;
  nombre: string;
}

export interface StockInsumoView {
  idProducto: number;
  producto: string;
  categoriaId: number | null;
  categoria: string | null;
  clasificacion: string | null;
  stockActual: number;
  stockMinimo: number;
  unidadId: number | null;
  unidadMedida: string | null;
  estadoBajoStock: boolean;
}

export interface RecetaCostoDetalleView {
  insumo: string;
  cantidad: number;
  unidad: string;
  costoUnitario: number;
  subtotal: number;
}

export interface RecetaCostoView {
  productoId: number;
  producto: string;
  costoTotal: number;
  detalles: RecetaCostoDetalleView[];
}

export function listarPlatosParaSelect(): Promise<OpcionProducto[]> {
  return fetch(`${PRODUCTOS_BASE}?estado=A`, { headers: headers() })
    .then(async (res) => {
      if (!res.ok) throw new Error('NETWORK_ERROR');
      const data = await res.json();
      const platos = (data.data ?? data ?? []).filter((p: any) => p.tipo === 'P');
      return platos.map((p: any) => ({ id: p.id_producto || p.id, nombre: p.n_producto || p.nombre }));
    });
}

export function listarInsumosParaSelect(): Promise<OpcionProducto[]> {
  return fetch(`${PRODUCTOS_BASE}?estado=A`, { headers: headers() })
    .then(async (res) => {
      if (!res.ok) throw new Error('NETWORK_ERROR');
      const data = await res.json();
      const insumos = (data.data ?? data ?? []).filter((p: any) => p.tipo === 'I');
      return insumos.map((p: any) => ({ id: p.id_producto || p.id, nombre: p.n_producto || p.nombre }));
    });
}

export function getStockBajo(): Promise<StockInsumoView[]> {
  return fetch(`${BASE}/stock/bajo`, { headers: headers() }).then(lanzar<StockInsumoView[]>);
}

export function getStockInsumos(f: {
  productoId?: number;
  nombre?: string;
  unidadId?: number;
  ordenarPor?: 'nombre' | 'stock_actual' | 'stock_minimo';
  ordenDireccion?: 'asc' | 'desc';
}): Promise<StockInsumoView[]> {
  const q = new URLSearchParams();
  if (f.productoId) q.set('productoId', String(f.productoId));
  if (f.nombre) q.set('nombre', f.nombre);
  if (f.unidadId) q.set('unidadId', String(f.unidadId));
  if (f.ordenarPor) q.set('ordenarPor', f.ordenarPor);
  if (f.ordenDireccion) q.set('ordenDireccion', f.ordenDireccion);
  return fetch(`${BASE}/stock?${q.toString()}`, { headers: headers() }).then(lanzar<StockInsumoView[]>);
}

export function getCostoReceta(productoId: number): Promise<RecetaCostoView> {
  const q = new URLSearchParams({ productoId: String(productoId) });
  return fetch(`${BASE}/recetas/costo?${q.toString()}`, { headers: headers() }).then(lanzar<RecetaCostoView>);
}

export function listarMovimientos(f: { page: number; limit: number; productoId?: number; tipo?: string; desde?: string; hasta?: string }): Promise<MovimientoLista> {
  const q = new URLSearchParams({ page: String(f.page), limit: String(f.limit) });
  if (f.productoId) q.set('productoId', String(f.productoId));
  if (f.tipo) q.set('tipo', f.tipo);
  if (f.desde) q.set('desde', f.desde);
  if (f.hasta) q.set('hasta', f.hasta);
  return fetch(`${BASE}/movimientos?${q.toString()}`, { headers: headers() }).then(lanzar<MovimientoLista>);
}

export function crearMovimiento(input: { productoId: number; tipo: string; cantidad: number; costo?: number; motivo?: string }): Promise<Movimiento> {
  return fetch(`${BASE}/movimientos`, { method: 'POST', headers: headers(), body: JSON.stringify(input) }).then(lanzar<Movimiento>);
}

export function listarRecetas(f: { page: number; limit: number; productoId?: number }): Promise<RecetaLista> {
  const q = new URLSearchParams({ page: String(f.page), limit: String(f.limit) });
  if (f.productoId) q.set('productoId', String(f.productoId));
  return fetch(`${BASE}/recetas?${q.toString()}`, { headers: headers() }).then(lanzar<RecetaLista>);
}

export function crearReceta(input: { productoId: number; insumos: { insumoId: number; cantidad: number }[] }): Promise<number> {
  return fetch(`${BASE}/recetas`, { method: 'POST', headers: headers(), body: JSON.stringify(input) }).then(lanzar<number>);
}

export function actualizarReceta(id: number, input: { insumos: { insumoId: number; cantidad: number }[] }): Promise<number> {
  return fetch(`${BASE}/recetas/${id}`, {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify(input),
  }).then(lanzar<number>);
}

export function actualizarEstadoReceta(id: number, estado: 'A' | 'I'): Promise<RecetaGrupo> {
  return fetch(`${BASE}/recetas/${id}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ estado }),
  }).then(lanzar<RecetaGrupo>);
}
