import { useEffect, useRef, useState } from 'react';
import { HtmlReportPdfViewer, useHtmlReportPdf } from '../../../components/HtmlReportPdfViewer';
import '../../../components/receipt-80mm.css';
import { Loading } from '../../../components/ui';
import { fmtPEN } from '../../../lib/format';
import type { ComprobanteData } from '../../../shared/types/comprobante';
import { verComprobante, verComprobanteReporte } from '../staff-service';

interface ComprobanteFacturaProps {
  ventaId?: number;
  data?: ComprobanteData;
  onClose: () => void;
  autoDownload?: boolean;
  desdeReportes?: boolean;
}

function registro(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return registro(valor[0]);
  if (!valor || typeof valor !== 'object') return null;
  return valor as Record<string, unknown>;
}

function texto(valor: unknown, alternativo = '—'): string {
  if (typeof valor !== 'string' && typeof valor !== 'number') return alternativo;
  return String(valor).trim() || alternativo;
}

function monto(valor: unknown): number {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

function nombrePersona(persona: Record<string, unknown> | null): string {
  if (!persona) return '';
  return [
    texto(persona['nombre'], ''),
    texto(persona['ap_paterno'], ''),
    texto(persona['ap_materno'], ''),
  ].filter(Boolean).join(' ');
}

export function ComprobanteFactura({
  ventaId,
  data: datosIniciales,
  onClose,
  autoDownload = false,
  desdeReportes = false,
}: ComprobanteFacturaProps) {
  const reportRef = useRef<HTMLElement>(null);
  const [data, setData] = useState<ComprobanteData | null>(datosIniciales ?? null);
  const [loading, setLoading] = useState(!datosIniciales);
  const [error, setError] = useState<string | null>(null);
  const pdf = useHtmlReportPdf(reportRef, Boolean(data), 80);
  const descargaRealizada = useRef(false);
  const descargaDataRef = useRef<ComprobanteData | null>(null);

  useEffect(() => {
    if (datosIniciales) {
      setData(datosIniciales);
      setLoading(false);
      setError(null);
      return;
    }
    if (ventaId === undefined) {
      setError('No se indicó la venta del comprobante.');
      setLoading(false);
      return;
    }

    let vigente = true;
    setLoading(true);
    setError(null);
    (desdeReportes ? verComprobanteReporte(ventaId) : verComprobante(ventaId))
      .then((comprobante) => {
        if (vigente) setData(comprobante);
      })
      .catch((err: unknown) => {
        if (vigente) setError(err instanceof Error ? err.message : 'No se pudo cargar la factura.');
      })
      .finally(() => {
        if (vigente) setLoading(false);
      });

    return () => {
      vigente = false;
    };
  }, [datosIniciales, ventaId, desdeReportes]);

  useEffect(() => {
    if (descargaDataRef.current !== data) {
      descargaDataRef.current = data;
      descargaRealizada.current = false;
    }
    if (!autoDownload || !pdf.url || !data || descargaRealizada.current) return;
    const comprobante = registro(data.comprobante);
    const enlace = document.createElement('a');
    enlace.href = pdf.url;
    enlace.download = `factura-${texto(comprobante?.['serie'], 'comprobante')}-${texto(comprobante?.['numero'])}.pdf`;
    enlace.click();
    descargaRealizada.current = true;
  }, [autoDownload, data, pdf.url]);

  if (loading) {
    return <Loading text="Cargando factura…" />;
  }

  if (error || !data) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div className="w-full max-w-[80mm] border border-gray-300 bg-white p-5 text-center font-mono text-[11px] text-black shadow-lg">
          <p role="alert">{error ?? 'No se pudo cargar la factura.'}</p>
          <button type="button" onClick={onClose} className="mt-3 rounded border border-gray-400 px-3 py-2 text-xs">
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  const venta = registro(data.venta);
  const pedido = registro(data.pedido);
  const cliente = registro(data.cliente);
  const empresa = registro(cliente?.['empresa']);
  const persona = registro(cliente?.['persona']);
  const comprobante = registro(data.comprobante);
  const emisor = registro(data.emisor);
  const fechaRaw = texto(comprobante?.['f_emision'], texto(venta?.['f_venta'], ''));
  const fecha = fechaRaw
    ? new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(fechaRaw) ? fechaRaw : `${fechaRaw}Z`)
    : null;
  const fechaValida = Boolean(fecha && Number.isFinite(fecha.getTime()));
  const fechaTexto = fechaValida
    ? fecha!.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      timeZone: 'America/Lima',
    })
    : '—';
  const horaTexto = fechaValida
    ? fecha!.toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Lima',
    })
    : '—';
  const serie = texto(comprobante?.['serie']);
  const numero = texto(comprobante?.['numero']);
  const nombreComercial = texto(emisor?.['nombre_comercial'], 'Chifa Yemheng');
  const razonSocialEmisor = texto(emisor?.['razon_social']);
  const rucEmisor = texto(emisor?.['ruc']);
  const direccionEmisor = texto(emisor?.['direccion_fiscal'], '');
  const telefonoEmisor = texto(emisor?.['telefono'], '');
  const nombreCliente = texto(empresa?.['razon_social'], nombrePersona(persona) || 'CLIENTE');
  const rucCliente = texto(empresa?.['ruc'], texto(cliente?.['ruc'], texto(persona?.['n_documento'])));
  const direccionCliente = texto(empresa?.['direccion'], texto(persona?.['direccion'], ''));
  const telefonoCliente = texto(empresa?.['telefono'], texto(persona?.['celular'], ''));
  const cajero = texto(venta?.['usuario'], texto(venta?.['cajero']));
  const anulada = venta?.['anulada'] === 'S';
  const subtotal = monto(venta?.['subtotal']);
  const descuento = monto(venta?.['descuento']);
  const servicio = monto(venta?.['servicio']);
  const igv = monto(venta?.['igv']);
  const total = monto(venta?.['total']);
  const cantidadItems = data.detalles.reduce((suma, detalle) => suma + monto(detalle['cantidad']), 0);
  const totalPagado = data.pagos.reduce((suma, pago) => suma + monto(pago['monto']), 0);
  const vuelto = monto(venta?.['vuelto']);
  const hayPagoEfectivo = data.pagos.some((pago) => {
    const metodo = registro(pago['metodo_pago']);
    return texto(metodo?.['n_metodopago'], '').toUpperCase().includes('EFECTIVO');
  });
  const efectivoAplicadoCentimos = data.pagos.reduce((suma, pago) => {
    const metodo = registro(pago['metodo_pago']);
    return texto(metodo?.['n_metodopago'], '').toUpperCase().includes('EFECTIVO')
      ? suma + Math.round(monto(pago['monto']) * 100)
      : suma;
  }, 0);
  const efectivoRecibido = (efectivoAplicadoCentimos + Math.round(vuelto * 100)) / 100;

  return (
    <>
    <div
      className="factura-print-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4"
      style={{ position: 'fixed', top: 0, left: '-10000px' }}
      aria-hidden="true"
    >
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
          .factura-print-overlay,
          .factura-print-content,
          .factura-print-content * {
            visibility: visible !important;
          }
          .factura-print-overlay {
            position: static !important;
            display: block !important;
            overflow: visible !important;
            top: 0 !important;
            left: 0 !important;
            padding: 0 !important;
            background: #fff !important;
          }
          .factura-print-content {
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 74mm !important;
            max-width: 74mm !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            box-shadow: none !important;
            font-size: 10pt !important;
            font-family: Arial, sans-serif !important;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }
          .factura-print-actions {
            display: none !important;
          }
          .factura-print-row {
            break-inside: avoid;
          }
        }
      `}</style>

      <article
        ref={reportRef}
        className="factura-print-content receipt-80mm shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Factura ${serie}-${numero}`}
      >
        <header className="receipt-80mm-center">
          <div className="receipt-80mm-company">{razonSocialEmisor !== '—' ? razonSocialEmisor : nombreComercial}</div>
          {direccionEmisor && direccionEmisor !== '—' && <div>{direccionEmisor}</div>}
          {telefonoEmisor && <div>Teléfono: {telefonoEmisor}</div>}
          {rucEmisor !== '—' && <div className="receipt-80mm-bold">RUC: {rucEmisor}</div>}
          <div className="receipt-80mm-separator" />
          <div className="receipt-80mm-document-title">FACTURA ELECTRÓNICA</div>
          <div className="receipt-80mm-bold">{serie} - {numero}</div>
        </header>

        <div className="receipt-80mm-separator" />
        <div>Fecha: {fechaTexto}</div>
        <div>Hora: {horaTexto}</div>
        <div className="receipt-80mm-separator" />
        <div className="receipt-80mm-bold">DATOS DEL CLIENTE</div>
        <div>RUC: {rucCliente}</div>
        <div>Razón social: {nombreCliente}</div>
        {direccionCliente && direccionCliente !== '—' && <div>Dirección: {direccionCliente}</div>}
        {telefonoCliente && telefonoCliente !== '—' && <div>Teléfono: {telefonoCliente}</div>}
        <div>Venta: #{texto(venta?.['id_venta'], ventaId === undefined ? '—' : String(ventaId))}</div>
        <div>
          Modalidad: {data.modalidad === 'DELIVERY' ? 'Delivery' : data.modalidad === 'RESERVA' ? 'Reserva' : data.modalidad === 'PARA_LLEVAR' ? 'Para llevar' : 'Presencial (Salón)'}
        </div>
        {(data.mesa || texto(pedido?.['id_mesa'])) && (
          <div>Mesa: {data.mesa || texto(pedido?.['id_mesa'])}</div>
        )}
        {data.reserva && (
          <div>Reserva: #{data.reserva.idReserva} ({data.reserva.personas} pers.)</div>
        )}
        {data.delivery && (
          <>
            {data.delivery.direccion && (
              <div>Entrega: {data.delivery.direccion}{data.delivery.distrito ? `, ${data.delivery.distrito}` : ''}</div>
            )}
            {data.delivery.repartidor && <div>Repartidor: {data.delivery.repartidor}</div>}
          </>
        )}
        <div>Atendió: {cajero}</div>
        {anulada && <div className="receipt-80mm-bold">ANULADA</div>}
        <div className="receipt-80mm-separator" />

        <section aria-label="Detalle de productos">
          <table className="receipt-80mm-table">
            <thead>
              <tr>
                <th style={{ width: '15%' }}>CANT.</th>
                <th>DESCRIPCIÓN</th>
                <th className="receipt-80mm-right">IMPORTE</th>
              </tr>
            </thead>
            <tbody>
              {data.detalles.length > 0 ? data.detalles.map((detalle, index) => {
                const cantidad = monto(detalle['cantidad']);
                const precio = monto(detalle['precio_unitario'] ?? detalle['precio']);
                const importe = monto(detalle['sub_total']);
                const descuentoLinea = monto(detalle['descuento']);
                const nombre = texto(detalle['producto'], `Producto ${texto(detalle['id_producto'])}`);
                const esCombo = detalle['es_combo_principal'] === 'S';
                return (
                  <tr key={texto(detalle['id_detalle'], String(index))} className="factura-print-row">
                    <td>{cantidad}</td>
                    <td>
                      {esCombo ? `${cantidad} x ${nombre}` : nombre}
                      <div>{fmtPEN(precio)} c/u</div>
                      {descuentoLinea > 0 && <div>Descuento: -{fmtPEN(descuentoLinea)}</div>}
                    </td>
                    <td className="receipt-80mm-right">{fmtPEN(importe)}</td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={3} className="receipt-80mm-center">No hay detalle de productos disponible.</td></tr>
              )}
            </tbody>
          </table>
        </section>

        <div className="receipt-80mm-separator" />
        <div className="receipt-80mm-row receipt-80mm-bold">
          <span>Cantidad de ítems:</span><span>{cantidadItems}</span>
        </div>
        <div className="receipt-80mm-row"><span>Op. gravadas:</span><span>{fmtPEN(subtotal)}</span></div>
        {monto(data.delivery?.costoEnvio) > 0 && (
          <div className="receipt-80mm-row"><span>Costo de envío:</span><span>{fmtPEN(monto(data.delivery?.costoEnvio))}</span></div>
        )}
        {descuento > 0 && (
          <div className="receipt-80mm-row"><span>Op. descuento:</span><span>-{fmtPEN(descuento)}</span></div>
        )}
        {servicio > 0 && (
          <div className="receipt-80mm-row"><span>Servicio:</span><span>{fmtPEN(servicio)}</span></div>
        )}
        <div className="receipt-80mm-row"><span>IGV:</span><span>{fmtPEN(igv)}</span></div>
        <div className="receipt-80mm-separator" />
        <div className="receipt-80mm-row receipt-80mm-total">
          <span>TOTAL:</span><span>{fmtPEN(total)}</span>
        </div>
        <div className="receipt-80mm-separator" />

        {data.pagos.length > 0 && (
          <section aria-label="Medios de pago">
            <div className="receipt-80mm-bold">Forma de pago:</div>
            {data.pagos.map((pago, index) => {
              const metodo = registro(pago['metodo_pago']);
              const nombreMetodo = texto(metodo?.['n_metodopago'], 'Otro medio de pago');
              const esEfectivo = nombreMetodo.toUpperCase().includes('EFECTIVO');
              return (
                <div key={texto(pago['id_pago'], String(index))} className="receipt-80mm-row">
                  <span>{esEfectivo ? `${nombreMetodo} aplicado` : nombreMetodo}</span>
                  <span>{fmtPEN(monto(pago['monto']))}</span>
                </div>
              );
            })}
            {hayPagoEfectivo && (
              <div className="receipt-80mm-row">
                <span>Efectivo recibido:</span><span>{fmtPEN(efectivoRecibido)}</span>
              </div>
            )}
            <div className="receipt-80mm-row receipt-80mm-bold">
              <span>Pagado:</span><span>{fmtPEN(totalPagado)}</span>
            </div>
            {hayPagoEfectivo && (
              <div className="receipt-80mm-row receipt-80mm-bold">
                <span>Vuelto:</span><span>{fmtPEN(vuelto)}</span>
              </div>
            )}
          </section>
        )}

        <div className="receipt-80mm-separator" />
        <footer className="receipt-80mm-footer">
          <div>Representación impresa del comprobante</div>
          <div className="receipt-80mm-bold">Gracias por su preferencia</div>
          <div>Representación impresa para control interno. Este documento no acredita emisión ni validación electrónica ante SUNAT.</div>
        </footer>

        <div className="factura-print-actions report-pdf-actions mt-4 flex justify-center gap-2">
          <button type="button" onClick={onClose} className="rounded border border-gray-400 px-3 py-2 text-xs">
            Cerrar
          </button>
          <button type="button" onClick={() => window.print()} className="rounded bg-black px-3 py-2 text-xs font-bold text-white">
            Imprimir
          </button>
        </div>
      </article>
    </div>
    <HtmlReportPdfViewer
      title={`Factura ${serie}-${numero}`}
      downloadName={`factura-${serie}-${numero}.pdf`}
      pdfUrl={pdf.url}
      loading={pdf.loading}
      error={pdf.error}
      onClose={onClose}
    />
    </>
  );
}
