import { supabase } from '../config/supabase.js';
import type { Producto, ProductoLista } from '../models/producto.js';
import type { ProductoCreate, ProductoQuery, ProductoUpdate } from '../schemas/producto.js';
import { createAudit, updateAudit } from '../utils/auditoria.js';

interface ProductoRow {
  id_producto: number;
  n_producto: string;
  id_categoriaproducto: number;
  categoria_producto: { n_categoriaproducto: string } | null;
  clasificacion: string | null;
  tipo_producto: string;
  precio: number;
  costo: number;
  id_unidad: number;
  unidad_medida: { n_unidad: string } | null;
  stock_actual: number;
  controla_stock: string;
  tiempo_preparacion: number | null;
  disponible: string;
  imagen: string | null;
  detalle: string | null;
  afecto_igv: string;
  estado: string;
}

const SELECT =
  'id_producto, n_producto, id_categoriaproducto, categoria_producto!fk_producto_categoria(n_categoriaproducto), clasificacion, tipo_producto, precio, costo, id_unidad, unidad_medida(n_unidad), stock_actual, controla_stock, tiempo_preparacion, disponible, imagen, detalle, afecto_igv, estado';

function mapRow(row: ProductoRow): Producto {
  return {
    id: row.id_producto,
    nombre: row.n_producto,
    categoriaId: row.id_categoriaproducto,
    categoria: row.categoria_producto?.n_categoriaproducto ?? '',
    clasificacion: row.clasificacion ?? null,
    tipo: (row.tipo_producto ?? 'P') as Producto['tipo'],
    precio: Number(row.precio ?? 0),
    costo: Number(row.costo ?? 0),
    unidadId: row.id_unidad,
    unidad: row.unidad_medida?.n_unidad ?? '',
    stock: Number(row.stock_actual ?? 0),
    controlaStock: row.controla_stock === 'S',
    tiempo: row.tiempo_preparacion,
    disponible: row.disponible !== 'N',
    imagen: row.imagen,
    detalle: row.detalle,
    afectoIgv: row.afecto_igv !== 'N',
    estado: (row.estado ?? 'A') as Producto['estado'],
  };
}

function sn(v: boolean): string {
  return v ? 'S' : 'N';
}

