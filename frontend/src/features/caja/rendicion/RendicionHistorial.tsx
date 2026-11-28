import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/shared/services/api-client';
import { leerPermisos } from '@/features/auth/login/auth-service';
import { useToast } from '@/shared/ui/use-toast';
import { fmtDate, fmtPEN } from '@/lib/format';
import type { EstadoRendicion, RendicionHistorial as RegistroRendicion, RepartidorRendicion } from '@/shared/types/rendicion';

function descargar(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function nombreEstado(estado: EstadoRendicion): string {
  if (estado === 'V') return 'Validada';
  if (estado === 'O') return 'Observada';
  return 'Recibida · pendiente';
}

function claseEstado(estado: EstadoRendicion): string {
  if (estado === 'V') return 'is-ok';
  if (estado === 'O') return 'is-danger';
  return 'is-info';
}

async function obtenerHistorialCompleto(
  filters: { repartidorId?: number; estado?: EstadoRendicion; desde?: string; hasta?: string },
): Promise<RegistroRendicion[]> {
  const rows: RegistroRendicion[] = [];
  for (let page = 1; ; page += 1) {
    const batch = await api.getRendiciones({ ...filters, page, limit: 200 });
    rows.push(...batch.data);
    if (!batch.hasMore) return rows;
  }
}

/** Historial de rendiciones de delivery: consulta, valida y descarga constancias. */
export function RendicionHistorial() {
  const { toast } = useToast();
  const [repartidores, setRepartidores] = useState<RepartidorRendicion[]>([]);
  const [repartidorId, setRepartidorId] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState<'' | EstadoRendicion>('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [historial, setHistorial] = useState<RegistroRendicion[]>([]);
  const [historialPage, setHistorialPage] = useState(1);
  const [puedeContinuar, setPuedeContinuar] = useState(false);
  const [loading, setLoading] = useState(false);
  const permisos = useMemo(() => leerPermisos(), []);
  const puedeValidar = permisos.includes('REN_VALIDAR');

  const filtros = useMemo(() => ({
    ...(repartidorId ? { repartidorId: Number(repartidorId) } : {}),
    ...(estadoFiltro ? { estado: estadoFiltro } : {}),
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
  }), [repartidorId, estadoFiltro, desde, hasta]);

  const cargarHistorial = useCallback(async (page = historialPage) => {
    setLoading(true);
    try {
      const result = await api.getRendiciones({ ...filtros, page, limit: 50 });
      setHistorial(result.data);
      setPuedeContinuar(result.hasMore);
    } catch (error) {
      toast({ title: 'No se pudo cargar el historial', description: (error as Error).message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [filtros, historialPage, toast]);

  useEffect(() => {
    let active = true;
    api.getRepartidoresRendicion()
      .then((staff) => { if (active) setRepartidores(staff); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    void cargarHistorial(historialPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historialPage, filtros]);

  const validar = async (id: number) => {
    setLoading(true);
    try {
      await api.validarRendicion(id);
      toast({ title: `Rendición #${id} validada`, variant: 'success' });
      await cargarHistorial(historialPage);
    } catch (error) {
      toast({ title: 'No se pudo validar la rendición', description: (error as Error).message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const descargarPdf = async (id: number) => {
    try {
      const record = await api.getRendicionPdf(id);
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const pdf = new jsPDF();
      pdf.setFontSize(18);
      pdf.text(`Rendición de delivery #${record.id}`, 14, 20);
      pdf.setFontSize(11);
      pdf.text(`Repartidor: ${record.repartidor} (#${record.repartidorId})`, 14, 30);
      pdf.text(`Fecha: ${new Date(record.fecha).toLocaleString('es-PE')}`, 14, 37);
      pdf.text(`Estado: ${nombreEstado(record.estado)}`, 14, 44);
      pdf.text(`Esperado: ${fmtPEN(record.montoEsperado)}`, 14, 51);
      pdf.text(`Entregado: ${fmtPEN(record.montoEntregado)}`, 14, 58);
      pdf.text(`Diferencia: ${fmtPEN(record.diferencia)}`, 14, 65);
      let y = 72;
      if (record.registradoPor) { pdf.text(`Recibido en Caja por: ${record.registradoPor}`, 14, y); y += 7; }
      if (record.observaciones) {
        const lines = pdf.splitTextToSize(`Observación: ${record.observaciones}`, 180);
        pdf.text(lines, 14, y);
        y += lines.length * 5 + 2;
      }
      autoTable(pdf, {
        startY: y + 2,
        head: [['Pedido', 'Esperado']],
        body: record.pedidos.map((p) => [String(p.pedidoId), fmtPEN(p.totalEsperado)]),
      });
      pdf.save(`rendicion-${record.id}.pdf`);
    } catch (error) {
      toast({ title: 'No se pudo generar el PDF', description: (error as Error).message, variant: 'destructive' });
    }
  };

  const exportarExcel = async () => {
    try {
      const { default: ExcelJS } = await import('exceljs');
      const rows = await obtenerHistorialCompleto(filtros);
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Rendiciones');
      sheet.columns = [
        { header: 'N°', key: 'id', width: 12 },
        { header: 'Fecha', key: 'fecha', width: 22 },
        { header: 'Repartidor', key: 'repartidor', width: 28 },
        { header: 'Estado', key: 'estado', width: 24 },
        { header: 'Esperado', key: 'esperado', width: 16 },
        { header: 'Entregado', key: 'entregado', width: 16 },
        { header: 'Diferencia', key: 'diferencia', width: 16 },
        { header: 'Pedidos', key: 'pedidos', width: 32 },
        { header: 'Observaciones', key: 'observaciones', width: 40 },
      ];
      sheet.addRows(rows.map((row) => ({
        id: row.id,
        fecha: new Date(row.fecha).toLocaleString('es-PE'),
        repartidor: row.repartidor,
        estado: nombreEstado(row.estado),
        esperado: row.montoEsperado,
        entregado: row.montoEntregado,
        diferencia: row.diferencia,
        pedidos: row.pedidos.map((p) => p.pedidoId).join(', '),
        observaciones: row.observaciones ?? '',
      })));
      sheet.getRow(1).font = { bold: true };
      const buffer = await workbook.xlsx.writeBuffer();
      descargar(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        'historial-rendiciones.xlsx',
      );
    } catch (error) {
      toast({ title: 'No se pudo exportar el historial', description: (error as Error).message, variant: 'destructive' });
    }
  };

  const exportarPdf = async () => {
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const rows = await obtenerHistorialCompleto(filtros);
      const pdf = new jsPDF({ orientation: 'landscape' });
      pdf.setFontSize(16);
      pdf.text('Historial de rendiciones de delivery', 14, 18);
      pdf.setFontSize(10);
      pdf.text(`Registros: ${rows.length}`, 14, 25);
      autoTable(pdf, {
        startY: 30,
        head: [['N°', 'Fecha', 'Repartidor', 'Estado', 'Esperado', 'Entregado', 'Diferencia', 'Pedidos']],
        body: rows.map((row) => [
          String(row.id),
          new Date(row.fecha).toLocaleString('es-PE'),
          row.repartidor,
          nombreEstado(row.estado),
          fmtPEN(row.montoEsperado),
          fmtPEN(row.montoEntregado),
          fmtPEN(row.diferencia),
          row.pedidos.map((p) => p.pedidoId).join(', '),
        ]),
      });
      pdf.save('historial-rendiciones.pdf');
    } catch (error) {
      toast({ title: 'No se pudo exportar el PDF', description: (error as Error).message, variant: 'destructive' });
    }
  };

  const limpiar = () => {
    setRepartidorId('');
    setEstadoFiltro('');
    setDesde('');
    setHasta('');
    setHistorialPage(1);
  };

  return (
    <section className="rendicion historial">
      <div className="historial__head">
        <div>
          <h2>Historial de rendiciones</h2>
          <p>Consulta, valida y descarga las constancias de efectivo recibido.</p>
        </div>
        <div className="historial__export">
          <button type="button" className="y-btn line sm" onClick={() => void exportarPdf()} disabled={loading}>PDF</button>
          <button type="button" className="y-btn line sm" onClick={() => void exportarExcel()} disabled={loading}>Excel</button>
        </div>
      </div>

      <div className="historial__filters">
        <label className="rendicion__field">
          <span>Repartidor</span>
          <select value={repartidorId} onChange={(e) => { setRepartidorId(e.target.value); setHistorialPage(1); }} aria-label="Filtrar por repartidor">
            <option value="">Todos los repartidores</option>
            {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
        </label>
        <label className="rendicion__field">
          <span>Estado</span>
          <select value={estadoFiltro} onChange={(e) => { setEstadoFiltro(e.target.value as '' | EstadoRendicion); setHistorialPage(1); }} aria-label="Filtrar por estado">
            <option value="">Todos los estados</option>
            <option value="R">Recibida · pendiente</option>
            <option value="O">Observada</option>
            <option value="V">Validada</option>
          </select>
        </label>
        <label className="rendicion__field">
          <span>Desde</span>
          <input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setHistorialPage(1); }} aria-label="Desde" />
        </label>
        <label className="rendicion__field">
          <span>Hasta</span>
          <input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setHistorialPage(1); }} aria-label="Hasta" />
        </label>
        <button type="button" className="y-btn ghost sm historial__clear" onClick={limpiar}>Limpiar</button>
      </div>

      <div className="rendicion__table-wrap">
        <table className="rendicion__table">
          <thead>
            <tr>
              <th>N° / fecha</th>
              <th>Repartidor / pedidos</th>
              <th>Estado</th>
              <th className="is-right">Esperado</th>
              <th className="is-right">Entregado</th>
              <th className="is-right">Diferencia</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {historial.map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="rendicion__td-id">#{r.id}</div>
                  <div className="rendicion__direccion">{fmtDate(r.fecha)}</div>
                </td>
                <td>
                  <div className="rendicion__cliente">{r.repartidor}</div>
                  <div className="rendicion__direccion">Pedidos: {r.pedidos.map((p) => p.pedidoId).join(', ')}</div>
                </td>
                <td><span className={`rendicion__chip ${claseEstado(r.estado)}`}>{nombreEstado(r.estado)}</span></td>
                <td className="is-right rendicion__td-monto">{fmtPEN(r.montoEsperado)}</td>
                <td className="is-right rendicion__td-monto">{fmtPEN(r.montoEntregado)}</td>
                <td className="is-right rendicion__td-monto">{fmtPEN(r.diferencia)}</td>
                <td>
                  <div className="historial__acciones">
                    <button type="button" className="y-btn ghost sm" onClick={() => void descargarPdf(r.id)}>PDF</button>
                    {puedeValidar && r.estado !== 'V' && (
                      <button type="button" className="y-btn ghost sm is-ok" disabled={loading} onClick={() => void validar(r.id)}>Validar</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {historial.length === 0 && (
              <tr><td colSpan={7} className="rendicion__empty">{loading ? 'Cargando…' : 'No hay rendiciones para estos filtros.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="rendicion__pager">
        <div className="rendicion__pager-info">Página {historialPage}</div>
        <div className="rendicion__pager-actions">
          <button type="button" className="y-btn line sm" disabled={historialPage <= 1 || loading} onClick={() => setHistorialPage(historialPage - 1)}>Anterior</button>
          <button type="button" className="y-btn line sm" disabled={!puedeContinuar || loading} onClick={() => setHistorialPage(historialPage + 1)}>Siguiente</button>
        </div>
      </div>
    </section>
  );
}
