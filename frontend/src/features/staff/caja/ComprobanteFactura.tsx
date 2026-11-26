import { useEffect, useState } from 'react';
import { Loading } from '../../../components/ui';
import { fmtPEN } from '../../../lib/format';
import { verComprobante, type ComprobanteData } from '../staff-service';

interface ComprobanteFacturaProps {
  ventaId: number;
  onClose: () => void;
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

export function ComprobanteFactura({ ventaId, onClose }: ComprobanteFacturaProps) {
  const [data, setData] = useState<ComprobanteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    setLoading(true);
    setError(null);
    verComprobante(ventaId)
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
  }, [ventaId]);

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div className="w-full max-w-[80mm] border border-gray-300 bg-white p-5 text-center font-mono text-[11px] text-black shadow-lg" role="status">
          <Loading text="Cargando factura…" compact />
        </div>
      </div>
    );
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
  const fecha = fechaRaw ? new Date(fechaRaw) : null;
  const fechaValida = Boolean(fecha && Number.isFinite(fecha.getTime()));
  const fechaTexto = fechaValida
    ? fecha!.toLocaleDateString('es-PE', { day: '2-digit', month: 'long', year: 'numeric' })
    : '—';
  const horaTexto = fechaValida
    ? fecha!.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })
    : '—';
  const serie = texto(comprobante?.['serie']);
  const numero = texto(comprobante?.['numero']);
  const nombreComercial = texto(emisor?.['nombre_comercial'], 'Chifa Yemheng');
  const razonSocialEmisor = texto(emisor?.['razon_social']);
  const rucEmisor = texto(emisor?.['ruc']);
  const direccionEmisor = texto(emisor?.['direccion_fiscal'], '');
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

  return (
    <div className="factura-print-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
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
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace !important;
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
        className="factura-print-content w-full max-w-[80mm] border border-gray-300 bg-white p-4 font-mono text-[11px] leading-snug text-black shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Factura ${serie}-${numero}`}
      >
        <header className="text-center">
          <div className="mb-1 text-xl font-black uppercase tracking-widest">{nombreComercial}</div>
          {razonSocialEmisor !== '—' && razonSocialEmisor !== nombreComercial && (
            <p className="text-[10px]">{razonSocialEmisor}</p>
          )}
          <p className="text-[10px] font-bold">RUC: {rucEmisor}</p>
          {direccionEmisor && direccionEmisor !== '—' && <p className="mt-1 text-[10px]">{direccionEmisor}</p>}
        </header>

        <section className="my-3 border-2 border-black px-2 py-2 text-center">
          <h1 className="text-sm font-bold uppercase leading-tight">Factura de venta</h1>
          <p className="mt-1 text-sm font-bold">{serie}-{numero}</p>
          <p className="mt-1 text-[9px] uppercase">{anulada ? 'Anulada' : 'Representación impresa'}</p>
        </section>

        <div className="flex justify-between gap-2 text-[10px]">
          <span>FECHA: {fechaTexto}</span>
          <span>HORA: {horaTexto}</span>
        </div>

        <section className="my-2 border-y border-dashed border-black py-2 text-[10px]" aria-label="Datos del cliente y emisión">
          <p>CLIENTE: <strong className="break-words">{nombreCliente}</strong></p>
          <p>RUC: <strong>{rucCliente}</strong></p>
          {direccionCliente && <p className="break-words">DIRECCIÓN: <strong>{direccionCliente}</strong></p>}
          {telefonoCliente && <p>TELÉFONO: <strong>{telefonoCliente}</strong></p>}
          <p>VENTA: <strong>#{ventaId}</strong></p>
          <p>MESA: <strong>{texto(pedido?.['id_mesa'])}</strong></p>
          <p>ATENDIÓ: <strong>{cajero}</strong></p>
        </section>

        <section aria-label="Detalle de productos" className="text-[10px]">
          <div className="grid grid-cols-[1fr_auto] border-b border-black pb-1 font-bold uppercase">
            <span>Producto</span>
            <span>Importe</span>
          </div>
          {data.detalles.length > 0 ? data.detalles.map((detalle, index) => {
            const cantidad = monto(detalle['cantidad']);
            const precio = monto(detalle['precio_unitario'] ?? detalle['precio']);
            const importe = monto(detalle['sub_total']);
            const descuentoLinea = monto(detalle['descuento']);
            const nombre = texto(detalle['producto'], `Producto ${texto(detalle['id_producto'])}`);
            const esCombo = detalle['es_combo_principal'] === 'S';
            return (
              <div key={texto(detalle['id_detalle'], String(index))} className="factura-print-row border-b border-dotted border-gray-400 py-1">
                <div className="break-words font-bold">{esCombo ? `${cantidad} x ${nombre}` : nombre}</div>
                <div className="flex justify-between gap-2">
                  <span>{cantidad} x {fmtPEN(precio)}</span>
                  <span className="whitespace-nowrap">{fmtPEN(importe)}</span>
                </div>
                {descuentoLinea > 0 && (
                  <div className="flex justify-between">
                    <span>Descuento</span>
                    <span>-{fmtPEN(descuentoLinea)}</span>
                  </div>
                )}
              </div>
            );
          }) : (
            <p className="py-2 text-center">No hay detalle de productos disponible.</p>
          )}
        </section>

        <div className="my-2 flex justify-between border-y border-black py-1 font-bold">
          <span>CANTIDAD DE ITEMS</span>
          <span>{cantidadItems}</span>
        </div>

        <section className="space-y-1 border-b border-black pb-2 text-[10px]">
          <div className="flex justify-between"><span>SUBTOTAL</span><span>{fmtPEN(subtotal)}</span></div>
          {descuento > 0 && (
            <div className="flex justify-between"><span>DESCUENTO</span><span>-{fmtPEN(descuento)}</span></div>
          )}
          <div className="flex justify-between"><span>IGV</span><span>{fmtPEN(igv)}</span></div>
          {servicio > 0 && (
            <div className="flex justify-between"><span>SERVICIO</span><span>{fmtPEN(servicio)}</span></div>
          )}
          <div className="flex justify-between pt-1 text-sm font-bold">
            <span>TOTAL</span><span>{fmtPEN(total)}</span>
          </div>
        </section>

        {data.pagos.length > 0 && (
          <section className="py-2 text-[10px]" aria-label="Medios de pago">
            <p className="mb-1 font-bold uppercase">Forma de pago</p>
            {data.pagos.map((pago, index) => {
              const metodo = registro(pago['metodo_pago']);
              return (
                <div key={texto(pago['id_pago'], String(index))} className="flex justify-between gap-2">
                  <span className="break-words">{texto(metodo?.['n_metodopago'], 'Otro medio de pago')}</span>
                  <span className="whitespace-nowrap">{fmtPEN(monto(pago['monto']))}</span>
                </div>
              );
            })}
            <div className="mt-1 flex justify-between border-t border-black pt-1 font-bold">
              <span>PAGADO</span><span>{fmtPEN(totalPagado)}</span>
            </div>
          </section>
        )}

        <footer className="border-t border-dashed border-black pt-2 text-center text-[9px]">
          <p className="font-bold uppercase">Gracias por elegir Chifa Yemheng</p>
          <p className="mt-1">
            Representación impresa para control interno. Este documento no acredita emisión
            ni validación electrónica ante SUNAT.
          </p>
        </footer>

        <div className="factura-print-actions mt-4 flex justify-center gap-2">
          <button type="button" onClick={onClose} className="rounded border border-gray-400 px-3 py-2 text-xs">
            Cerrar
          </button>
          <button type="button" onClick={() => window.print()} className="rounded bg-black px-3 py-2 text-xs font-bold text-white">
            Imprimir
          </button>
        </div>
      </article>
    </div>
  );
}