export async function listarProductos(q: ProductoQuery): Promise<ProductoLista> {
  if (q.carta === 'S') {
    return listarProductosCarta(q);
  }

  const desde = (q.page - 1) * q.limit;
  const hasta = desde + q.limit - 1;

  let query = supabase
    .from('producto')
    .select(SELECT, { count: 'exact' })
    .order('id_producto', { ascending: true })
    .range(desde, hasta);

  if (q.nombre) {
    query = query.ilike('n_producto', `%${q.nombre}%`);
  }
  if (q.categoria !== undefined) {
    query = query.eq('id_categoriaproducto', q.categoria);
  }
  if (q.estado) {
    query = query.eq('estado', q.estado);
  }
  if (q.disponible) {
    query = query.eq('disponible', q.disponible);
  }

  if (q.tipo) {
    query = query.eq('tipo_producto', q.tipo);
  }

  if (q.clasificacion) {
    query = query.eq('clasificacion', q.clasificacion);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  return {
    data: ((data ?? []) as unknown as ProductoRow[]).map(mapRow),
    page: q.page,
    limit: q.limit,
    total: count ?? 0,
  };
}

async function listarProductosCarta(q: ProductoQuery): Promise<ProductoLista> {
  const { data: disponibles, error: disponibilidadError } = await supabase.rpc(
    'fn_listar_productos_carta',
    {
      p_page: q.page,
      p_limit: q.limit,
      p_nombre: q.nombre ?? null,
      p_categoria: q.categoria ?? null,
    },
  );
  if (disponibilidadError) {
    throw new Error(`DB_MENU_AVAILABILITY_FAIL: ${disponibilidadError.message}`);
  }

  const filas = (disponibles ?? []) as Array<{ id_producto: number | null; total: number | string }>;
  const ids = filas.flatMap((fila) => fila.id_producto == null ? [] : [fila.id_producto]);
  const total = Number(filas[0]?.total ?? 0);
  if (ids.length === 0) {
    return { data: [], page: q.page, limit: q.limit, total };
  }

  let query = supabase
    .from('producto')
    .select(SELECT)
    .in('id_producto', ids)
    .eq('estado', 'A')
    .eq('disponible', 'S')
    .in('tipo_producto', ['P', 'B'])
    .order('id_producto', { ascending: true });

  const { data, error } = await query;
  if (error) {
    throw new Error(`DB_MENU_LIST_FAIL: ${error.message}`);
  }
  return {
    data: ((data ?? []) as unknown as ProductoRow[]).map(mapRow),
    page: q.page,
    limit: q.limit,
    total,
  };
}

export async function obtenerProducto(id: number): Promise<Producto | null> {
  const { data, error } = await supabase.from('producto').select(SELECT).eq('id_producto', id).maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  return mapRow(data as unknown as ProductoRow);
}

export async function categoriaActivaParaTipo(
  id: number,
  tipo: Producto['tipo'],
): Promise<boolean> {
  const { data, error } = await supabase
    .from('categoria_producto')
    .select('estado, tipo_producto')
    .eq('id_categoriaproducto', id)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_CAT_FAIL: ${error.message}`);
  }
  const row = data as { estado: string; tipo_producto: string | null } | null;
  return !!row && row.estado === 'A' && row.tipo_producto === tipo;
}

export async function listarClasificacionesInsumos(): Promise<string[]> {
  const { data, error } = await supabase
    .from('producto')
    .select('clasificacion')
    .eq('tipo_producto', 'I')
    .not('clasificacion', 'is', null)
    .neq('clasificacion', '')
    .order('clasificacion', { ascending: true })
    .limit(1000);
  if (error) {
    throw new Error(`DB_CLASSIFICATION_LIST_FAIL: ${error.message}`);
  }
  const values = (data ?? []).flatMap((row) =>
    typeof row.clasificacion === 'string' && row.clasificacion.length > 0
      ? [row.clasificacion]
      : [],
  );
  return [...new Set(values)];
}

export async function crearProducto(input: ProductoCreate, usucre: string, pc = ''): Promise<Producto> {
  const { data, error } = await supabase
    .from('producto')
    .insert({
      n_producto: input.nombre,
      id_categoriaproducto: input.categoriaId,
      id_unidad: input.unidadId,
      tipo_producto: input.tipo,
      clasificacion: input.tipo === 'I' ? input.clasificacion || null : null,
      precio: input.tipo === 'I' ? 0 : input.precio,
      costo: input.costo,
      stock_actual: input.tipo !== 'P' && input.controlaStock ? input.stock : 0,
      controla_stock: sn(input.tipo !== 'P' && input.controlaStock),
      tiempo_preparacion: input.tipo === 'P' ? input.tiempo ?? null : null,
      disponible: sn(input.tipo !== 'I' && input.disponible),
      imagen: input.imagen || null,
      detalle: input.detalle || null,
      afecto_igv: sn(input.afectoIgv),
      estado: input.estado,
      ...createAudit(usucre, pc),
    })
    .select(SELECT)
    .single();
  if (error) {
    throw new Error(`DB_CREATE_FAIL: ${error.message}`);
  }
  return mapRow(data as unknown as ProductoRow);
}

export async function actualizarProducto(
  id: number,
  input: ProductoUpdate,
  usumod: string,
  pc = '',
): Promise<Producto | null> {
  const patch: Record<string, unknown> = { ...updateAudit(usumod, pc) };
  if (input.nombre !== undefined) {
    patch['n_producto'] = input.nombre;
  }
  if (input.categoriaId !== undefined) {
    patch['id_categoriaproducto'] = input.categoriaId;
  }
  if (input.unidadId !== undefined) {
    patch['id_unidad'] = input.unidadId;
  }
  if (input.tipo !== undefined) {
    patch['tipo_producto'] = input.tipo;
    if (input.tipo === 'I') {
      patch['precio'] = 0;
      patch['disponible'] = 'N';
      patch['tiempo_preparacion'] = null;
    } else {
      patch['clasificacion'] = null;
      if (input.tipo !== 'P') {
        patch['tiempo_preparacion'] = null;
      }
    }
    if (input.tipo === 'P') {
      patch['controla_stock'] = 'N';
    }
  }
  if (input.clasificacion !== undefined) {
    if (input.tipo === undefined || input.tipo === 'I') {
      patch['clasificacion'] = input.clasificacion ?? null;
    }
  }
  if (input.precio !== undefined) {
    patch['precio'] = input.tipo === 'I' ? 0 : input.precio;
  }
  if (input.costo !== undefined) {
    patch['costo'] = input.costo;
  }
  if (input.stock !== undefined) {
    if (input.tipo !== 'P' && input.controlaStock !== false) {
      patch['stock_actual'] = input.stock;
    }
  }
  if (input.controlaStock !== undefined) {
    patch['controla_stock'] = sn(input.tipo === 'P' ? false : input.controlaStock);
  }
  if (input.tiempo !== undefined) {
    patch['tiempo_preparacion'] = input.tipo === 'P' || input.tipo === undefined ? input.tiempo : null;
  }
  if (input.disponible !== undefined) {
    patch['disponible'] = sn(input.tipo === 'I' ? false : input.disponible);
  }
  if (input.imagen !== undefined) {
    patch['imagen'] = input.imagen || null;
  }
  if (input.detalle !== undefined) {
    patch['detalle'] = input.detalle || null;
  }
  if (input.afectoIgv !== undefined) {
    patch['afecto_igv'] = sn(input.afectoIgv);
  }
  if (input.estado !== undefined) {
    patch['estado'] = input.estado;
  }
  const { data, error } = await supabase
    .from('producto')
    .update(patch)
    .eq('id_producto', id)
    .select(SELECT)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  return mapRow(data as unknown as ProductoRow);
}

export async function auditar(
  idUsuario: number,
  accion: string,
  idRegistro: number,
  valor: string,
): Promise<void> {
  const { error } = await supabase.from('auditoria').insert({
    id_usuario: idUsuario,
    n_tabla: 'PRODUCTO',
    accion,
    id_registro: idRegistro,
    valor_nuevo: valor,
  });
  if (error) {
    throw new Error(`DB_AUDIT_FAIL: ${error.message}`);
  }
}
