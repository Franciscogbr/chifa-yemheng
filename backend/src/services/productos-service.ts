import type { Producto, ProductoLista } from '../models/producto.js';
import { ProductoError } from '../models/producto.js';
import type {
  ProductoCreate,
  ProductoEstado,
  ProductoQuery,
  ProductoUpdate,
} from '../schemas/producto.js';
import {
  actualizarProducto,
  auditar,
  categoriaActivaParaTipo,
  crearProducto,
  listarClasificacionesInsumos,
  listarProductos,
  obtenerProducto,
} from '../repositories/productos-repository.js';

export function listarService(q: ProductoQuery): Promise<ProductoLista> {
  return listarProductos(q);
}

export function listarClasificacionesService(): Promise<string[]> {
  return listarClasificacionesInsumos();
}

export async function obtenerService(id: number): Promise<Producto> {
  const prod = await obtenerProducto(id);
  if (!prod) {
    throw new ProductoError('NOT_FOUND');
  }
  return prod;
}

export async function crearService(
  input: ProductoCreate,
  idUsuario: number,
  logeo: string,
  pc = '',
): Promise<Producto> {
  if (!(await categoriaActivaParaTipo(input.categoriaId, input.tipo))) {
    throw new ProductoError('CATEGORIA_INVALIDA');
  }
  const prod = await crearProducto(input, logeo, pc);
  await auditar(idUsuario, 'CREAR_PRODUCTO', prod.id, prod.nombre);
  return prod;
}

export async function actualizarService(
  id: number,
  input: ProductoUpdate,
  idUsuario: number,
  logeo: string,
  pc = '',
): Promise<Producto> {
  const actual = await obtenerProducto(id);
  if (!actual) {
    throw new ProductoError('NOT_FOUND');
  }
  const tipo = input.tipo ?? actual.tipo;
  const categoriaId = input.categoriaId ?? actual.categoriaId;
  if (
    (input.categoriaId !== undefined || input.tipo !== undefined) &&
    !(await categoriaActivaParaTipo(categoriaId, tipo))
  ) {
    throw new ProductoError('CATEGORIA_INVALIDA');
  }
  if ((tipo !== 'I' && input.clasificacion) || (tipo !== 'P' && input.tiempo && input.tiempo > 0)) {
    throw new ProductoError('VALIDATION_ERROR');
  }
  const prod = await actualizarProducto(id, { ...input, tipo }, logeo, pc);
  if (!prod) {
    throw new ProductoError('NOT_FOUND');
  }
  await auditar(idUsuario, 'EDITAR_PRODUCTO', id, prod.nombre);
  return prod;
}

export async function cambiarEstadoService(
  id: number,
  input: ProductoEstado,
  idUsuario: number,
  logeo: string,
  pc = '',
): Promise<Producto> {
  const actual = await obtenerProducto(id);
  if (!actual) {
    throw new ProductoError('NOT_FOUND');
  }
  const prod = await actualizarProducto(id, { estado: input.estado }, logeo, pc);
  if (!prod) {
    throw new ProductoError('NOT_FOUND');
  }
  await auditar(
    idUsuario,
    input.estado === 'A' ? 'ACTIVAR_PRODUCTO' : 'DESACTIVAR_PRODUCTO',
    id,
    prod.nombre,
  );
  return prod;
}
