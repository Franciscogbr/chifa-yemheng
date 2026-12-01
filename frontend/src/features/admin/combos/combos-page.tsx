import { useEffect, useState, type FormEvent } from 'react';
import { Loading } from '../../../components/ui';
import { api } from '../../../shared/services/api-client';
import {
  cambiarEstadoComboAdmin,
  guardarComboAdmin,
  listarCombosAdmin,
  type Combo,
  type ComboComponenteInput,
} from './combos-service';

interface ProductoOpcion {
  id: number;
  nombre: string;
  categoria: string;
  disponible: boolean;
  estado: string;
  tipo: 'P' | 'B';
}

interface FormState {
  nombre: string;
  descripcion: string;
  precio: string;
  imagenUrl: string;
  nota: string;
  fechaInicio: string;
  fechaFin: string;
  estado: 'A' | 'I';
  componentes: ComboComponenteInput[];
}

const vacio = (): FormState => ({
  nombre: '',
  descripcion: '',
  precio: '',
  imagenUrl: '',
  nota: '',
  fechaInicio: '',
  fechaFin: '',
  estado: 'A',
  componentes: [],
});

function fechaParaInput(fecha: string | null): string {
  if (!fecha) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(fecha));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values['year']}-${values['month']}-${values['day']}T${values['hour']}:${values['minute']}`;
}

function fechaDesdeInput(fecha: string): Date {
  return new Date(`${fecha}:00-05:00`);
}

function hoyEnLima(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values['year']}-${values['month']}-${values['day']}`;
}

function validarFechasCombo(
  fechaInicio: string,
  fechaFin: string,
  estado: 'A' | 'I',
): string | null {
  const hoy = hoyEnLima();
  const inicio = fechaInicio ? fechaDesdeInput(fechaInicio) : null;
  const fin = fechaFin ? fechaDesdeInput(fechaFin) : null;
  if (fechaInicio && fechaInicio.slice(0, 10) < hoy) {
    return 'La fecha de inicio no puede ser anterior a hoy.';
  }
  if (inicio && fin && fin < inicio) {
    return 'La fecha de fin no puede ser anterior a la fecha de inicio.';
  }
  if (estado === 'A') {
    if (!fechaInicio) return 'Ingresa una fecha de inicio para activar el combo.';
    if (fin && fin < new Date()) {
      return 'No se puede activar un combo cuya fecha de fin ya pasó.';
    }
  }
  return null;
}

function mensajeErrorCombo(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'COMBO_FECHA_INICIO_REQUERIDA':
      return 'Ingresa una fecha de inicio para activar el combo.';
    case 'La fecha de inicio no puede ser anterior a hoy.':
      return 'La fecha de inicio no puede ser anterior a hoy.';
    case 'COMBO_FECHA_FIN_ANTERIOR_INICIO':
      return 'La fecha de fin no puede ser anterior a la fecha de inicio.';
    case 'COMBO_FECHA_FIN_PASADA':
      return 'No se puede activar un combo cuya fecha de fin ya pasó.';
    case 'COMBO_NOT_FOUND':
      return 'No se encontró el combo para cambiar su estado.';
    default:
      return code || 'No se pudo guardar el combo.';
  }
}

