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
  unidad: string;
  stock: number;
  tipo: 'P' | 'B' | 'I';
}

interface ProductoListaResponse {
  data: { id: number; nombre: string; unidad: string; stock: number; tipo: 'P' | 'B' | 'I' }[];
  page: number;
  limit: number;
  total: number;
}

async function listarProductosActivosPorTipo(tipo: 'P' | 'B' | 'I'): Promise<OpcionProducto[]> {
  const limit = 100;
  const opciones: OpcionProducto[] = [];
  let page = 1;
  let total = 0;

  do {
    const query = new URLSearchParams({
      estado: 'A',
      tipo,
      page: String(page),
      limit: String(limit),
    });
    const response = await fetch(`${PRODUCTOS_BASE}?${query.toString()}`, { headers: headers() });
    const productos = await lanzar<ProductoListaResponse>(response);
    total = productos.total;
    opciones.push(...productos.data.map(({ id, nombre, unidad, stock, tipo: tipoProducto }) => ({
      id,
      nombre,
      unidad: unidad ?? '',
      stock: Number(stock ?? 0),
      tipo: tipoProducto,
    })));
    page += 1;
  } while (opciones.length < total && opciones.length > 0);

  return opciones;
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

export function listarProductosParaReceta(): Promise<OpcionProducto[]> {
  return Promise.all([
    listarProductosActivosPorTipo('P'),
    listarProductosActivosPorTipo('B'),
  ]).then(([preparados, bebidas]) =>
    [...preparados, ...bebidas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
  );
}

export function listarInsumosParaSelect(): Promise<OpcionProducto[]> {
  return listarProductosActivosPorTipo('I');
}

export function getCostoReceta(productoId: number): Promise<RecetaCostoView> {
  const q = new URLSearchParams({ productoId: String(productoId) });
  return fetch(`${BASE}/recetas/costo?${q.toString()}`, { headers: headers() }).then(lanzar<RecetaCostoView>);
}

export function listarRecetas(f: { page: number; limit: number; productoId?: number; texto?: string; tipo?: 'P' | 'B'; estado?: 'A' | 'I' }): Promise<RecetaLista> {
  const q = new URLSearchParams({ page: String(f.page), limit: String(f.limit) });
  if (f.productoId) q.set('productoId', String(f.productoId));
  if (f.texto) q.set('texto', f.texto);
  if (f.tipo) q.set('tipo', f.tipo);
  if (f.estado) q.set('estado', f.estado);
  return fetch(`${BASE}/recetas?${q.toString()}`, { headers: headers() }).then(lanzar<RecetaLista>);
}

export function crearReceta(input: { productoId: number; insumos: { insumoId: number; cantidad: number }[] }): Promise<number> {
  return fetch(`${BASE}/recetas`, { method: 'POST', headers: headers(), body: JSON.stringify(input) }).then(lanzar<number>);
}

export function reemplazarReceta(productoId: number, insumos: { insumoId: number; cantidad: number }[]): Promise<number> {
  return fetch(`${BASE}/recetas/${productoId}`, {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify({ insumos }),
  }).then(lanzar<number>);
}

export function actualizarEstadoReceta(productoId: number, estado: 'A' | 'I'): Promise<RecetaGrupo> {
  return fetch(`${BASE}/recetas/${productoId}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ estado }),
  }).then(lanzar<RecetaGrupo>);
}
