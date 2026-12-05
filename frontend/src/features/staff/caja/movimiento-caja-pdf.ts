export interface MovimientoCajaPdfData {
  movimientoId: number;
  cajaNombre: string;
  turno: string;
  concepto: string;
  tipoMovimiento: string;
  metodo: string;
  monto: number;
  descripcion: string;
  referencia: string;
  banco: string;
  operador: string;
  fecha: Date;
}

export async function generarPdfMovimientoCaja(movimiento: MovimientoCajaPdfData): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a5' });
  const width = pdf.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = width - margin * 2;
  let y = 16;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('YEMHENG', width / 2, y, { align: 'center' });
  y += 8;
  pdf.setFontSize(12);
  pdf.text('COMPROBANTE DE MOVIMIENTO DE CAJA', width / 2, y, { align: 'center' });
  y += 6;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`Movimiento interno N.° ${movimiento.movimientoId}`, width / 2, y, { align: 'center' });
  y += 4;
  pdf.setDrawColor(166, 30, 34);
  pdf.line(margin, y, width - margin, y);
  y += 8;

  const agregarDato = (etiqueta: string, valor: string) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(etiqueta, margin, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    const lineas = pdf.splitTextToSize(valor || '—', contentWidth);
    pdf.text(lineas, margin, y);
    y += lineas.length * 4.5 + 3;
  };

  agregarDato('Fecha y hora', movimiento.fecha.toLocaleString('es-PE'));
  agregarDato('Caja', movimiento.cajaNombre);
  agregarDato('Turno', movimiento.turno || '—');
  agregarDato('Tipo de movimiento', movimiento.tipoMovimiento);
  agregarDato('Motivo', movimiento.concepto);
  agregarDato('Medio de pago', movimiento.metodo);
  agregarDato('Monto', `S/ ${movimiento.monto.toFixed(2)}`);
  agregarDato('Descripción', movimiento.descripcion);
  if (movimiento.banco) agregarDato('Banco', movimiento.banco);
  if (movimiento.referencia) agregarDato('Operación / referencia', movimiento.referencia);
  agregarDato('Registrado por', movimiento.operador);

  y += 2;
  pdf.setDrawColor(190, 190, 190);
  pdf.line(margin, y, width - margin, y);
  y += 6;
  pdf.setFontSize(8);
  pdf.setTextColor(95, 95, 95);
  pdf.text('Documento de control interno. No es un comprobante tributario.', width / 2, y, { align: 'center' });
  return pdf.output('blob');
}