export function CombosPage() {
  const [combos, setCombos] = useState<Combo[]>([]);
  const [productos, setProductos] = useState<ProductoOpcion[]>([]);
  const [busquedaProducto, setBusquedaProducto] = useState('');
  const [tipoProductoFiltro, setTipoProductoFiltro] = useState<'todos' | 'P' | 'B'>('todos');
  const [categoriaProductoFiltro, setCategoriaProductoFiltro] = useState('');
  const [form, setForm] = useState<FormState>(vacio);
  const [editando, setEditando] = useState<number | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [filtroEstadoCombo, setFiltroEstadoCombo] = useState<'todos' | 'A' | 'I'>('todos');
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const [lista, catalogo] = await Promise.all([
        listarCombosAdmin(),
        (async () => {
          const porTipo = await Promise.all((['P', 'B'] as const).map(async (tipo) => {
            const elegibles: ProductoOpcion[] = [];
            for (let page = 1; ; page += 1) {
              const data = await api.getProductos({
                estado: true,
                disponible: true,
                tipo,
                page,
                limit: 100,
              });
              elegibles.push(...(data as ProductoOpcion[]).filter((producto) => producto.tipo === tipo));
              if (data.length < 100) break;
            }
            return elegibles;
          }));
          return porTipo.flat();
        })(),
      ]);
      setCombos(lista);
      setProductos(catalogo);
    } catch {
      setError('No se pudo cargar combos o productos.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { void cargar(); }, []);

  const abrirNueva = () => {
    setEditando(null);
    setForm(vacio());
    setBusquedaProducto('');
    setTipoProductoFiltro('todos');
    setCategoriaProductoFiltro('');
    setError(null);
    setModalAbierto(true);
  };

  const comenzarEdicion = (
    combo: Combo,
    mensaje?: string,
    estadoInicial: 'A' | 'I' = combo.estado,
  ) => {
    setEditando(combo.id);
    setBusquedaProducto('');
    setTipoProductoFiltro('todos');
    setCategoriaProductoFiltro('');
    setForm({
      nombre: combo.nombre,
      descripcion: combo.descripcion ?? '',
      precio: String(combo.precio),
      imagenUrl: combo.imagenUrl ?? '',
      nota: combo.nota ?? '',
      fechaInicio: fechaParaInput(combo.fechaInicio),
      fechaFin: fechaParaInput(combo.fechaFin),
      estado: estadoInicial,
      componentes: combo.componentes.map((item) => ({
        productoId: item.idProducto,
        cantidad: item.cantidad,
      })),
    });
    setError(mensaje ?? null);
    setModalAbierto(true);
  };

  const cerrarModal = () => {
    setModalAbierto(false);
    setSelectorAbierto(false);
    setEditando(null);
    setForm(vacio());
    setBusquedaProducto('');
    setTipoProductoFiltro('todos');
    setCategoriaProductoFiltro('');
    setError(null);
  };

  const categoriasProducto = [...new Set(productos.map((producto) => producto.categoria).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
  const productosFiltrados = productos.filter((producto) =>
    (tipoProductoFiltro === 'todos' || producto.tipo === tipoProductoFiltro)
    && (!categoriaProductoFiltro || producto.categoria === categoriaProductoFiltro)
    && `${producto.nombre} ${producto.categoria}`.toLocaleLowerCase()
      .includes(busquedaProducto.trim().toLocaleLowerCase()),
  );
  const combosFiltrados = filtroEstadoCombo === 'todos'
    ? combos
    : combos.filter((combo) => combo.estado === filtroEstadoCombo);
  const fechaMinima = `${hoyEnLima()}T00:00`;

  const agregarComponente = (productoId: number) => {
    setForm((actual) => ({
      ...actual,
      componentes: actual.componentes.some((item) => item.productoId === productoId)
        ? actual.componentes
        : [...actual.componentes, { productoId, cantidad: 1 }],
    }));
  };

  const actualizarComponente = (productoId: number, patch: Partial<ComboComponenteInput>) => {
    setForm((actual) => ({
      ...actual,
      componentes: actual.componentes.map((item) => item.productoId === productoId ? { ...item, ...patch } : item),
    }));
  };

  const cambiarEstado = async (combo: Combo) => {
    const nuevoEstado = combo.estado === 'A' ? 'I' : 'A';
    const accion = nuevoEstado === 'I' ? 'desactivar' : 'activar';
    if (nuevoEstado === 'A') {
      const errorFecha = validarFechasCombo(
        fechaParaInput(combo.fechaInicio),
        fechaParaInput(combo.fechaFin),
        'A',
      );
      if (errorFecha) {
        comenzarEdicion(combo, errorFecha, 'A');
        return;
      }
    }
    if (!window.confirm(`¿${accion.charAt(0).toUpperCase()}${accion.slice(1)} el combo "${combo.nombre}"?`)) return;
    try {
      await cambiarEstadoComboAdmin(combo.id, nuevoEstado);
      await cargar();
    } catch (e) {
      comenzarEdicion(combo, mensajeErrorCombo(e), nuevoEstado);
    }
  };

  const guardar = async (event: FormEvent) => {
    event.preventDefault();
    const precio = Number(form.precio);
    if (!form.nombre.trim() || !Number.isFinite(precio) || precio <= 0 || form.componentes.length === 0) {
      setError('Completa nombre, precio y al menos un componente.');
      return;
    }
    if (form.componentes.some((item) => !Number.isInteger(item.cantidad) || item.cantidad < 1)) {
      setError('La cantidad de cada producto debe ser un número entero mayor que cero.');
      return;
    }
    const errorFecha = validarFechasCombo(form.fechaInicio, form.fechaFin, form.estado);
    if (errorFecha) {
      setError(errorFecha);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await guardarComboAdmin({
        nombre: form.nombre.trim(),
        descripcion: form.descripcion.trim() || null,
        precio,
        imagenUrl: form.imagenUrl.trim() || null,
        nota: form.nota.trim() || null,
        fechaInicio: form.fechaInicio ? fechaDesdeInput(form.fechaInicio).toISOString() : null,
        fechaFin: form.fechaFin ? fechaDesdeInput(form.fechaFin).toISOString() : null,
        estado: form.estado,
        componentes: form.componentes,
      }, editando ?? undefined);
      setEditando(null);
      setForm(vacio());
      setModalAbierto(false);
      await cargar();
    } catch (e) {
      setError(mensajeErrorCombo(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-6 pb-12">
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#A61E22]">Gestión de carta</p>
          <h1 className="mt-1 text-3xl font-medium text-[#7F1518]">Combos</h1>
          <p className="mt-1 text-sm text-gray-600">Crea paquetes con precio fijo y productos que se envían a cocina.</p>
        </div>
        <button
          type="button"
          className="inline-flex w-fit shrink-0 items-center justify-center gap-2 rounded-lg bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#7F1518]"
          onClick={abrirNueva}
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Agregar combo
        </button>
      </header>

      {error && !modalAbierto && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}

      {modalAbierto && (
        <>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-0 backdrop-blur-xs sm:p-4">
          <div className="flex max-h-[90vh] w-full flex-col overflow-y-auto bg-white shadow-2xl sm:max-w-4xl sm:rounded-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between bg-[#F5F5F5] px-6 py-4">
              <h2 className="text-xl font-bold text-[#7F1518]">
                {editando ? 'Editar combo' : 'Nuevo combo'}
              </h2>
              <button
                onClick={cerrarModal}
                aria-label="Cerrar"
                className="rounded-lg p-2 transition-colors hover:bg-[#D9D9D9]"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-4 p-6">
              {error && (
                <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 p-3 text-sm">
                  {error}
                </div>
              )}
              <form noValidate onSubmit={(event) => void guardar(event as FormEvent)}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Nombre <span className="text-[#A61E22]">*</span>
                    </span>
                    <input
                      value={form.nombre}
                      maxLength={100}
                      onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                      placeholder="Ej. Combo Familiar"
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Precio fijo <span className="text-[#A61E22]">*</span>
                    </span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={form.precio}
                      onChange={(e) => setForm({ ...form, precio: e.target.value })}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 md:col-span-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Descripción
                    </span>
                    <textarea
                      maxLength={500}
                      value={form.descripcion}
                      onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 md:col-span-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Imagen (URL)
                    </span>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={form.imagenUrl}
                      onChange={(e) => setForm({ ...form, imagenUrl: e.target.value })}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 md:col-span-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Nota del combo
                    </span>
                    <textarea
                      maxLength={500}
                      value={form.nota}
                      onChange={(e) => setForm({ ...form, nota: e.target.value })}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Inicio
                    </span>
                    <input
                      type="datetime-local"
                      value={form.fechaInicio}
                      min={fechaMinima}
                      onChange={(e) => {
                        setForm({ ...form, fechaInicio: e.target.value });
                        setError(null);
                      }}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Fin
                    </span>
                    <input
                      type="datetime-local"
                      value={form.fechaFin}
                      min={form.fechaInicio || (form.estado === 'A' ? fechaMinima : undefined)}
                      onChange={(e) => {
                        setForm({ ...form, fechaFin: e.target.value });
                        setError(null);
                      }}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Estado
                    </span>
                    <select
                      value={form.estado}
                      onChange={(e) => setForm({ ...form, estado: e.target.value as 'A' | 'I' })}
                      className="rounded-lg bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22]"
                    >
                      <option value="A">Activo</option>
                      <option value="I">Inactivo</option>
                    </select>
                  </label>
                </div>

                <div className="mt-4 flex flex-col gap-3 rounded-xl border bg-[#F5F5F5] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#333333]">
                      Productos del combo ({form.componentes.length})
                    </p>
                    <p className="mt-1 truncate text-xs text-[#333333]/60">
                      {form.componentes.length > 0
                        ? form.componentes.map((item) => {
                          const producto = productos.find((option) => option.id === item.productoId);
                          return `${item.cantidad}× ${producto?.nombre ?? `Producto ${item.productoId}`}`;
                        }).join(' · ')
                        : 'Aún no has seleccionado productos.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectorAbierto(true)}
                    className="shrink-0 rounded-lg bg-[#A61E22] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518]"
                  >
                    Seleccionar productos
                  </button>
                </div>

                <div className="mt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={cerrarModal}
                    className="flex-1 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#333333] border border-[#D9D9D9] transition-colors hover:bg-[#F5F5F5]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardando}
                    className="flex-1 rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear combo'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
        {selectorAbierto && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-6"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelectorAbierto(false);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="selector-productos-title"
              className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
              <header className="flex items-center justify-between border-b bg-[#F5F5F5] px-5 py-4 sm:px-6">
                <div>
                  <h2 id="selector-productos-title" className="text-lg font-bold text-[#7F1518]">
                    Seleccionar productos
                  </h2>
                  <p className="mt-1 text-xs text-[#333333]/60">
                    Solo se muestran platos y bebidas activos y disponibles.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar selector de productos"
                  onClick={() => setSelectorAbierto(false)}
                  className="rounded-lg p-2 transition-colors hover:bg-[#D9D9D9]"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </header>

              <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2 md:p-6">
                <section className="flex min-h-0 flex-col rounded-xl border bg-[#F5F5F5] p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#333333]/60">
                      Contenido de componentes
                    </h3>
                    <span className="text-xs text-[#333333]/50">{productosFiltrados.length} productos</span>
                  </div>
                  <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 focus-within:ring-1 focus-within:ring-[#A61E22] sm:col-span-2">
                      <span className="material-symbols-outlined text-[18px] text-[#333333]/50">search</span>
                      <input
                        type="search"
                        value={busquedaProducto}
                        onChange={(event) => setBusquedaProducto(event.target.value)}
                        placeholder="Buscar producto o categoría..."
                        aria-label="Buscar productos para el combo"
                        className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                      />
                    </label>
                    <select
                      value={tipoProductoFiltro}
                      onChange={(event) => setTipoProductoFiltro(event.target.value as 'todos' | 'P' | 'B')}
                      aria-label="Filtrar por tipo de producto"
                      className="rounded-lg border bg-white px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-[#A61E22]"
                    >
                      <option value="todos">Todos los tipos</option>
                      <option value="P">Platos</option>
                      <option value="B">Bebidas</option>
                    </select>
                    <select
                      value={categoriaProductoFiltro}
                      onChange={(event) => setCategoriaProductoFiltro(event.target.value)}
                      aria-label="Filtrar por categoría"
                      className="rounded-lg border bg-white px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-[#A61E22]"
                    >
                      <option value="">Todas las categorías</option>
                      {categoriasProducto.map((categoria) => (
                        <option key={categoria} value={categoria}>{categoria}</option>
                      ))}
                    </select>
                  </div>
                  <div className="min-h-40 flex-1 space-y-2 overflow-y-auto">
                    {productosFiltrados.length > 0 ? (
                      productosFiltrados.map((producto) => {
                        const agregado = form.componentes.some((item) => item.productoId === producto.id);
                        return (
                          <article
                            key={producto.id}
                            className="flex items-center justify-between gap-3 rounded-lg border bg-white p-3"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#333333]">{producto.nombre}</p>
                              <p className="mt-0.5 truncate text-xs text-[#333333]/55">
                                {producto.categoria || 'Sin categoría'} · {producto.tipo === 'P' ? 'Plato' : 'Bebida'}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={agregado}
                              onClick={() => agregarComponente(producto.id)}
                              className="shrink-0 rounded-lg border border-[#A61E22] px-3 py-1.5 text-xs font-semibold text-[#A61E22] transition-colors hover:bg-[#A61E22]/5 disabled:border-green-200 disabled:bg-green-50 disabled:text-green-700"
                            >
                              {agregado ? 'Agregado' : 'Agregar'}
                            </button>
                          </article>
                        );
                      })
                    ) : (
                      <p className="py-8 text-center text-sm text-[#333333]/60">
                        No hay productos que coincidan con esos filtros.
                      </p>
                    )}
                  </div>
                </section>

                <section className="flex min-h-0 flex-col rounded-xl border bg-[#F5F5F5] p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#333333]/60">
                      Seleccionados ({form.componentes.length})
                    </h3>
                    {form.componentes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setForm((actual) => ({ ...actual, componentes: [] }))}
                        className="text-xs font-semibold text-[#A61E22] hover:underline"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>
                  <div className="min-h-40 flex-1 space-y-2 overflow-y-auto">
                    {form.componentes.length > 0 ? (
                      form.componentes.map((item) => {
                        const producto = productos.find((option) => option.id === item.productoId);
                        return (
                          <div
                            key={item.productoId}
                            className="flex items-center justify-between gap-2 rounded-lg border bg-white p-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">
                                {producto?.nombre ?? `Producto ${item.productoId}`}
                              </p>
                              <p className="text-xs text-[#333333]/50">
                                {producto ? (producto.tipo === 'P' ? 'Plato' : 'Bebida') : 'No disponible'}
                              </p>
                            </div>
                            <input
                              type="number"
                              min="1"
                              step="1"
                              aria-label={`Cantidad de ${producto?.nombre ?? 'producto'}`}
                              value={item.cantidad}
                              onChange={(event) => {
                                const value = event.target.value;
                                const cantidad = Number(value);
                                if (value === '') {
                                  actualizarComponente(item.productoId, { cantidad: 0 });
                                } else if (Number.isSafeInteger(cantidad) && cantidad > 0) {
                                  actualizarComponente(item.productoId, { cantidad });
                                }
                              }}
                              className="w-20 rounded bg-[#F5F5F5] px-2 py-1 text-right text-sm outline-none focus:ring-1 focus:ring-[#A61E22]"
                            />
                            <button
                              type="button"
                              aria-label={`Quitar ${producto?.nombre ?? 'producto'}`}
                              className="rounded p-1 text-[#DC2626] hover:bg-[#DC2626]/10"
                              onClick={() =>
                                setForm((actual) => ({
                                  ...actual,
                                  componentes: actual.componentes.filter(
                                    (component) => component.productoId !== item.productoId,
                                  ),
                                }))
                              }
                            >
                              <span className="material-symbols-outlined text-[16px]">close</span>
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-8 text-center text-sm text-[#333333]/60">
                        Aún no agregas productos al combo.
                      </p>
                    )}
                  </div>
                </section>
              </div>

              <footer className="flex justify-end border-t px-5 py-4 sm:px-6">
                <button
                  type="button"
                  onClick={() => setSelectorAbierto(false)}
                  className="rounded-lg bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518]"
                >
                  Listo
                </button>
              </footer>
            </section>
          </div>
        )}
        </>
      )}

      <section className="rounded-2xl border bg-white p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#7F1518]">Combos registrados</h2>
            <p className="mt-1 text-xs text-gray-500">{combosFiltrados.length} combos</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="font-medium">Estado</span>
            <select
              value={filtroEstadoCombo}
              onChange={(event) => setFiltroEstadoCombo(event.target.value as 'todos' | 'A' | 'I')}
              aria-label="Filtrar combos por estado"
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-[#A61E22]"
            >
              <option value="todos">Todos</option>
              <option value="A">Activos</option>
              <option value="I">Inactivos</option>
            </select>
          </label>
        </div>
        {cargando ? (
          <Loading text="Cargando combos…" compact />
        ) : combosFiltrados.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">
            {combos.length === 0
              ? 'Aún no hay combos registrados.'
              : `No hay combos ${filtroEstadoCombo === 'A' ? 'activos' : 'inactivos'} para mostrar.`}
          </p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {combosFiltrados.map((combo) => (
              <article
                key={combo.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-bold text-gray-900" title={combo.nombre}>
                      {combo.nombre}
                    </h3>
                    <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${combo.estado === 'A' ? 'bg-green-500' : 'bg-red-500'}`}
                      />
                      {combo.estado === 'A' ? 'Activo' : 'Inactivo'}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-lg bg-red-50 px-2.5 py-1 text-sm font-bold text-[#7F1518]">
                    S/ {combo.precio.toFixed(2)}
                  </span>
                </div>

                <div className="mx-4 overflow-hidden rounded-xl bg-gray-100">
                  {combo.imagenUrl ? (
                    <img
                      src={combo.imagenUrl}
                      alt={`Imagen de ${combo.nombre}`}
                      className="h-40 w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-40 items-center justify-center text-gray-400">
                      <span className="material-symbols-outlined text-4xl">image</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 px-4 pb-4 pt-3">
                  <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Productos incluidos
                  </h4>
                  {combo.componentes.length > 0 ? (
                    <ul className="space-y-1.5">
                      {combo.componentes.map((item) => (
                        <li
                          key={item.idProducto}
                          className="flex items-center justify-between gap-3 text-sm text-gray-700"
                        >
                          <span className="min-w-0 truncate">{item.producto}</span>
                          <span className="shrink-0 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
                            × {item.cantidad}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-400">Sin productos asignados</p>
                  )}

                  <div className="mt-4 min-h-16 rounded-xl border border-gray-100 bg-gray-50 p-3">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Descripción
                    </p>
                    <p className="line-clamp-3 text-xs leading-relaxed text-gray-600">
                      {combo.descripcion?.trim() || 'Sin descripción.'}
                    </p>
                  </div>

                  {combo.nota && (
                    <p className="mt-2 line-clamp-2 text-xs text-gray-500">
                      <span className="font-semibold">Nota:</span> {combo.nota}
                    </p>
                  )}
                </div>

                <div className="flex gap-2 border-t border-gray-100 bg-gray-50/70 p-3">
                  <button
                    type="button"
                    onClick={() => comenzarEdicion(combo)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 transition-colors hover:border-[#A61E22] hover:text-[#A61E22]"
                  >
                    <span className="material-symbols-outlined text-[17px]">edit</span>
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void cambiarEstado(combo)}
                    className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                      combo.estado === 'A'
                        ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                        : 'border-green-200 bg-white text-green-700 hover:bg-green-50'
                    }`}
                  >
                    {combo.estado === 'A' ? 'Desactivar' : 'Activar'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
