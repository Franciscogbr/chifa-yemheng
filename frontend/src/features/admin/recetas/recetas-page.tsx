import { useEffect, useState } from 'react';
import { NumericInput } from '../../../components/numeric-input';
import { Loading } from '../../../components/ui';
import { FileText, Trash2 } from 'lucide-react';
import {
  actualizarEstadoReceta,
  crearReceta,
  getCostoReceta,
  listarInsumosParaSelect,
  listarProductosParaReceta,
  listarRecetas,
  reemplazarReceta,
} from './recetas-service';
import type { OpcionProducto, RecetaGrupo, RecetaLista } from './recetas-service';

const LIMITE = 20;

interface InsumoSeleccionado {
  id: number;
  nombre: string;
  cantidad: number;
  unidad: string;
  activo: boolean;
}

export function RecetasPage() {
  const [recetas, setRecetas] = useState<RecetaGrupo[]>([]);
  const [totalRec, setTotalRec] = useState(0);
  const [page, setPage] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [cargandoMaestros, setCargandoMaestros] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalRec, setModalRec] = useState(false);
  const [modalCosto, setModalCosto] = useState(false);
  const [recetaEditando, setRecetaEditando] = useState<number | null>(null);
  const [costoVer, setCostoVer] = useState<Awaited<ReturnType<typeof getCostoReceta>> | null>(null);
  const [productoId, setProductoId] = useState(0);
  const [seleccionados, setSeleccionados] = useState<InsumoSeleccionado[]>([]);
  const [busquedaInsumo, setBusquedaInsumo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [insumos, setInsumos] = useState<OpcionProducto[]>([]);
  const [platos, setPlatos] = useState<OpcionProducto[]>([]);
  const [filtroTextoProducto, setFiltroTextoProducto] = useState('');
  const [filtroTipoProducto, setFiltroTipoProducto] = useState<'todos' | 'P' | 'B'>('todos');
  const [filtroEstado, setFiltroEstado] = useState<'todos' | 'A' | 'I'>('todos');

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const res: RecetaLista = await listarRecetas({
        page,
        limit: LIMITE,
        texto: filtroTextoProducto.trim() || undefined,
        tipo: filtroTipoProducto === 'todos' ? undefined : filtroTipoProducto,
        estado: filtroEstado === 'todos' ? undefined : filtroEstado,
      });
      setRecetas(res.data);
      setTotalRec(res.total);
    } catch {
      setError('No fue posible cargar las recetas.');
    } finally {
      setCargando(false);
    }
  };

  const cargarMaestros = async () => {
    setCargandoMaestros(true);
    try {
      const [ps, ins] = await Promise.all([listarProductosParaReceta(), listarInsumosParaSelect()]);
      setPlatos(ps);
      setInsumos(ins);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar platos e insumos.');
    } finally {
      setCargandoMaestros(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, [page, filtroTextoProducto, filtroTipoProducto, filtroEstado]);

  useEffect(() => {
    void cargarMaestros();
  }, []);

  const abrirNueva = () => {
    setError(null);
    setModalError(null);
    setRecetaEditando(null);
    setProductoId(0);
    setSeleccionados([]);
    setBusquedaInsumo('');
    setModalRec(true);
  };

  const abrirEdicion = (receta: RecetaGrupo) => {
    setError(null);
    setModalError(null);
    setRecetaEditando(receta.productoId);
    setProductoId(receta.productoId);
    setSeleccionados(receta.insumos.map((insumo) => ({
      id: insumo.insumoId,
      nombre: insumo.insumo,
      cantidad: insumo.cantidad,
      unidad: insumo.unidad,
      activo: insumo.estado === 'A',
    })));
    setBusquedaInsumo('');
    setModalRec(true);
  };

  const cerrarModalReceta = () => {
    if (guardando) return;
    setModalRec(false);
    setRecetaEditando(null);
    setModalError(null);
  };

  const agregarInsumo = (insumo: OpcionProducto) => {
    setSeleccionados((actuales) => {
      if (actuales.some((item) => item.id === insumo.id)) return actuales;
      return [...actuales, { id: insumo.id, nombre: insumo.nombre, cantidad: 1, unidad: insumo.unidad, activo: true }];
    });
  };

  const handleGuardarReceta = async () => {
    setModalError(null);
    const insumosActivos = seleccionados.filter((insumo) => insumo.activo);
    if (!productoId || insumosActivos.length === 0) {
      setModalError('Selecciona un producto y al menos un insumo.');
      return;
    }
    if (insumosActivos.some((insumo) =>
      !Number.isFinite(insumo.cantidad)
      || insumo.cantidad <= 0
      || insumo.cantidad > 9_999_999.999
      || Math.abs(insumo.cantidad * 1000 - Math.round(insumo.cantidad * 1000)) >= 0.000001,
    )) {
      setModalError('Cada cantidad debe ser mayor que cero y admitir como máximo tres decimales.');
      return;
    }

    setGuardando(true);
    try {
      const composicion = insumosActivos.map(({ id, cantidad }) => ({ insumoId: id, cantidad }));
      if (recetaEditando !== null) {
        await reemplazarReceta(recetaEditando, composicion);
      } else {
        await crearReceta({ productoId, insumos: composicion });
      }
      setModalRec(false);
      setRecetaEditando(null);
      await cargar();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setModalError(
        code.includes('INSUMO_INVALIDO')
          ? 'Uno de los insumos ya no está activo o no existe. Actualiza la lista e inténtalo nuevamente.'
          : code.includes('PRODUCTO_INVALIDO')
            ? 'El producto seleccionado no está activo o no puede tener una receta.'
            : code.includes('RECETA_DUPLICADA')
              ? 'Este producto ya tiene una receta. Actualízala desde la lista.'
              : code || 'No se pudo guardar la receta.',
      );
    } finally {
      setGuardando(false);
    }
  };

  const cambiarEstadoReceta = async (receta: RecetaGrupo) => {
    setGuardando(true);
    setError(null);
    try {
      await actualizarEstadoReceta(receta.productoId, receta.estado === 'A' ? 'I' : 'A');
      await cargar();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(
        code.includes('RECETA_SIN_INSUMOS_ACTIVOS')
          ? 'Activa al menos un insumo de la receta antes de activarla.'
          : code || 'No se pudo actualizar el estado de la receta.',
      );
    } finally {
      setGuardando(false);
    }
  };

  const verCostoReceta = async (id: number) => {
    setCostoVer(null);
    setModalCosto(true);
    try {
      const costo = await getCostoReceta(id);
      setCostoVer(costo);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo calcular el costo de la receta.');
      setModalCosto(false);
    }
  };

  const totalPaginas = Math.max(1, Math.ceil(totalRec / LIMITE));
  const insumosDisponibles = insumos.filter((insumo) =>
    !seleccionados.some((seleccionado) => seleccionado.id === insumo.id)
    && insumo.nombre.toLocaleLowerCase().includes(busquedaInsumo.trim().toLocaleLowerCase()),
  );
  const insumosSeleccionadosActivos = seleccionados.filter((insumo) => insumo.activo);

  const handleExportarExcel = async () => {
    if (recetas.length === 0) return;
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Recetas');
    sheet.columns = [
      { header: 'Producto', key: 'producto', width: 30 },
      { header: 'Insumo', key: 'insumo', width: 40 },
      { header: 'Cantidad', key: 'cantidad', width: 15 },
      { header: 'Unidad', key: 'unidad', width: 15 },
      { header: 'Estado', key: 'estado', width: 12 },
    ];
    sheet.addRows(recetas.flatMap((receta) => receta.insumos.map((insumo) => ({
      producto: receta.producto,
      insumo: insumo.insumo,
      cantidad: insumo.cantidad,
      unidad: insumo.unidad,
      estado: insumo.estado === 'A' ? 'Activa' : 'Inactiva',
    }))));
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recetas_${new Date().toISOString().slice(0, 10)}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 100);
  };

  const handleExportarPDF = async () => {
    if (recetas.length === 0) return;
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const pdf = new jsPDF({ orientation: 'landscape' });
    pdf.setFontSize(14);
    pdf.text('Informe de Recetas', 14, 15);
    pdf.setFontSize(10);
    pdf.text(`Generado: ${new Date().toLocaleString()}`, 14, 25);
    autoTable(pdf, {
      startY: 35,
      head: [['Producto', 'Insumos', 'Estado']],
      body: recetas.map((receta) => [
        receta.producto,
        receta.insumos.map((insumo) => `${insumo.insumo}: ${insumo.cantidad} ${insumo.unidad}`).join('\n'),
        receta.estado === 'A' ? 'Activa' : 'Inactiva',
      ]),
    });
    pdf.save(`recetas_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold" style={{ color: 'var(--fg)' }}>Recetas</h1>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-lg border border-[#E8E1DB] bg-white p-2">
            <span className="px-1 text-xs font-bold uppercase tracking-wide text-[#333]/60">Reportes</span>
            <button
              onClick={() => void handleExportarExcel()}
              disabled={cargando || recetas.length === 0}
              className="flex items-center gap-1.5 rounded-md border border-[#E8E1DB] px-3 py-2 text-sm font-semibold text-[#7F1518] hover:bg-[#FFF8F3] disabled:opacity-50"
            >
              <FileText size={16} /> Excel
            </button>
            <button
              onClick={() => void handleExportarPDF()}
              disabled={cargando || recetas.length === 0}
              className="flex items-center gap-1.5 rounded-md border border-[#E8E1DB] px-3 py-2 text-sm font-semibold text-[#7F1518] hover:bg-[#FFF8F3] disabled:opacity-50"
            >
              <FileText size={16} /> PDF
            </button>
          </div>
          <button onClick={abrirNueva} className="rounded-lg bg-[#A61E22] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#7F1518]">
            + Receta
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error} <button onClick={() => setError(null)} className="ml-2 underline">Cerrar</button></div>}

      <div className="rounded-xl bg-[#F5F5F5]/60 p-4 mb-6 shadow-sm border border-[#F5F5F5]">
        <div className="flex items-center mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[#333]/60 mr-2">Filtros</span>
        </div>
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(160px,1fr)_minmax(150px,1fr)_auto]">
          <div className="min-w-0">
            <label htmlFor="recetas-buscar-producto" className="text-xs font-bold uppercase opacity-60 block mb-1">Buscar producto:</label>
            <input
              id="recetas-buscar-producto"
              type="search"
              value={filtroTextoProducto}
              onChange={(e) => { setFiltroTextoProducto(e.target.value); setPage(1); }}
              placeholder="Escribe el nombre del producto…"
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="recetas-filtro-tipo" className="text-xs font-bold uppercase opacity-60 block mb-1">Tipo de producto:</label>
            <select
              id="recetas-filtro-tipo"
              value={filtroTipoProducto}
              onChange={(e) => { setFiltroTipoProducto(e.target.value as 'todos' | 'P' | 'B'); setPage(1); }}
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            >
              <option value="todos">Todos</option>
              <option value="P">Platos (preparados)</option>
              <option value="B">Bebidas</option>
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="recetas-filtro-estado" className="text-xs font-bold uppercase opacity-60 block mb-1">Estado:</label>
            <select
              id="recetas-filtro-estado"
              value={filtroEstado}
              onChange={(e) => { setFiltroEstado(e.target.value as 'todos' | 'A' | 'I'); setPage(1); }}
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            >
              <option value="todos">Todos</option>
              <option value="A">Activa</option>
              <option value="I">Inactiva</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              onClick={() => { setFiltroTextoProducto(''); setFiltroTipoProducto('todos'); setFiltroEstado('todos'); setPage(1); }}
              className="rounded-lg border border-[#E8E1DB] bg-white px-3 py-2 text-xs font-semibold text-[#A61E22] hover:bg-[#FFF8F3] hover:text-[#7F1518]"
            >
              Limpiar filtros
            </button>
          </div>
        </div>
      </div>

      {cargando ? (
        <Loading text="Cargando recetas…" />
      ) : recetas.length === 0 ? (
        <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>No hay recetas registradas.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E8E1DB] bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F5F5F5] text-left text-xs uppercase tracking-wider text-[#333]/60">
                <th className="px-3 py-3">Producto</th>
                <th className="px-3 py-3">Número de insumos</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F5]">
              {recetas.map((receta) => (
                <tr key={receta.productoId} className="align-top hover:bg-[#FFFCFA]">
                  <td className="px-3 py-3">
                    <div className="font-semibold">{receta.producto}</div>
                    <div className="text-xs text-[#333]/50">
                      ID {receta.productoId} · {receta.insumos.filter((insumo) => insumo.estado === 'A').length} insumos activos
                    </div>
                  </td>
                  <td className="px-3 py-3">{receta.insumos.filter((insumo) => insumo.estado === 'A').length}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                      receta.estado === 'A' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'
                    }`}>
                      {receta.estado === 'A' ? 'Activa' : 'Inactiva'}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        className="rounded-lg bg-[#A61E22] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#7F1518]"
                        onClick={() => abrirEdicion(receta)}
                      >
                        Editar
                      </button>
                      <button
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
                        onClick={() => void verCostoReceta(receta.productoId)}
                      >
                        Costo
                      </button>
                      <button
                        disabled={guardando}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-50 ${receta.estado === 'A' ? 'bg-[#A61E22] hover:bg-[#7F1518]' : 'bg-green-600 hover:bg-green-700'}`}
                        onClick={() => void cambiarEstadoReceta(receta)}
                      >
                        {receta.estado === 'A' ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-center gap-2 mt-4">
        <button disabled={page <= 1} onClick={() => setPage((x) => Math.max(1, x - 1))} className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:opacity-50">← Anterior</button>
        <span className="text-sm">Página {page} de {totalPaginas}</span>
        <button disabled={page >= totalPaginas} onClick={() => setPage((x) => x + 1)} className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:opacity-50">Siguiente →</button>
      </div>

      {modalRec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-5">
          <div className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <h2 className="text-xl font-bold text-[#7F1518] mb-4">{recetaEditando !== null ? 'Editar receta' : 'Nueva receta'}</h2>
            <label className="mb-5 flex max-w-xl flex-col gap-1">
              <span className="text-xs font-bold uppercase opacity-60">Producto *</span>
              <select
                disabled={recetaEditando !== null || cargandoMaestros}
                value={productoId || ''}
                onChange={(e) => setProductoId(Number(e.target.value))}
                className="rounded-lg border border-[#E8E1DB] bg-[#F5F5F5] px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">
                  {cargandoMaestros ? 'Cargando productos…' : platos.length ? 'Seleccionar producto…' : 'No hay productos activos'}
                </option>
                {platos.map((plato) => (
                  <option key={plato.id} value={plato.id}>
                    {plato.nombre} ({plato.tipo === 'B' ? 'Bebida' : 'Preparado'})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-[#E8E1DB] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[#7F1518]">Insumos disponibles</h3>
                    <p className="text-xs text-[#333]/60">Consulta el stock actual; la cantidad de la receta se define a la derecha.</p>
                  </div>
                  <span className="text-xs text-[#333]/60">{insumosDisponibles.length} insumos</span>
                </div>
                <input
                  type="search"
                  value={busquedaInsumo}
                  onChange={(e) => setBusquedaInsumo(e.target.value)}
                  placeholder="Buscar insumo…"
                  className="mb-3 w-full rounded-lg border border-[#E8E1DB] px-3 py-2 text-sm outline-none focus:border-[#A61E22]"
                />
                <div className="max-h-[48vh] overflow-y-auto rounded-lg border border-[#F0ECE8]">
                  {cargandoMaestros ? (
                    <p className="p-4 text-sm text-[#333]/60">Cargando insumos…</p>
                  ) : insumosDisponibles.length === 0 ? (
                    <p className="p-4 text-sm text-[#333]/60">{insumos.length ? 'No hay más insumos para agregar.' : 'No hay insumos activos.'}</p>
                  ) : (
                    <table className="w-full table-fixed text-sm">
                      <thead className="sticky top-0 bg-[#F5F5F5] text-left text-xs uppercase text-[#333]/60">
                        <tr>
                          <th className="w-[55%] px-3 py-2.5">Nombre</th>
                          <th className="w-[25%] px-3 py-2.5 text-right">Stock</th>
                          <th className="w-[20%] px-3 py-2.5 text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE8]">
                        {insumosDisponibles.map((insumo) => (
                          <tr key={insumo.id}>
                            <td className="px-3 py-2.5">{insumo.nombre}</td>
                            <td className={`whitespace-nowrap px-3 py-2.5 text-right font-medium ${insumo.stock > 0 ? 'text-[#333]/70' : 'text-amber-700'}`}>
                              {insumo.stock} {insumo.unidad}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => agregarInsumo(insumo)}
                                className="rounded-md border border-[#A61E22] px-2.5 py-1.5 text-xs font-semibold text-[#A61E22] hover:bg-[#FFF8F3]"
                              >
                                Agregar
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-[#E8E1DB] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[#7F1518]">Insumos seleccionados</h3>
                    <p className="text-xs text-[#333]/60">Indica cuánto de cada insumo requiere la receta.</p>
                  </div>
                  <span className="text-xs text-[#333]/60">{insumosSeleccionadosActivos.length} seleccionados</span>
                </div>
                <div className="max-h-[56vh] min-h-40 overflow-y-auto rounded-lg border border-[#F0ECE8]">
                  {insumosSeleccionadosActivos.length === 0 ? (
                    <p className="p-4 text-sm text-[#333]/60">Agrega insumos desde la grilla de disponibles.</p>
                  ) : (
                    <table className="w-full table-fixed text-sm">
                      <thead className="sticky top-0 bg-[#F5F5F5] text-left text-xs uppercase text-[#333]/60">
                        <tr>
                          <th className="w-[40%] px-3 py-2.5">Nombre</th>
                          <th className="w-[40%] px-3 py-2.5 text-right">Cantidad requerida</th>
                          <th className="w-[20%] px-3 py-2.5 text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE8]">
                        {insumosSeleccionadosActivos.map((insumo) => (
                          <tr key={insumo.id}>
                            <td className="px-3 py-2.5">
                              <span>{insumo.nombre}</span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="grid grid-cols-[6rem_2.5rem] items-center justify-end gap-2">
                                <NumericInput
                                  min="0.001"
                                  max="9999999.999"
                                  step="0.001"
                                  aria-label={`Cantidad requerida de ${insumo.nombre}`}
                                  value={insumo.cantidad}
                                  onChange={(e) => setSeleccionados((actuales) => actuales.map((item) =>
                                    item.id === insumo.id ? { ...item, cantidad: Number(e.target.value) } : item,
                                  ))}
                                  className="w-24 rounded-md border border-[#E8E1DB] px-2 py-1.5 text-right text-sm"
                                />
                                <span className="text-left text-xs text-[#333]/60">{insumo.unidad}</span>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center align-middle">
                              <button
                                type="button"
                                onClick={() => setSeleccionados((actuales) => actuales.filter((item) => item.id !== insumo.id))}
                                aria-label={`Quitar ${insumo.nombre}`}
                                title={`Quitar ${insumo.nombre}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#A61E22] hover:bg-red-50"
                              >
                                <Trash2 size={16} aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </div>

            {modalError && <p className="mt-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{modalError}</p>}
            <div className="mt-5 flex justify-end gap-3">
              <button onClick={cerrarModalReceta} disabled={guardando} className="rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold hover:bg-[#D9D9D9] disabled:opacity-60">
                Cancelar
              </button>
              <button
                onClick={() => void handleGuardarReceta()}
                disabled={guardando || cargandoMaestros}
                className="rounded-xl bg-[#A61E22] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518] disabled:opacity-60"
              >
                {guardando ? 'Guardando…' : 'Guardar receta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalCosto && costoVer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 sm:p-6">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#7F1518] mb-4">Costo de Receta — {costoVer.producto}</h2>
            <p className="text-sm text-gray-500 mb-4">Desglose por insumo y costo total estimado.</p>
            <div className="space-y-3">
              {costoVer.detalles.map((detalle) => (
                <div key={detalle.insumo} className="flex justify-between items-center p-2 rounded bg-[#F5F5F5]">
                  <div>
                    <p className="text-sm font-medium">{detalle.insumo}</p>
                    <p className="text-xs text-gray-500">{detalle.cantidad} {detalle.unidad}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">S/ {detalle.subtotal.toFixed(2)}</p>
                    <p className="text-xs text-gray-500">S/ {detalle.costoUnitario.toFixed(2)} / {detalle.unidad}</p>
                  </div>
                </div>
              ))}
              <div className="mt-4 pt-4 border-t flex justify-between">
                <span className="font-bold text-lg">Costo total:</span>
                <span className="font-bold text-lg text-[#7F1518]">S/ {costoVer.costoTotal.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex justify-end mt-6">
              <button onClick={() => setModalCosto(false)} className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]">Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
