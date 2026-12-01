import type { TipoProducto } from '../productos/productos-types';

export type EstadoRegistro = 'A' | 'I';

export interface Categoria {
  id: number;
  nombre: string;
  descripcion: string | null;
  tipoProducto: TipoProducto | null;
  estado: EstadoRegistro;
  productosAsociados: number;
  fCreacion: string;
}

export interface CategoriaLista {
  data: Categoria[];
  page: number;
  limit: number;
  total: number;
}

export interface CategoriaForm {
  nombre: string;
  descripcion: string;
  tipoProducto: TipoProducto | '';
  estado: EstadoRegistro;
}
