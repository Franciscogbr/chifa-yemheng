import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Download, Receipt, FileText } from 'lucide-react';
import { Loading } from '../../../components/ui';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { API_URL } from '../../../lib/api-url';
import type { jsPDF as JsPDF } from 'jspdf';

export function ClienteComprobantePage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { token } = useClienteAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);
  const descargaAutomaticaRealizada = useRef(false);

  useEffect(() => {
    if (!token || !id) return;
    setLoading(true);
    setError(null);
    fetch(`${API_URL}/cliente/pedidos/${id}/comprobante`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? 'No se pudo cargar el comprobante.');
        }
        return res.json();
      })
      .then(setData)
      .catch((e) => {
        setError(e instanceof Error ? e.message : 'No se pudo cargar el comprobante.');
      })
      .finally(() => setLoading(false));
  }, [token, id]);

  useEffect(() => {
    if (
      searchParams.get('descargar') === '1'
      && data
      && !descargaAutomaticaRealizada.current
    ) {
      descargaAutomaticaRealizada.current = true;
      void descargarPdf();
    }
  });

  if (loading) return (
    <div className="y-shell" style={{ padding: 24 }}><Loading text="Cargando comprobante…" /></div>
  );

  if (error || !data) {
    return (
      <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 480, margin: '0 auto' }}>
        <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
          <Receipt size={32} style={{ marginBottom: 12 }} />
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>Comprobante no disponible</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>{error || 'No se encontró el comprobante.'}</p>
          <Link className="y-btn line" to="/cliente/compras" style={{ marginTop: 16, display: 'inline-flex' }}>Volver a mis comprobantes</Link>
        </div>
      </div>
    );
  }

  const { venta, pedido, cliente, comprobante, emisor, pagos, detalles } = data;

  const fecha = venta?.f_venta ? new Date(venta.f_venta).toLocaleDateString('es-PE') : '';
  const hora = venta?.f_venta ? new Date(venta.f_venta).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '';
  const total = Number(venta?.total ?? 0);
  const subtotal = Number(venta?.subtotal ?? 0);
  const igv = Number(venta?.igv ?? 0);
  const descuento = Number(venta?.descuento ?? 0);
  const servicio = Number(venta?.servicio ?? 0);

  const nombreCliente = cliente?.persona
    ? `${cliente.persona.nombre} ${cliente.persona.ap_paterno ?? ''} ${cliente.persona.ap_materno ?? ''}`.trim()
    : cliente?.razon_social || 'Cliente';
  const docCliente = cliente?.persona?.n_documento || cliente?.ruc || '';
  const tipoDocCliente = cliente?.tipo_identidad?.n_tipoidentidad || 'RUC';

  const nombreEmisor = emisor?.razon_social || 'YEMHENG';
  const rucEmisor = emisor?.ruc || '';
  const dirEmisor = emisor?.direccion_fiscal || '';

  const cajero = venta?.usuario ?? venta?.cajero ?? '—';
  const estadoVenta = venta?.estado ?? 'E';
  const estadoLabel = estadoVenta === 'A' ? 'ANULADA' : 'EMITIDA';

  const tieneDescuento = descuento > 0;
  const tieneServicio = servicio > 0;

  const tipoDocLabel = venta?.tipodocumento === '01' ? 'Factura Electrónica' : 'Boleta Electrónica';

  async function descargarPdf() {
    setDescargandoPdf(true);
    setErrorPdf(null);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, 297] });
      const centro = 40;
      const ancho = 72;
      let y = 8;

      pdf.setTextColor(0, 0, 0);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      const nombreEmisorLineas = pdf.splitTextToSize(nombreEmisor, ancho);
      pdf.text(nombreEmisorLineas, centro, y, { align: 'center' });
      y += nombreEmisorLineas.length * 5 + 1;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      for (const linea of [`RUC: ${rucEmisor}`, dirEmisor]) {
        if (!linea) continue;
        const lineas = pdf.splitTextToSize(linea, ancho);
        pdf.text(lineas, centro, y, { align: 'center' });
        y += lineas.length * 3.5;
      }

      y += 2;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(tipoDocLabel, centro, y, { align: 'center' });
      y += 4;
      pdf.setFontSize(9);
      pdf.text(`${comprobante?.serie ?? '—'}-${comprobante?.numero ?? '—'}`, centro, y, { align: 'center' });
      y += 4;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.text(`${fecha} ${hora} · ${estadoLabel}`, centro, y, { align: 'center' });
      y += 4;
      pdf.line(4, y, 76, y);
      y += 4;

      for (const [etiqueta, valor] of [
        ['Cliente', nombreCliente],
        [tipoDocCliente, docCliente],
        ['Atendió', cajero],
        ['Mesa', String(pedido?.id_mesa ?? '—')],
      ]) {
        const lineas = pdf.splitTextToSize(`${etiqueta}: ${valor}`, ancho);
        pdf.text(lineas, 4, y);
        y += lineas.length * 3.5;
      }

      const columnas: { header: string; dataKey: string }[] = [
        { header: 'Producto', dataKey: 'producto' },
        { header: 'Cant.', dataKey: 'cantidad' },
        { header: 'P.Unit.', dataKey: 'precio' },
        ...(tieneDescuento ? [{ header: 'Desc.', dataKey: 'descuento' }] : []),
        { header: 'Importe', dataKey: 'importe' },
      ];
      const filas: Record<string, string>[] = (detalles ?? []).map((detalle: Record<string, unknown>) => {
        const cantidad = Number(detalle.cantidad ?? 0);
        const esCombo = detalle.es_combo_principal === 'S';
        return {
          producto: esCombo ? `${cantidad} x ${String(detalle.producto ?? '')}` : String(detalle.producto ?? ''),
          cantidad: esCombo ? '' : String(detalle.cantidad ?? ''),
          precio: esCombo ? '' : Number(detalle.precio_unitario ?? 0).toFixed(2),
          ...(tieneDescuento ? { descuento: Number(detalle.descuento ?? 0).toFixed(2) } : {}),
          importe: Number(detalle.sub_total ?? 0).toFixed(2),
        };
      });
      const anchosColumnas = tieneDescuento
        ? { producto: 28, cantidad: 8, precio: 11, descuento: 9, importe: 16 }
        : { producto: 36, cantidad: 8, precio: 12, importe: 16 };

      autoTable(pdf, {
        startY: y,
        head: [columnas.map((columna) => columna.header)],
        body: filas.map((fila: Record<string, string>) => columnas.map((columna) => fila[columna.dataKey] ?? '')),
        theme: 'plain',
        margin: { left: 4, right: 4 },
        styles: { fontSize: 7, cellPadding: 1, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.1, overflow: 'linebreak' },
        headStyles: { fontStyle: 'bold', lineWidth: 0.2 },
        columnStyles: Object.fromEntries(
          Object.entries(anchosColumnas).map(([key, cellWidth]) => [
            columnas.findIndex((columna) => columna.dataKey === key),
            { cellWidth, halign: key === 'producto' ? 'left' : 'right' },
          ]),
        ),
      });

      const finTabla = (pdf as JsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
      if (finTabla > 245) pdf.addPage();
      let resumenY = (finTabla > 245 ? 8 : finTabla + 4);
      const agregarImporte = (etiqueta: string, importe: number, negrita = false) => {
        pdf.setFont('helvetica', negrita ? 'bold' : 'normal');
        pdf.text(etiqueta, 4, resumenY);
        pdf.text(importe.toFixed(2), 76, resumenY, { align: 'right' });
        resumenY += 4;
      };

      agregarImporte('Subtotal', subtotal);
      if (tieneDescuento) agregarImporte('Descuento', -descuento);
      agregarImporte('IGV (18%)', igv);
      if (tieneServicio) agregarImporte('Servicio', servicio);
      agregarImporte('TOTAL', total, true);

      if ((pagos ?? []).length > 0) {
        resumenY += 2;
        pdf.setFont('helvetica', 'bold');
        pdf.text('Formas de pago', 4, resumenY);
        resumenY += 4;
        pdf.setFont('helvetica', 'normal');
        for (const pago of pagos as any[]) {
          const relacionMetodo = Array.isArray(pago.metodo_pago) ? pago.metodo_pago[0] : pago.metodo_pago;
          const metodo = relacionMetodo?.n_metodopago
            ?? (pago.metodoPagoId === 1 ? 'Efectivo' : pago.metodoPagoId === 2 ? 'Tarjeta' : 'Yape/Plin');
          pdf.text(String(metodo), 4, resumenY);
          pdf.text(Number(pago.monto ?? 0).toFixed(2), 76, resumenY, { align: 'right' });
          resumenY += 4;
        }
      }

      resumenY += 3;
      pdf.line(4, resumenY, 76, resumenY);
      resumenY += 4;
      pdf.setFontSize(7);
      const pie = pdf.splitTextToSize(
        `${nombreEmisor} · ${rucEmisor} · Gracias por su compra. Representación impresa para control interno; no acredita emisión ni validación ante SUNAT.`,
        ancho,
      );
      pdf.text(pie, centro, resumenY, { align: 'center' });

      const tipoArchivo = venta?.tipodocumento === '01' ? 'factura' : 'boleta';
      const serie = String(comprobante?.serie ?? 'comprobante').replace(/[^\w-]/g, '_');
      const numero = String(comprobante?.numero ?? '').replace(/[^\w-]/g, '_');
      pdf.save(`${tipoArchivo}-${serie}-${numero}.pdf`);
    } catch (error) {
      setErrorPdf(error instanceof Error ? `No se pudo generar el PDF: ${error.message}` : 'No se pudo generar el PDF. Inténtalo nuevamente.');
    } finally {
      setDescargandoPdf(false);
    }
  }

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 900, margin: '0 auto' }}>
      <style>{`
        @page {
          size: 80mm auto;
          margin: 3mm;
        }
        @media print {
          html, body, #root {
            width: 80mm !important;
            min-width: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
          }
          body * {
            visibility: hidden !important;
          }
          .cliente-comprobante-print,
          .cliente-comprobante-print * {
            visibility: visible !important;
          }
          .cliente-comprobante-print {
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 74mm !important;
            max-width: 74mm !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            background: #fff !important;
            color: #000 !important;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
            font-size: 10pt !important;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }
          .cliente-comprobante-print table {
            width: 100% !important;
            table-layout: fixed !important;
          }
          .cliente-comprobante-print th,
          .cliente-comprobante-print td {
            padding: 1mm !important;
            overflow-wrap: anywhere !important;
            color: #000 !important;
          }
          .cliente-comprobante-actions {
            display: none !important;
          }
        }
      `}</style>
      <div className="mb-6">
        <div>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Comprobante de venta</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 0' }}>
            {tipoDocLabel} · {comprobante?.serie ?? '—'}-{comprobante?.numero ?? '—'}
          </p>
        </div>
      </div>

      {error && <div className="y-panel" style={{ padding: 16, textAlign: 'center' }}>{error}</div>}

      {data && (
        <div
          className="cliente-comprobante-print"
          style={{
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 24,
            background: '#fff',
            width: '100%',
            maxWidth: '80mm',
            margin: '0 auto',
            color: '#000',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
            fontSize: 11,
          }}
        >
          <div className="flex justify-between items-start mb-6">
            <div className="flex-1">
              <h1 className="text-2xl font-bold text-brown-800 tracking-tighter uppercase">{nombreEmisor}</h1>
              <div className="text-xs text-brown-600 uppercase tracking-wider">Chifa Peruano</div>
              <div className="text-xs text-gray-600">RUC: {rucEmisor}</div>
            </div>
            <div className="text-right text-xs">
              <div className="font-bold">{comprobante?.serie ?? '—'}-{comprobante?.numero ?? '—'}</div>
              <div>{fecha} {hora}</div>
              <div className={`mt-1 text-xs font-bold ${estadoVenta === 'A' ? 'text-red-600' : 'text-brown-800'}`}>
                {estadoLabel}
              </div>
            </div>
          </div>

          <div className="flex justify-between items-center mb-4 pb-2 border-b border-gray-300">
            <div className="flex-1">
              <h2 className="text-lg font-bold text-brown-800">{tipoDocLabel}</h2>
              <p className="text-sm text-gray-600">RUC: {rucEmisor}</p>
            </div>
            <div className="text-right text-sm">
              <div className="font-bold">{comprobante?.serie ?? '—'}-{comprobante?.numero ?? '—'}</div>
              <div>{fecha} {hora}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-4">
            <div className="bg-gray-50 p-2 rounded border border-gray-200">
              <div className="text-xs text-gray-500 uppercase">Cliente</div>
              <div className="text-sm font-bold">{nombreCliente}</div>
              <div className="text-xs text-gray-600">{tipoDocCliente}: {docCliente}</div>
            </div>
            <div className="bg-gray-50 p-2 rounded border border-gray-200">
              <div className="text-xs text-gray-500 uppercase">Atendió / Mesa</div>
              <div className="text-sm font-bold">{cajero}</div>
              <div className="text-xs text-gray-600">Mesa {pedido?.id_mesa ?? '—'}</div>
            </div>
          </div>

          <table className="w-full text-sm border-collapse mb-4">
            <thead>
              <tr className="bg-brown-50 text-brown-700 text-xs border-b border-gray-200">
                <th className="px-2 py-1 text-left font-semibold">Producto</th>
                <th className="px-2 py-1 text-right font-semibold">Cant.</th>
                <th className="px-2 py-1 text-right font-semibold">P. Unit.</th>
                {tieneDescuento ? <th className="px-2 py-1 text-right font-semibold">Desc.</th> : null}
                <th className="px-2 py-1 text-right font-semibold">Importe</th>
              </tr>
            </thead>
            <tbody>
              {(detalles ?? []).map((d: any, i: number) => {
                const descItem = Number(d.descuento ?? 0);
                const esCombo = d.es_combo_principal === 'S';
                return (
                  <tr key={i} className="border-b border-gray-100 last:border-0">
                    <td className="px-2 py-1">{esCombo ? `${d.cantidad} x ${d.producto}` : d.producto}</td>
                    <td className="px-2 py-1 text-right">{esCombo ? '' : d.cantidad}</td>
                    <td className="px-2 py-1 text-right">{esCombo ? '' : Number(d.precio_unitario).toFixed(2)}</td>
                    {tieneDescuento ? <td className="px-2 py-1 text-right">{descItem.toFixed(2)}</td> : null}
                    <td className="px-2 py-1 text-right font-bold">{Number(d.sub_total).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="flex flex-col gap-1 mb-4 text-right">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Subtotal</span>
              <span>{subtotal.toFixed(2)}</span>
            </div>
            {tieneDescuento && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Descuento</span>
                <span className="text-red-600">-{descuento.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">IGV (18%)</span>
              <span>{igv.toFixed(2)}</span>
            </div>
            {tieneServicio && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Servicio</span>
                <span>{servicio.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold">
              <span className="text-gray-800">Total</span>
              <span className="text-brown-800">{total.toFixed(2)}</span>
            </div>
          </div>

          {(pagos ?? []).length > 0 && (
            <div className="mb-4">
              <div className="text-xs text-gray-500 uppercase mb-1">Formas de Pago</div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                {(pagos as any[]).map((pago: any, i: number) => {
                  const metodo = pago.metodoPagoId === 1 ? 'Efectivo' : pago.metodoPagoId === 2 ? 'Tarjeta' : 'Yape/Plin';
                  const referencia = pago.referencia;
                  return (
                    <div key={i} className="px-2 py-1 bg-gray-50 rounded border border-gray-200">
                      <div className="text-xs text-gray-500">{metodo}</div>
                      <div className="text-xs font-bold text-right">{Number(pago.monto).toFixed(2)}</div>
                      {referencia && <div className="text-[10px] text-gray-400 text-right mt-0.5">Ref: {referencia}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-gray-200 text-center text-xs text-gray-500">
            <div>{nombreEmisor}</div>
            <div>{rucEmisor}</div>
            <div>{dirEmisor}</div>
            <div className="mt-1">Gracias por su compra</div>
            <div className="mt-2">Representación impresa para control interno; no acredita emisión ni validación ante SUNAT.</div>
          </div>

          <div className="cliente-comprobante-actions mt-6 flex flex-wrap justify-end gap-2">
            {errorPdf && <p role="alert" style={{ width: '100%', color: '#b42318', fontSize: 12 }}>{errorPdf}</p>}
            <Link
              to="/cliente/compras"
              className="inline-flex items-center gap-2 rounded border border-gray-400 px-4 py-2 text-sm font-semibold text-gray-700"
            >
              Cerrar
            </Link>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded bg-brown-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brown-700"
            >
              <FileText size={16} /> Imprimir
            </button>
            <button
              type="button"
              onClick={() => void descargarPdf()}
              disabled={descargandoPdf}
              className="inline-flex items-center gap-2 rounded bg-brown-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brown-700 disabled:cursor-wait disabled:opacity-60"
            >
              <Download size={16} /> {descargandoPdf ? 'Generando PDF…' : 'Descargar PDF'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
