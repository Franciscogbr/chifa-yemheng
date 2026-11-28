export interface ComboComponente {
  idProducto: number;
  producto: string;
  cantidad: number;
}

export interface Combo {
  id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  imagenUrl: string | null;
  nota: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  estado: 'A' | 'I';
  componentes: ComboComponente[];
  unidadesDisponibles?: number | null;
}
