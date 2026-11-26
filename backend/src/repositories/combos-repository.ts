import { supabase } from '../config/supabase.js';
import type { Combo, ComboComponente } from '../models/combo.js';
import type { ComboCreate } from '../schemas/combo.js';

interface ComboRow {
  id_combo: number;
  nombre: string;
  descripcion: string | null;
  precio: number | string;
  imagen_url: string | null;
  nota: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  estado: 'A' | 'I';
}

function fechaEnLima(fecha: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(fecha));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values['year']}-${values['month']}-${values['day']}`;
}

function validarActivacion(fechaInicio: string | null, fechaFin: string | null): void {
  if (!fechaInicio) throw new Error('COMBO_FECHA_INICIO_REQUERIDA');
  const hoyEnLima = fechaEnLima(new Date().toISOString());
  if (fechaEnLima(fechaInicio) < hoyEnLima) {
    throw new Error('COMBO_FECHA_INICIO_PASADA');
  }
  if (fechaFin && new Date(fechaFin) < new Date(fechaInicio)) {
    throw new Error('COMBO_FECHA_FIN_ANTERIOR_INICIO');
  }
  if (fechaFin && new Date(fechaFin) < new Date()) {
    throw new Error('COMBO_FECHA_FIN_PASADA');
  }
}

export async function desactivarCombosVencidos(): Promise<void> {
  const { error } = await supabase
    .from('combo')
    .update({ estado: 'I' })
    .eq('estado', 'A')
    .lt('fecha_fin', new Date().toISOString());
  if (error) throw new Error(`DB_COMBO_EXPIRATION_FAIL: ${error.message}`);
}

async function componentes(ids: number[]): Promise<Map<number, ComboComponente[]>> {
  const map = new Map<number, ComboComponente[]>();
  if (ids.length === 0) return map;
  const { data, error } = await supabase
    .from('combo_componente')
    .select('id_combo, id_producto, cantidad, producto:producto(n_producto)')
    .in('id_combo', ids)
    .eq('estado', 'A');
  if (error) throw new Error(`DB_COMBO_COMPONENTES_FAIL: ${error.message}`);
  for (const row of (data ?? []) as unknown as Array<{
    id_combo: number;
    id_producto: number;
    cantidad: number | string;
    nota: string | null;
    producto: { n_producto: string } | Array<{ n_producto: string }> | null;
  }>) {
    const producto = Array.isArray(row.producto) ? row.producto[0] : row.producto;
    const actual = map.get(row.id_combo) ?? [];
    actual.push({
      idProducto: row.id_producto,
      producto: producto?.n_producto ?? `Producto ${row.id_producto}`,
      cantidad: Number(row.cantidad),
    });
    map.set(row.id_combo, actual);
  }
  return map;
}

function mapCombo(row: ComboRow, comp: ComboComponente[] = []): Combo {
  return {
    id: row.id_combo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    precio: Number(row.precio),
    imagenUrl: row.imagen_url,
    nota: row.nota,
    fechaInicio: row.fecha_inicio,
    fechaFin: row.fecha_fin,
    estado: row.estado,
    componentes: comp,
  };
}

export async function cambiarEstadoCombo(id: number, estado: 'A' | 'I'): Promise<void> {
  if (estado === 'A') {
    const { data, error: readError } = await supabase
      .from('combo')
      .select('fecha_inicio, fecha_fin')
      .eq('id_combo', id)
      .maybeSingle();
    if (readError) throw new Error(`DB_COMBO_GET_FAIL: ${readError.message}`);
    if (!data) throw new Error('COMBO_NOT_FOUND');
    validarActivacion(data.fecha_inicio, data.fecha_fin);
  }

  const { error } = await supabase
    .from('combo')
    .update({ estado })
    .eq('id_combo', id);
  if (error) throw new Error(`DB_COMBO_ESTADO_FAIL: ${error.message}`);
}

export async function listarCombos(): Promise<Combo[]> {
  await desactivarCombosVencidos();
  const { data, error } = await supabase
    .from('combo')
    .select('*')
    .order('id_combo', { ascending: false });
  if (error) throw new Error(`DB_COMBO_LIST_FAIL: ${error.message}`);
  const rows = (data ?? []) as ComboRow[];
  const map = await componentes(rows.map((row) => row.id_combo));
  return rows.map((row) => mapCombo(row, map.get(row.id_combo) ?? []));
}

export async function listarCombosActivos(): Promise<Combo[]> {
  await desactivarCombosVencidos();
  const ahora = new Date().toISOString();
  const { data, error } = await supabase
    .from('combo')
    .select('*')
    .eq('estado', 'A')
    .or(`fecha_inicio.is.null,fecha_inicio.lte.${ahora}`)
    .or(`fecha_fin.is.null,fecha_fin.gte.${ahora}`)
    .order('id_combo', { ascending: false });
  if (error) throw new Error(`DB_COMBO_LIST_FAIL: ${error.message}`);
  const rows = (data ?? []) as ComboRow[];
  const map = await componentes(rows.map((row) => row.id_combo));
  return rows.map((row) => mapCombo(row, map.get(row.id_combo) ?? []));
}

export async function guardarCombo(id: number | null, input: ComboCreate): Promise<Combo> {
  if (input.estado === 'A') {
    validarActivacion(input.fechaInicio ?? null, input.fechaFin ?? null);
  }

  const productos = await supabase
    .from('producto')
    .select('id_producto, tipo_producto, estado, disponible')
    .in('id_producto', [...new Set(input.componentes.map((item) => item.productoId))]);
  if (productos.error) throw new Error(`DB_COMBO_PRODUCTOS_FAIL: ${productos.error.message}`);

  const productosPorId = new Map(
    (productos.data ?? []).map((producto) => [producto.id_producto, producto]),
  );
  if (input.componentes.some((item) => !productosPorId.has(item.productoId))) {
    throw new Error('COMBO_COMPONENTE_NO_DISPONIBLE');
  }
  if (input.componentes.some((item) => {
    const producto = productosPorId.get(item.productoId);
    return producto?.tipo_producto !== 'P' && producto?.tipo_producto !== 'B';
  })) {
    throw new Error('COMBO_COMPONENTE_TIPO_INVALIDO');
  }
  if (input.componentes.some((item) => {
    const producto = productosPorId.get(item.productoId);
    return producto?.estado !== 'A' || producto?.disponible !== 'S';
  })) {
    throw new Error('COMBO_COMPONENTE_NO_DISPONIBLE');
  }

  let comboId = id;
  if (id == null) {
    const { data, error } = await supabase
      .from('combo')
      .insert({
        nombre: input.nombre,
        descripcion: input.descripcion ?? null,
        precio: input.precio,
        imagen_url: input.imagenUrl ?? null,
        nota: input.nota ?? null,
        fecha_inicio: input.fechaInicio ?? null,
        fecha_fin: input.fechaFin ?? null,
        estado: input.estado,
      })
      .select('id_combo')
      .single();
    if (error) throw new Error(`DB_COMBO_CREATE_FAIL: ${error.message}`);
    comboId = Number(data.id_combo);
  } else {
    const { error } = await supabase
      .from('combo')
      .update({
        nombre: input.nombre,
        descripcion: input.descripcion ?? null,
        precio: input.precio,
        imagen_url: input.imagenUrl ?? null,
        nota: input.nota ?? null,
        fecha_inicio: input.fechaInicio ?? null,
        fecha_fin: input.fechaFin ?? null,
        estado: input.estado,
      })
      .eq('id_combo', id);
    if (error) throw new Error(`DB_COMBO_UPDATE_FAIL: ${error.message}`);
  }
  if (comboId == null) throw new Error('DB_COMBO_CREATE_FAIL');

  await supabase.from('combo_componente').delete().eq('id_combo', comboId);
  const { error: componentesError } = await supabase
    .from('combo_componente')
    .insert(input.componentes.map((item) => ({
      id_combo: comboId,
      id_producto: item.productoId,
      cantidad: item.cantidad,
      estado: 'A',
    })));
  if (componentesError) throw new Error(`DB_COMBO_COMPONENTES_FAIL: ${componentesError.message}`);

  const { data, error } = await supabase
    .from('combo')
    .select('*')
    .eq('id_combo', comboId)
    .single();
  if (error) throw new Error(`DB_COMBO_GET_FAIL: ${error.message}`);
  const map = await componentes([comboId]);
  return mapCombo(data as ComboRow, map.get(comboId) ?? []);
}
