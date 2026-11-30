import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { Loading } from '../../../components/ui';
import { getStockInsumos } from './inventario-service';
import type { StockInsumoView } from './inventario-service';

export function AdminInventarioPage() {
  const [insumosTabla, setInsumosTabla] = useState<StockInsumoView[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroNombre, setFiltroNombre] = useState<string>('');
  const [filtroUnidadId, setFiltroUnidadId] = useState<number | null>(null);
  const [incluirSinControl, setIncluirSinControl] = useState(false);
  const [filtroOrdenarPor, setFiltroOrdenarPor] = useState<'nombre' | 'stock_actual'>('nombre');
  const [filtroOrdenDireccion, setFiltroOrdenDireccion] = useState<'asc' | 'desc'>('asc');
  const [unidadesInsumo, setUnidadesInsumo] = useState<{ id: number; nombre: string }[]>([]);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const res2 = await getStockInsumos({
        nombre: filtroNombre || undefined,
        unidadId: filtroUnidadId === null ? undefined : filtroUnidadId,
        incluirSinControl,
        ordenarPor: filtroOrdenarPor,
        ordenDireccion: filtroOrdenDireccion,
      });
      setInsumosTabla(res2);
      const filtrosActivos = filtroNombre || filtroUnidadId !== null;
      if (!filtrosActivos) {
        setUnidadesInsumo(Array.from(new Map(
          res2.filter((r) => r.unidadId !== null && r.unidadMedida)
            .map((r) => [r.unidadId!, r.unidadMedida!]),
        ), ([id, nombre]) => ({ id, nombre })));
      }
    } catch {
      setError('No fue posible cargar los datos.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, [filtroNombre, filtroUnidadId, incluirSinControl, filtroOrdenarPor, filtroOrdenDireccion]);

  const handleExportarExcel = async () => {
    if (insumosTabla.length === 0) return;
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Insumos');
    sheet.columns = [
      { header: 'Insumo', key: 'producto', width: 30 },
      { header: 'Categoría', key: 'categoria', width: 20 },
      { header: 'Clasificación', key: 'clasificacion', width: 20 },
      { header: 'Stock Actual', key: 'stockActual', width: 15 },
      { header: 'Unidad', key: 'unidadMedida', width: 15 },
      { header: 'Control de stock', key: 'controlStock', width: 18 },
    ];
    const rows = insumosTabla.map((s) => ({
      producto: s.producto,
      categoria: s.categoria ?? '—',
      clasificacion: s.clasificacion ?? '—',
      unidadMedida: s.unidadMedida ?? '—',
      stockActual: s.controlaStock ? s.stockActual : '—',
      controlStock: s.controlaStock ? 'CONTROLADO' : 'SIN CONTROL',
    }));
    sheet.addRows(rows);
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `insumos_${new Date().toISOString().slice(0, 10)}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 100);
  };

  const handleExportarPDF = async () => {
    if (insumosTabla.length === 0) return;
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const pdf = new jsPDF({ orientation: 'landscape' });
    pdf.setFontSize(14);
    pdf.text('Informe de Insumos', 14, 15);
    pdf.setFontSize(10);
    pdf.text(`Generado: ${new Date().toLocaleString()}`, 14, 25);
    autoTable(pdf, {
      startY: 35,
      head: [['Insumo', 'Categoría', 'Clasificación', 'Stock Actual', 'Unidad', 'Control de stock']],
      body: insumosTabla.map((s) => [
        s.producto,
        s.categoria ?? '—',
        s.clasificacion ?? '—',
        s.controlaStock ? s.stockActual.toString() : '—',
        s.unidadMedida ?? '—',
        s.controlaStock ? 'CONTROLADO' : 'SIN CONTROL',
      ]),
    });
    pdf.save(`insumos_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold" style={{ color: 'var(--fg)' }}>Inventario</h1>
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase opacity-60 mr-1">Reportes:</span>
          <button
            onClick={() => void handleExportarExcel()}
            disabled={cargando || insumosTabla.length === 0}
            className="rounded-lg bg-[#A61E22] px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#7F1518] disabled:opacity-50"
          >
            <FileText size={16} /> Excel
          </button>
          <button
            onClick={() => void handleExportarPDF()}
            disabled={cargando || insumosTabla.length === 0}
            className="rounded-lg bg-[#A61E22] px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#7F1518] disabled:opacity-50"
          >
            <FileText size={16} /> PDF
          </button>
        </div>
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm text-[#333]">
          <input
            type="checkbox"
            checked={incluirSinControl}
            onChange={(e) => setIncluirSinControl(e.target.checked)}
            className="h-4 w-4 accent-[#A61E22]"
          />
          Mostrar también insumos sin control de stock
        </label>
      </div>

      {error && <div className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error} <button onClick={() => setError(null)} className="ml-2 underline">Cerrar</button></div>}

      <div className="rounded-xl bg-[#F5F5F5]/60 p-4 mb-6 shadow-sm border border-[#F5F5F5]">
        <div className="flex items-center mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[#333]/60 mr-2">Filtros</span>
        </div>
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="min-w-0 xl:col-span-2">
            <label className="text-xs font-bold uppercase opacity-60 block mb-1">Buscar insumo:</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#333]/40 text-xs">🔍</span>
              <input
                type="text"
                value={filtroNombre}
                onChange={(e) => setFiltroNombre(e.target.value)}
                placeholder="Ej. arroz, pollo, aceite"
                className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm pl-9 focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
              />
            </div>
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold uppercase opacity-60 block mb-1">Unidad:</label>
            <select
              value={filtroUnidadId ?? ''}
              onChange={(e) => setFiltroUnidadId(e.target.value ? Number(e.target.value) : null)}
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            >
              <option value="">Todas las unidades</option>
              {unidadesInsumo.map((u) => (
                <option key={u.id} value={u.id}>{u.nombre}</option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold uppercase opacity-60 block mb-1">Ordenar por:</label>
            <select
              value={filtroOrdenarPor}
              onChange={(e) => setFiltroOrdenarPor(e.target.value as 'nombre' | 'stock_actual')}
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            >
              <option value="nombre">Nombre</option>
              <option value="stock_actual">Stock actual</option>
            </select>
          </div>
          <div className="min-w-0">
            <label className="text-xs font-bold uppercase opacity-60 block mb-1">Dirección:</label>
            <select
              value={filtroOrdenDireccion}
              onChange={(e) => setFiltroOrdenDireccion(e.target.value as 'asc' | 'desc')}
              className="w-full rounded-lg bg-white border border-[#E8E1DB] px-3 py-2 text-sm focus:border-[#A61E22] focus:ring-1 focus:ring-[#A61E22] outline-none"
            >
              <option value="asc">Ascendente</option>
              <option value="desc">Descendente</option>
            </select>
          </div>
          <div className="flex min-w-0 items-end">
            <button
              onClick={() => {
                setFiltroNombre('');
                setFiltroUnidadId(null);
                setIncluirSinControl(false);
                setFiltroOrdenarPor('nombre');
                setFiltroOrdenDireccion('asc');
              }}
              className="rounded-lg border border-[#E8E1DB] bg-white px-3 py-2 text-xs font-semibold text-[#A61E22] hover:bg-[#FFF8F3] hover:text-[#7F1518]"
            >
              Limpiar filtros
            </button>
          </div>
        </div>
      </div>

      {cargando ? (
        <Loading text="Cargando inventario…" />
      ) : insumosTabla.length === 0 ? (
        <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
          {incluirSinControl ? 'No hay insumos que coincidan con los filtros.' : 'No hay insumos con control de stock.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#F5F5F5] text-left text-xs uppercase tracking-wider text-[#333]/60">
                <th className="px-3 py-2">Insumo</th>
                <th className="px-3 py-2">Categoría</th>
                <th className="px-3 py-2">Clasificación</th>
                <th className="px-3 py-2 text-right">Stock Actual</th>
                <th className="px-3 py-2">Unidad</th>
                <th className="px-3 py-2">Control de stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F5]">
              {insumosTabla.map((s) => (
                <tr key={s.idProducto} className="hover:bg-[#F5F5F5]">
                  <td className="px-3 py-2">{s.producto}</td>
                  <td className="px-3 py-2">{s.categoria || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${clasificacionColor(s.clasificacion)}`}>
                      {s.clasificacion ? s.clasificacion.charAt(0).toUpperCase() + s.clasificacion.slice(1).toLowerCase() : '—'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">{s.controlaStock ? s.stockActual : '—'}</td>
                  <td className="px-3 py-2">{s.unidadMedida || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                      s.controlaStock ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                    }`}>
                      {s.controlaStock ? 'CONTROLADO' : 'SIN CONTROL'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-center gap-2 mt-4">
        <span className="text-sm">Mostrando {insumosTabla.length} insumos</span>
      </div>
    </div>
  );
}

function clasificacionColor(c: string | null): string {
  if (!c) return 'text-[#333333]/60 bg-[#F5F5F5]';
  const colores: Record<string, string> = {
    VEGETALES: 'text-[#166534] bg-[#DCFCE7]',
    CARNES: 'text-[#991B1B] bg-[#FEE2E2]',
    ABARROTES: 'text-[#92400E] bg-[#FEF3C7]',
    MARISCOS: 'text-[#0C4A6E] bg-[#E0F2FE]',
    LACTEOS: 'text-[#6D28D9] bg-[#F3E8FF]',
    BEBIDAS: 'text-[#047857] bg-[#CCFBF1]',
    LICORES: 'text-[#7C3AED] bg-[#EDE9FE]',
    POSTRES: 'text-[#DB2777] bg-[#FCE7F3]',
    PLATOS: 'text-[#B45309] bg-[#FFEDD5]',
    SOPAS: 'text-[#0891B2] bg-[#CCFBF1]',
    CHIFA: 'text-[#B45309] bg-[#FFEDD5]',
    COMBOS: 'text-[#1D4ED8] bg-[#DBEAFE]',
    ENTRADAS: 'text-[#DC2626] bg-[#FCA5A5]',
    ESPECIAS: 'text-[#7C2D12] bg-[#FEF3C7]',
    ALMACEN: 'text-[#4B5563] bg-[#E5E7EB]',
    GENERAL: 'text-[#6B7280] bg-[#F3F4F6]',
  };
  return colores[c] || 'text-[#333333]/60 bg-[#F5F5F5]';
}
