import { useEffect, useState, type CSSProperties } from 'react';
import { NumericInput } from '../../../components/numeric-input';
import { Loading } from '../../../components/ui';
import { leerPermisos, leerToken } from '../../auth/login/auth-service';
import { exportarReportesExcel, exportarReportesPdf, type ReporteExportable } from './reportes-export';
import { TablaReporte } from '@/shared/ui/TablaReporte';
import { CajaActa } from '../../staff/caja/CajaActa';
import { ComprobanteFactura } from '../../staff/caja/ComprobanteFactura';
import { ComprobanteTicket } from '../../staff/caja/ComprobanteTicket';
import { generarPdfMovimientoCaja } from '../../staff/caja/movimiento-caja-pdf';
import { RendicionHistorial } from '../../caja/rendicion/RendicionHistorial';
import { LogoMark } from '../../../components/Logo';
import { Activity, BarChart3, Bike, CalendarDays, ReceiptText, Wallet, type LucideIcon } from 'lucide-react';

import { API_URL } from '../../../lib/api-url';

const BASE = `${API_URL}/reportes`;

type ReportTab =
  | 'ventas'
  | 'arqueo'
  | 'pagos'
  | 'comprobantes'
  | 'movimientos'
  | 'reservas'
  | 'delivery'
  | 'pagos-operacion'
  | 'reservas-estado'
  | 'caja-resumen'
  | 'rendiciones';

const CATEGORIAS: Record<
  string,
  { label: string; tabs: ReportTab[]; icon: LucideIcon }
> = {
  ventas: {
    label: 'Ventas y facturación',
    tabs: ['ventas', 'comprobantes'],
    icon: ReceiptText,
  },
  caja: {
    label: 'Caja y pagos',
    tabs: ['arqueo', 'pagos', 'pagos-operacion', 'movimientos', 'caja-resumen', 'rendiciones'],
    icon: Wallet,
  },
  delivery: {
    label: 'Clientes y delivery',
    tabs: ['reservas', 'reservas-estado', 'delivery'],
    icon: Bike,
  },
};

const TAB_LABEL: Record<ReportTab, string> = {
  ventas: 'Ventas',
  arqueo: 'Arqueos de caja',
  pagos: 'Pagos por medio',
  comprobantes: 'Comprobantes',
  movimientos: 'Movimientos',
  reservas: 'Reservas',
  delivery: 'Delivery',
  'pagos-operacion': 'Pagos por operación',
  'reservas-estado': 'Reservas por estado',
  'caja-resumen': 'Resumen de caja',
  rendiciones: 'Rendiciones de delivery',
};

const CLASES_CATEGORIA: Record<string, { bg: string; text: string; border: string }> = {
  ventas: { bg: 'bg-[#A61E22]', text: 'text-[#A61E22]', border: 'border-[#A61E22]' },
  caja: { bg: 'bg-[#1D4ED8]', text: 'text-[#1D4ED8]', border: 'border-[#1D4ED8]' },
  delivery: { bg: 'bg-[#B45309]', text: 'text-[#B45309]', border: 'border-[#B45309]' },
};

const filterLabel: CSSProperties = {
  display: 'grid',
  gap: 5,
  color: 'var(--text-muted)',
  fontSize: 12,
};

interface VentaDiaria { fecha: string; tipodocumento: string; comprobantes: number; subtotal: number; igv: number; total: number; }
interface ArqueoCaja { turnoId: number; caja: string; numeroTurno: number; fechaApertura: string; fechaCierre: string | null; usuarioApertura: string; usuarioCierre: string | null; montoInicial: number; totalIngresos: number; totalEgresos: number; montoSistema: number; montoDeclarado: number; diferencia: number; situacion: string; }
interface PagoMedio { fecha: string; metodoPagoId: number; metodoPago: string; usuarioId: number; usuario: string; comprobantes: number; operaciones: number; total: number; efectivoFisico: boolean; }
interface Comprobante { ventaId: number; fecha: string; tipoDocumento: string; serie: string; numero: string; clienteNombre: string; caja: string; turno: string; usuario: string; usuarioId: number; total: number; }
interface MovimientoCaja { id: number; fecha: string; caja: string; turno: string; tipoMovimiento: string; concepto: string; metodoPago: string; monto: number; afectaEfectivo: boolean; descripcion: string | null; referencia: string | null; banco: string | null; tieneComprobante: boolean; usuario: string; usuarioId: number; }
interface ReservaReporte { id: number; cliente: string; mesa: string; responsable: string; fecha: string; personas: number; adelanto: number; estado: string; observacion: string | null; }
interface DeliveryReporte { id: number; pedido: string; distritoId: number | null; distrito: string; repartidorId: number | null; repartidor: string; estado: string; costoEnvio: number; fechaCreacion: string; fechaSalida: string | null; fechaEntrega: string | null; }
interface ReportesComplementarios {
  pagosPorOperacion: { id: number; ventaId: number; fechaPago: string; fechaVenta: string; tipoDocumento: string; aperturaId: number | null; metodoPago: string; monto: number; referencia: string | null }[];
  reservasPorEstado: { estado: string; cantidad: number }[];
  resumenCaja: { aperturaId: number; caja: string; turno: string; fechaApertura: string; fechaCierre: string | null; situacion: string; ventasRegistradas: number; ingresosTurno: number; egresosTurno: number; montoSistema: number; montoDeclarado: number; diferencia: number }[];
}

function opcionesUnicas(valores: string[]): string[] {
  return Array.from(new Set(valores.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es'));
}

function cumpleRango(valor: number, minimo: string, maximo: string): boolean {
  const desde = minimo === '' ? null : Number(minimo);
  const hasta = maximo === '' ? null : Number(maximo);
  return (desde === null || valor >= desde) && (hasta === null || valor <= hasta);
}

function etiquetaEstadoReserva(estado: string): string {
  return estado === 'P' ? 'Pendiente'
    : estado === 'C' ? 'Confirmada'
      : estado === 'A' ? 'Atendida'
        : estado === 'X' ? 'Anulada'
          : estado === 'N' ? 'Ausente'
          : estado;
}

function tipoDocumento(tipo: string) { return tipo === '03' ? 'Boleta' : tipo === '01' ? 'Factura' : tipo; }
function formatoFecha(fecha: string | null) { return fecha ? new Date(fecha).toLocaleString('es-PE') : '—'; }
const fmt = (n: number) => `S/. ${n.toFixed(2)}`;

async function fetchReporte<T>(path: string, params: Record<string, string>): Promise<T> {
  const q = new URLSearchParams(params);
  const res = await fetch(`${BASE}/${path}?${q.toString()}`, {
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${leerToken() ?? ''}` },
  });
  if (!res.ok) throw new Error('NETWORK_ERROR');
  return res.json();
}

function MovimientoComprobanteLink({ movimientoId }: { movimientoId: number }) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);

  const abrir = async () => {
    const ventana = window.open('about:blank', '_blank');
    if (!ventana) {
      setError(true);
      return;
    }
    ventana.opener = null;
    setCargando(true);
    setError(false);
    try {
      const response = await fetch(`${BASE}/movimientos-caja/${movimientoId}/comprobante`, {
        headers: { Authorization: `Bearer ${leerToken() ?? ''}` },
      });
      if (!response.ok) throw new Error('COMPROBANTE_NO_DISPONIBLE');
      const result = await response.json() as { url?: string };
      if (!result.url) throw new Error('COMPROBANTE_NO_DISPONIBLE');
      ventana.location.replace(result.url);
    } catch {
      ventana.close();
      setError(true);
    } finally {
      setCargando(false);
    }
  };

  return (
    <span>
      <button type="button" className="text-[#7F1518] hover:underline" disabled={cargando} onClick={() => void abrir()}>
        {cargando ? 'Abriendo…' : 'Ver adjunto'}
      </button>
      {error && <span className="ml-2 text-xs text-red-700" role="alert">No se pudo abrir.</span>}
    </span>
  );
}

function MovimientoRegistroLink({ movimiento }: { movimiento: MovimientoCaja }) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);

  const descargar = async () => {
    setCargando(true);
    setError(false);
    try {
      const pdf = await generarPdfMovimientoCaja({
        movimientoId: movimiento.id,
        cajaNombre: movimiento.caja,
        turno: movimiento.turno,
        concepto: movimiento.concepto,
        tipoMovimiento: movimiento.tipoMovimiento,
        metodo: movimiento.metodoPago,
        monto: movimiento.monto,
        descripcion: movimiento.descripcion ?? '',
        referencia: movimiento.referencia ?? '',
        banco: movimiento.banco ?? '',
        operador: movimiento.usuario,
        fecha: new Date(movimiento.fecha),
      });
      const url = URL.createObjectURL(pdf);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `movimiento-caja-${movimiento.id}.pdf`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(true);
    } finally {
      setCargando(false);
    }
  };

  return (
    <span>
      <button type="button" className="text-[#7F1518] hover:underline" disabled={cargando} onClick={() => void descargar()}>
        {cargando ? 'Preparando…' : 'Descargar registro'}
      </button>
      {error && <span className="ml-2 text-xs text-red-700" role="alert">No se pudo generar el PDF.</span>}
    </span>
  );
}

export function AdminReportesPage() {
  const puedeVerActa = leerPermisos().some((permiso) =>
    ['CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA', 'CAJ_CERRAR'].includes(permiso),
  );
  const puedeVerComprobante = leerPermisos().some((permiso) =>
    ['REP_VER', 'CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'].includes(permiso),
  );
  const [actaAbierta, setActaAbierta] = useState<number | null>(null);
  const [comprobanteAbierto, setComprobanteAbierto] = useState<{
    idVenta: number;
    tipoDocumento: string;
  } | null>(null);
  const [categoria, setCategoria] = useState<string>('ventas');
  const [tab, setTab] = useState<ReportTab>('ventas');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [tipoDocumentoFiltro, setTipoDocumentoFiltro] = useState('');
  const [cajaFiltro, setCajaFiltro] = useState('');
  const [estadoTurnoFiltro, setEstadoTurnoFiltro] = useState('');
  const [cajeroAperturaFiltro, setCajeroAperturaFiltro] = useState('');
  const [responsablePagoFiltro, setResponsablePagoFiltro] = useState('');
  const [responsableComprobanteFiltro, setResponsableComprobanteFiltro] = useState('');
  const [responsableMovimientoFiltro, setResponsableMovimientoFiltro] = useState('');
  const [medioPagoFiltro, setMedioPagoFiltro] = useState('');
  const [tipoMovimientoFiltro, setTipoMovimientoFiltro] = useState('');
  const [afectaEfectivoFiltro, setAfectaEfectivoFiltro] = useState('');
  const [estadoReservaFiltro, setEstadoReservaFiltro] = useState('');
  const [personasDesde, setPersonasDesde] = useState('');
  const [personasHasta, setPersonasHasta] = useState('');
  const [estadoDeliveryFiltro, setEstadoDeliveryFiltro] = useState('');
  const [distritoDeliveryFiltro, setDistritoDeliveryFiltro] = useState('');
  const [repartidorDeliveryFiltro, setRepartidorDeliveryFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [montoDesde, setMontoDesde] = useState('');
  const [montoHasta, setMontoHasta] = useState('');

  const [ventas, setVentas] = useState<VentaDiaria[]>([]);
  const [arqueo, setArqueo] = useState<ArqueoCaja[]>([]);
  const [pagos, setPagos] = useState<PagoMedio[]>([]);
  const [comprobantes, setComprobantes] = useState<Comprobante[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>([]);
  const [reservas, setReservas] = useState<ReservaReporte[]>([]);
  const [delivery, setDelivery] = useState<DeliveryReporte[]>([]);
  const [reportesComplementarios, setReportesComplementarios] = useState<ReportesComplementarios>({
    pagosPorOperacion: [],
    reservasPorEstado: [],
    resumenCaja: [],
  });
  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (desde) params.desde = desde;
      if (hasta) params.hasta = hasta;
      const [v, a, pay, comp, mov, res, del, complementarios] = await Promise.all([
        fetchReporte<VentaDiaria[]>('ventas-diarias', params),
        fetchReporte<ArqueoCaja[]>('arqueo-caja', params),
        fetchReporte<PagoMedio[]>('pagos-por-medio', params),
        fetchReporte<Comprobante[]>('comprobantes', params),
        fetchReporte<MovimientoCaja[]>('movimientos-caja', params),
        fetchReporte<ReservaReporte[]>('reservas', params),
        fetchReporte<DeliveryReporte[]>('delivery', params),
        fetchReporte<ReportesComplementarios>('analisis-comercial', params),
      ]);
      setVentas(v);
      setArqueo(a);
      setPagos(pay);
      setComprobantes(comp);
      setMovimientos(mov);
      setReservas(res);
      setDelivery(del);
      setReportesComplementarios(complementarios);
    } catch {
      setError('No fue posible cargar los reportes.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { void cargar(); }, [desde, hasta]);

  const periodo = desde || hasta
    ? `${desde || 'inicio'} / ${hasta || 'hoy'}`
    : 'Histórico completo';
  const termino = busqueda.trim().toLocaleLowerCase('es');

  const ventasFiltradas = ventas.filter((row) =>
    (!tipoDocumentoFiltro || row.tipodocumento === tipoDocumentoFiltro)
    && cumpleRango(row.total, montoDesde, montoHasta));
  const arqueoFiltrado = arqueo.filter((row) =>
    (!cajaFiltro || row.caja === cajaFiltro)
    && (!estadoTurnoFiltro || row.situacion === estadoTurnoFiltro)
    && (!cajeroAperturaFiltro || row.usuarioApertura === cajeroAperturaFiltro)
    && cumpleRango(row.montoSistema, montoDesde, montoHasta));
  const pagosFiltrados = pagos.filter((row) =>
    (!medioPagoFiltro || row.metodoPago === medioPagoFiltro)
    && (!responsablePagoFiltro || row.usuario === responsablePagoFiltro)
    && (!afectaEfectivoFiltro || String(row.efectivoFisico) === afectaEfectivoFiltro)
    && cumpleRango(row.total, montoDesde, montoHasta));
  const comprobantesFiltrados = comprobantes.filter((row) =>
    (!cajaFiltro || row.caja === cajaFiltro)
    && (!responsableComprobanteFiltro || row.usuario === responsableComprobanteFiltro)
    && (!tipoDocumentoFiltro || row.tipoDocumento === tipoDocumentoFiltro)
    && (!termino || `${row.serie} ${row.numero} ${row.clienteNombre} ${row.usuario} ${row.caja}`.toLocaleLowerCase('es').includes(termino))
    && cumpleRango(row.total, montoDesde, montoHasta));
  const movimientosFiltrados = movimientos.filter((row) =>
    (!cajaFiltro || row.caja === cajaFiltro)
    && (!responsableMovimientoFiltro || row.usuario === responsableMovimientoFiltro)
    && (!medioPagoFiltro || row.metodoPago === medioPagoFiltro)
    && (!tipoMovimientoFiltro || row.tipoMovimiento === tipoMovimientoFiltro)
    && (!afectaEfectivoFiltro || String(row.afectaEfectivo) === afectaEfectivoFiltro)
    && (!termino || `${row.concepto} ${row.descripcion ?? ''} ${row.referencia ?? ''} ${row.banco ?? ''}`.toLocaleLowerCase('es').includes(termino))
    && cumpleRango(row.monto, montoDesde, montoHasta));
  const reservasFiltradas = reservas.filter((row) =>
    (!estadoReservaFiltro || row.estado === estadoReservaFiltro)
    && cumpleRango(row.personas, personasDesde, personasHasta)
    && cumpleRango(row.adelanto, montoDesde, montoHasta)
    && (!termino || `${row.cliente} ${row.mesa} ${row.responsable} ${row.observacion ?? ''}`.toLocaleLowerCase('es').includes(termino)));
  const deliveryFiltrado = delivery.filter((row) =>
    (!estadoDeliveryFiltro || row.estado === estadoDeliveryFiltro)
    && (!distritoDeliveryFiltro || String(row.distritoId ?? '') === distritoDeliveryFiltro)
    && (!repartidorDeliveryFiltro || String(row.repartidorId ?? '') === repartidorDeliveryFiltro)
    && cumpleRango(row.costoEnvio, montoDesde, montoHasta)
    && (!termino || `${row.pedido} ${row.distrito} ${row.repartidor}`.toLocaleLowerCase('es').includes(termino)));
  const pagosPorOperacionFiltrados = reportesComplementarios.pagosPorOperacion.filter((row) =>
    (!medioPagoFiltro || row.metodoPago === medioPagoFiltro)
    && (!termino || `${row.tipoDocumento} ${row.referencia ?? ''} ${row.ventaId}`.toLocaleLowerCase('es').includes(termino))
    && cumpleRango(row.monto, montoDesde, montoHasta));
  const resumenCajaFiltrado = reportesComplementarios.resumenCaja.filter((row) =>
    (!cajaFiltro || row.caja === cajaFiltro)
    && (!estadoTurnoFiltro || row.situacion === estadoTurnoFiltro)
    && (!termino || `${row.caja} ${row.turno}`.toLocaleLowerCase('es').includes(termino))
    && cumpleRango(row.montoSistema, montoDesde, montoHasta));

  const cajas = opcionesUnicas([...arqueo.map((row) => row.caja), ...comprobantes.map((row) => row.caja), ...movimientos.map((row) => row.caja)]);
  const responsablesArqueo = opcionesUnicas(arqueo.map((row) => row.usuarioApertura));
  const responsablesPagos = opcionesUnicas(pagos.map((row) => row.usuario));
  const responsablesComprobantes = opcionesUnicas(comprobantes.map((row) => row.usuario));
  const responsablesMovimientos = opcionesUnicas(movimientos.map((row) => row.usuario));
  const mediosPago = opcionesUnicas([...pagos.map((row) => row.metodoPago), ...movimientos.map((row) => row.metodoPago)]);
  const distritosDelivery = Array.from(new Map(delivery
    .filter((row) => row.distritoId !== null)
    .map((row) => [row.distritoId as number, row.distrito])).entries());
  const repartidoresDelivery = Array.from(new Map(delivery
    .filter((row) => row.repartidorId !== null)
    .map((row) => [row.repartidorId as number, row.repartidor])).entries());

  const reportesExportables: ReporteExportable[] = [
    {
      id: 'ventas',
      title: 'Ventas por día',
      sheetName: 'Ventas',
      columns: ['Fecha', 'Comprobante', 'Cantidad', 'Subtotal', 'IGV', 'Total vendido'],
      rows: ventasFiltradas.map((row) => [
        row.fecha, tipoDocumento(row.tipodocumento), row.comprobantes, row.subtotal, row.igv, row.total,
      ]),
    },
    {
      id: 'arqueo',
      title: 'Arqueos de caja',
      sheetName: 'Arqueos',
      columns: [
        'Caja', 'Turno', 'Apertura', 'Cierre', 'Responsable apertura', 'Responsable cierre',
        'Monto inicial', 'Ingresos', 'Egresos', 'Saldo sistema', 'Efectivo declarado', 'Diferencia', 'Estado',
      ],
      rows: arqueoFiltrado.map((row) => [
        row.caja, row.numeroTurno, formatoFecha(row.fechaApertura), formatoFecha(row.fechaCierre),
        row.usuarioApertura, row.usuarioCierre ?? '—', row.montoInicial, row.totalIngresos,
        row.totalEgresos, row.montoSistema, row.montoDeclarado, row.diferencia,
        row.situacion === 'C' ? 'Cerrado' : 'Abierto',
      ]),
    },
    {
      id: 'pagos',
      title: 'Pagos por medio',
      sheetName: 'Pagos por medio',
      columns: ['Fecha', 'Medio de pago', 'Responsable', 'Comprobantes', 'Operaciones', 'Total cobrado', 'Afecta efectivo'],
      rows: pagosFiltrados.map((row) => [
        row.fecha, row.metodoPago, row.usuario, row.comprobantes, row.operaciones, row.total,
        row.efectivoFisico ? 'Sí' : 'No',
      ]),
    },
    {
      id: 'comprobantes',
      title: 'Comprobantes emitidos',
      sheetName: 'Comprobantes',
      columns: ['Fecha', 'Tipo', 'Serie', 'Número', 'A nombre de', 'Caja', 'Turno', 'Responsable', 'Total'],
      rows: comprobantesFiltrados.map((row) => [
        formatoFecha(row.fecha), tipoDocumento(row.tipoDocumento), row.serie, row.numero,
        row.clienteNombre, row.caja, row.turno, row.usuario, row.total,
      ]),
    },
    {
      id: 'movimientos',
      title: 'Movimientos de caja',
      sheetName: 'Movimientos',
      columns: ['Fecha', 'Caja', 'Turno', 'Tipo', 'Concepto', 'Medio', 'Detalle', 'Responsable', 'Monto'],
      rows: movimientosFiltrados.map((row) => [
        formatoFecha(row.fecha), row.caja, row.turno, row.tipoMovimiento, row.concepto,
        row.metodoPago,
        [row.descripcion, row.banco, row.referencia].filter(Boolean).join(' · ') || '—',
        row.usuario,
        row.monto,
      ]),
    },
    {
      id: 'reservas',
      title: 'Reservas',
      sheetName: 'Reservas',
      columns: ['Fecha y hora', 'Cliente', 'Mesa', 'Personas', 'Adelanto', 'Estado', 'Responsable', 'Observación'],
      rows: reservasFiltradas.map((row) => [
        formatoFecha(row.fecha), row.cliente, row.mesa, row.personas, row.adelanto,
        row.estado, row.responsable, row.observacion ?? '',
      ]),
    },
    {
      id: 'delivery',
      title: 'Delivery por distrito y repartidor',
      sheetName: 'Delivery',
      columns: ['Pedido', 'Distrito', 'Repartidor', 'Estado registrado', 'Costo de envío', 'Creado', 'Salida registrada', 'Entrega registrada'],
      rows: deliveryFiltrado.map((row) => [
        row.pedido, row.distrito, row.repartidor, row.estado, row.costoEnvio,
        formatoFecha(row.fechaCreacion), formatoFecha(row.fechaSalida), formatoFecha(row.fechaEntrega),
      ]),
    },
    {
      id: 'pagos-operacion',
      title: 'Detalle de pagos por operación',
      sheetName: 'Detalle de pagos',
      columns: ['Pago', 'Venta', 'Fecha de pago', 'Documento', 'Medio', 'Monto', 'Referencia'],
      rows: pagosPorOperacionFiltrados.map((row) => [row.id, row.ventaId, formatoFecha(row.fechaPago), tipoDocumento(row.tipoDocumento), row.metodoPago, row.monto, row.referencia ?? '—']),
    },
    {
      id: 'reservas-estado',
      title: 'Reservas por estado',
      sheetName: 'Reservas por estado',
      columns: ['Estado registrado', 'Cantidad'],
      rows: reportesComplementarios.reservasPorEstado.map((row) => [etiquetaEstadoReserva(row.estado), row.cantidad]),
    },
    {
      id: 'caja-resumen',
      title: 'Resumen diario por apertura de caja',
      sheetName: 'Resumen de caja',
      columns: ['Caja', 'Turno', 'Apertura', 'Cierre', 'Ventas registradas', 'Ingresos turno', 'Egresos turno', 'Sistema', 'Declarado', 'Diferencia'],
      rows: resumenCajaFiltrado.map((row) => [
        row.caja, row.turno, formatoFecha(row.fechaApertura), formatoFecha(row.fechaCierre),
        row.ventasRegistradas, row.ingresosTurno, row.egresosTurno, row.montoSistema, row.montoDeclarado, row.diferencia,
      ]),
    },
  ];

  const reporteActivo = reportesExportables.find((reporte) => reporte.id === tab);

  const filtrosAplicados = [
    (tab === 'ventas' || tab === 'comprobantes') && tipoDocumentoFiltro
      ? `documento: ${tipoDocumento(tipoDocumentoFiltro)}` : '',
    tab === 'reservas' && estadoReservaFiltro ? `estado: ${estadoReservaFiltro}` : '',
    tab === 'reservas' && personasDesde ? `personas desde: ${personasDesde}` : '',
    tab === 'reservas' && personasHasta ? `personas hasta: ${personasHasta}` : '',
    tab === 'delivery' && estadoDeliveryFiltro ? `estado delivery: ${estadoDeliveryFiltro}` : '',
    tab === 'delivery' && distritoDeliveryFiltro
      ? `distrito: ${distritosDelivery.find(([id]) => String(id) === distritoDeliveryFiltro)?.[1] ?? distritoDeliveryFiltro}` : '',
    tab === 'delivery' && repartidorDeliveryFiltro
      ? `repartidor: ${repartidoresDelivery.find(([id]) => String(id) === repartidorDeliveryFiltro)?.[1] ?? repartidorDeliveryFiltro}` : '',
    (tab === 'pagos-operacion' || tab === 'caja-resumen') && busqueda.trim()
      ? `búsqueda: ${busqueda.trim()}` : '',
    (tab === 'arqueo' || tab === 'comprobantes' || tab === 'movimientos' || tab === 'caja-resumen') && cajaFiltro
      ? `caja: ${cajaFiltro}` : '',
    (tab === 'arqueo' || tab === 'caja-resumen') && estadoTurnoFiltro
      ? `estado: ${estadoTurnoFiltro === 'C' ? 'cerrado' : estadoTurnoFiltro === 'P' ? 'pendiente' : 'abierto'}` : '',
    tab === 'arqueo' && cajeroAperturaFiltro ? `cajero que abrió el turno: ${cajeroAperturaFiltro}` : '',
    tab === 'pagos' && responsablePagoFiltro ? `responsable: ${responsablePagoFiltro}` : '',
    tab === 'comprobantes' && responsableComprobanteFiltro ? `responsable: ${responsableComprobanteFiltro}` : '',
    tab === 'movimientos' && responsableMovimientoFiltro ? `responsable: ${responsableMovimientoFiltro}` : '',
    (tab === 'pagos' || tab === 'movimientos' || tab === 'pagos-operacion') && medioPagoFiltro ? `medio: ${medioPagoFiltro}` : '',
    tab === 'movimientos' && tipoMovimientoFiltro ? `movimiento: ${tipoMovimientoFiltro}` : '',
    (tab === 'pagos' || tab === 'movimientos') && afectaEfectivoFiltro
      ? `afecta efectivo: ${afectaEfectivoFiltro === 'true' ? 'sí' : 'no'}` : '',
    (tab === 'comprobantes' || tab === 'movimientos' || tab === 'reservas' || tab === 'delivery') && busqueda.trim()
      ? `búsqueda: ${busqueda.trim()}` : '',
    (tab === 'ventas' || tab === 'arqueo' || tab === 'pagos' || tab === 'comprobantes' || tab === 'movimientos' || tab === 'reservas' || tab === 'delivery' || tab === 'pagos-operacion' || tab === 'caja-resumen') && montoDesde
      ? `monto desde: S/ ${montoDesde}` : '',
    (tab === 'ventas' || tab === 'arqueo' || tab === 'pagos' || tab === 'comprobantes' || tab === 'movimientos' || tab === 'reservas' || tab === 'delivery' || tab === 'pagos-operacion' || tab === 'caja-resumen') && montoHasta
      ? `monto hasta: S/ ${montoHasta}` : '',
  ].filter(Boolean).join(' · ');

  const exportar = async (formato: 'pdf' | 'excel') => {
    if (!reporteActivo) return;
    setExportando(true);
    setError(null);
    try {
      if (formato === 'pdf') await exportarReportesPdf([reporteActivo], periodo, filtrosAplicados);
      else await exportarReportesExcel([reporteActivo], periodo, filtrosAplicados);
    } catch (cause) {
      console.error('No se pudo exportar el informe', cause);
      setError('No se pudo crear el archivo. Intenta nuevamente.');
    } finally {
      setExportando(false);
    }
  };

  const tablasAdicionales: Partial<Record<ReportTab, {
    columnas: string[];
    filas: React.ReactNode[][];
    mensajeVacio: string;
    nota?: string;
    alinearDerecha?: number[];
  }>> = {
    'pagos-operacion': {
      columnas: ['Pago', 'Venta', 'Fecha de pago', 'Documento', 'Medio', 'Monto', 'Referencia'],
      filas: pagosPorOperacionFiltrados.map((row) => [row.id, row.ventaId, formatoFecha(row.fechaPago), tipoDocumento(row.tipoDocumento), row.metodoPago, fmt(row.monto), row.referencia ?? '—']),
      mensajeVacio: 'No hay operaciones de pago en el periodo.',
      nota: 'Cada fila es una operación individual; en pagos mixtos una venta puede aparecer en varias filas.',
      alinearDerecha: [1, 5],
    },
    'reservas-estado': {
      columnas: ['Estado registrado', 'Cantidad'],
      filas: reportesComplementarios.reservasPorEstado.map((row) => [etiquetaEstadoReserva(row.estado), row.cantidad]),
      mensajeVacio: 'No hay reservas en el periodo.',
      alinearDerecha: [1],
    },
    'caja-resumen': {
      columnas: ['Caja', 'Turno', 'Apertura', 'Cierre', 'Ventas registradas', 'Ingresos turno', 'Egresos turno', 'Sistema', 'Declarado', 'Diferencia'],
      filas: resumenCajaFiltrado.map((row) => [
        row.caja, row.turno, formatoFecha(row.fechaApertura), formatoFecha(row.fechaCierre),
        fmt(row.ventasRegistradas), fmt(row.ingresosTurno), fmt(row.egresosTurno), fmt(row.montoSistema),
        fmt(row.montoDeclarado), fmt(row.diferencia),
      ]),
      mensajeVacio: 'No hay aperturas de caja para el periodo.',
      nota: 'Ventas registradas e ingresos del turno se muestran por separado. No sumar ambos: pueden representar los mismos cobros.',
      alinearDerecha: [4, 5, 6, 7, 8, 9],
    },
  };

  const tablaConfig = tablasAdicionales[tab as keyof typeof tablasAdicionales] ?? undefined;

  const tabsCategoria = CATEGORIAS[categoria]?.tabs ?? CATEGORIAS.ventas.tabs;
  const tabValido = tabsCategoria.includes(tab) ? tab : tabsCategoria[0];
  const colorCat = CLASES_CATEGORIA[categoria] ?? CLASES_CATEGORIA.ventas;

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <header className="relative mb-5 overflow-hidden rounded-3xl bg-gradient-to-br from-[#641014] via-[#8f181d] to-[#ad2529] px-5 py-6 text-white shadow-[0_16px_38px_rgba(74,12,15,0.22)] sm:px-8 sm:py-8">
        <div className="pointer-events-none absolute -top-24 right-10 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -top-12 right-24 h-48 w-48 rounded-full border border-[#F2C94C]/15" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#F2C94C]/40 bg-white p-1 shadow-lg">
                <LogoMark size={46} />
              </span>
              <div className="border-l border-white/25 pl-3">
                <span className="block text-sm font-extrabold tracking-[0.18em] text-white sm:text-base">CHIFA YEMHENG</span>
                <span className="mt-1 block text-[10px] font-semibold tracking-[0.22em] text-[#F2C94C] uppercase">Chifa tradicional</span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-[#FFE7A3] uppercase">
              <BarChart3 size={13} aria-hidden="true" />
              Centro de reportes
            </span>
            <h1 className="mt-3 font-[Newsreader] text-3xl font-semibold leading-tight sm:text-4xl">
              Información clara para decidir mejor
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/80 sm:text-base">
              Consulta la actividad de Chifa Yemheng, aplica filtros y descarga cada informe en PDF o Excel.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 self-start rounded-2xl border border-white/15 bg-black/10 px-4 py-3 lg:self-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F2C94C] text-[#4c1814]">
              <CalendarDays size={20} aria-hidden="true" />
            </span>
            <span>
              <span className="block text-[10px] font-bold tracking-[0.14em] text-white/65 uppercase">Periodo consultado</span>
              <span className="mt-0.5 block text-sm font-semibold text-white">{periodo}</span>
            </span>
          </div>
        </div>
      </header>

      {tabValido !== 'rendiciones' && (
      <section className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: 'Ventas del periodo',
            value: fmt(ventasFiltradas.reduce((total, row) => total + row.total, 0)),
            icon: Wallet,
            detail: 'Total según los filtros actuales',
          },
          {
            label: 'Comprobantes coincidentes',
            value: comprobantesFiltrados.length.toLocaleString('es-PE'),
            icon: ReceiptText,
            detail: 'Documentos dentro del periodo',
          },
          {
            label: 'Movimientos coincidentes',
            value: movimientosFiltrados.length.toLocaleString('es-PE'),
            icon: Activity,
            detail: 'Operaciones de caja encontradas',
          },
        ].map((item) => (
          <article key={item.label} className="y-panel flex items-center gap-4 rounded-2xl p-4 shadow-sm sm:p-5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#A61E22]/10 text-[#A61E22]">
              <item.icon size={22} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-[var(--text-muted)]">{item.label}</span>
              <strong className="mt-1 block truncate text-xl font-bold text-[var(--fg)] sm:text-2xl">{item.value}</strong>
              <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">{item.detail}</span>
            </span>
          </article>
        ))}
      </section>
      )}

      <div className="mb-3">
        <p style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 6 }}>Categoría</p>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categorías de reportes">
          {Object.entries(CATEGORIAS).map(([key, cat]) => {
            const IconoCategoria = cat.icon;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={categoria === key}
                onClick={() => { setCategoria(key); setTab(cat.tabs[0]); }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors border ${categoria === key ? `${colorCat.bg} text-white ring-2 shadow-sm` : 'bg-[#F5F5F5] text-[#333] hover:bg-[#D9D9D9] border-transparent'}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <IconoCategoria size={16} aria-hidden="true" />
                  {cat.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-6 border-t border-[#E5E5E5] pt-4">
        <p style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 6 }}>Reportes</p>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Reportes">
        {tabsCategoria.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tabValido === t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors border ${tabValido === t ? `${colorCat.bg} text-white ring-2 shadow-sm` : 'bg-[#F5F5F5] text-[#333] hover:bg-[#D9D9D9] border-transparent'}`}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>
      </div>

      {tabValido !== 'rendiciones' && (
      <section className="y-panel" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, color: 'var(--fg)', fontSize: 16 }}>Filtros: {reporteActivo?.title}</h2>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
              Los filtros se aplican tanto a la tabla como a los archivos descargados.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`rounded-lg border ${colorCat.border} px-4 py-2 text-sm font-semibold ${colorCat.text} hover:bg-gray-50 disabled:opacity-50`} disabled={cargando || exportando} onClick={() => void exportar('pdf')} title="Descargar PDF">
              {exportando ? '…' : 'PDF'}
            </button>
            <button type="button" className={`rounded-lg ${colorCat.bg} px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50`} disabled={cargando || exportando} onClick={() => void exportar('excel')} title="Descargar Excel">
              {exportando ? '…' : 'Excel'}
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 16 }}>
          <label style={filterLabel}>
            Desde
            <input aria-label="Fecha desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="rounded-lg bg-[#F5F5F5] px-3 py-2 text-sm" />
          </label>
          <label style={filterLabel}>
            Hasta
            <input aria-label="Fecha hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="rounded-lg bg-[#F5F5F5] px-3 py-2 text-sm" />
          </label>
          <label style={filterLabel}>
            Monto mínimo
            <NumericInput className="input" min="0" step="0.01" value={montoDesde} onChange={(e) => setMontoDesde(e.target.value)} placeholder="S/ 0.00" />
          </label>
          <label style={filterLabel}>
            Monto máximo
            <NumericInput className="input" min="0" step="0.01" value={montoHasta} onChange={(e) => setMontoHasta(e.target.value)} placeholder="Sin límite" />
          </label>
          {tab === 'ventas' && (
            <label style={filterLabel}>
              Tipo de comprobante
              <select className="select" value={tipoDocumentoFiltro} onChange={(event) => setTipoDocumentoFiltro(event.target.value)}>
                <option value="">Todos</option><option value="03">Boleta</option><option value="01">Factura</option>
              </select>
            </label>
          )}
          {['arqueo', 'comprobantes', 'movimientos', 'caja-resumen'].includes(tab) && (
            <label style={filterLabel}>
              Caja registradora
              <select className="select" value={cajaFiltro} onChange={(event) => setCajaFiltro(event.target.value)}>
                <option value="">Todas las cajas</option>{cajas.map((caja) => <option key={caja} value={caja}>{caja}</option>)}
              </select>
            </label>
          )}
          {(tab === 'arqueo' || tab === 'caja-resumen') && (
            <>
              <label style={filterLabel}>
                Estado del turno
                <select className="select" value={estadoTurnoFiltro} onChange={(event) => setEstadoTurnoFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="A">Abierto</option><option value="P">Pendiente</option><option value="C">Cerrado</option>
                </select>
              </label>
            </>
          )}
          {tab === 'arqueo' && (
            <label style={filterLabel}>
              Cajero que abrió el turno
              <select className="select" value={cajeroAperturaFiltro} onChange={(event) => setCajeroAperturaFiltro(event.target.value)}>
                <option value="">Todos</option>{responsablesArqueo.map((responsable) => <option key={responsable} value={responsable}>{responsable}</option>)}
              </select>
            </label>
          )}
          {tab === 'pagos' && (
            <>
              <label style={filterLabel}>
                Medio de pago
                <select className="select" value={medioPagoFiltro} onChange={(event) => setMedioPagoFiltro(event.target.value)}>
                  <option value="">Todos</option>{opcionesUnicas(pagos.map((row) => row.metodoPago)).map((medio) => <option key={medio} value={medio}>{medio}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Responsable
                <select className="select" value={responsablePagoFiltro} onChange={(event) => setResponsablePagoFiltro(event.target.value)}>
                  <option value="">Todos</option>{responsablesPagos.map((responsable) => <option key={responsable} value={responsable}>{responsable}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Afecta efectivo físico
                <select className="select" value={afectaEfectivoFiltro} onChange={(event) => setAfectaEfectivoFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="true">Sí</option><option value="false">No</option>
                </select>
              </label>
            </>
          )}
          {tab === 'pagos-operacion' && (
            <label style={filterLabel}>
              Medio de pago
              <select className="select" value={medioPagoFiltro} onChange={(event) => setMedioPagoFiltro(event.target.value)}>
                <option value="">Todos</option>{opcionesUnicas(reportesComplementarios.pagosPorOperacion.map((row) => row.metodoPago)).map((medio) => <option key={medio} value={medio}>{medio}</option>)}
              </select>
            </label>
          )}
          {tab === 'comprobantes' && (
            <>
              <label style={filterLabel}>
                Tipo de comprobante
                <select className="select" value={tipoDocumentoFiltro} onChange={(event) => setTipoDocumentoFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="03">Boleta</option><option value="01">Factura</option>
                </select>
              </label>
              <label style={filterLabel}>
                Responsable
                <select className="select" value={responsableComprobanteFiltro} onChange={(event) => setResponsableComprobanteFiltro(event.target.value)}>
                  <option value="">Todos</option>{responsablesComprobantes.map((responsable) => <option key={responsable} value={responsable}>{responsable}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Buscar cliente, serie, número o responsable
                <input className="input" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Nombre, B001 o 00001234" />
              </label>
            </>
          )}
          {tab === 'movimientos' && (
            <>
              <label style={filterLabel}>
                Tipo de movimiento
                <select className="select" value={tipoMovimientoFiltro} onChange={(event) => setTipoMovimientoFiltro(event.target.value)}>
                  <option value="">Ingresos y egresos</option>{opcionesUnicas(movimientos.map((row) => row.tipoMovimiento)).map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Medio de pago
                <select className="select" value={medioPagoFiltro} onChange={(event) => setMedioPagoFiltro(event.target.value)}>
                  <option value="">Todos</option>{mediosPago.map((medio) => <option key={medio} value={medio}>{medio}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Responsable
                <select className="select" value={responsableMovimientoFiltro} onChange={(event) => setResponsableMovimientoFiltro(event.target.value)}>
                  <option value="">Todos</option>{responsablesMovimientos.map((responsable) => <option key={responsable} value={responsable}>{responsable}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Afecta efectivo físico
                <select className="select" value={afectaEfectivoFiltro} onChange={(event) => setAfectaEfectivoFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="true">Sí</option><option value="false">No</option>
                </select>
              </label>
              <label style={filterLabel}>
                Buscar concepto o referencia
                <input className="input" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Concepto, operación, banco" />
              </label>
            </>
          )}
          {tab === 'reservas' && (
            <>
              <label style={filterLabel}>
                Estado de reserva
                <select className="select" value={estadoReservaFiltro} onChange={(event) => setEstadoReservaFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="P">Pendiente</option><option value="C">Confirmada</option>
                  <option value="A">Atendida</option><option value="X">Anulada</option><option value="N">Ausente</option>
                </select>
              </label>
              <label style={filterLabel}>
                Buscar cliente, mesa o responsable
                <input className="input" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Nombre o mesa" />
              </label>
              <div style={{ ...filterLabel, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={filterLabel}>Personas desde<NumericInput className="input" min="1" value={personasDesde} onChange={(event) => setPersonasDesde(event.target.value)} /></label>
                <label style={filterLabel}>Personas hasta<NumericInput className="input" min="1" value={personasHasta} onChange={(event) => setPersonasHasta(event.target.value)} /></label>
              </div>
            </>
          )}
          {tab === 'delivery' && (
            <>
              <label style={filterLabel}>
                Estado registrado
                <select className="select" value={estadoDeliveryFiltro} onChange={(event) => setEstadoDeliveryFiltro(event.target.value)}>
                  <option value="">Todos</option><option value="P">P</option><option value="R">R</option>
                  <option value="E">E</option><option value="C">C</option>
                </select>
              </label>
              <label style={filterLabel}>
                Distrito
                <select className="select" value={distritoDeliveryFiltro} onChange={(event) => setDistritoDeliveryFiltro(event.target.value)}>
                  <option value="">Todos</option>{distritosDelivery.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Repartidor
                <select className="select" value={repartidorDeliveryFiltro} onChange={(event) => setRepartidorDeliveryFiltro(event.target.value)}>
                  <option value="">Todos</option>{repartidoresDelivery.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
                </select>
              </label>
              <label style={filterLabel}>
                Buscar pedido, distrito o repartidor
                <input className="input" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Número de pedido" />
              </label>
            </>
          )}
          {['pagos-operacion', 'caja-resumen'].includes(tab) && (
            <label style={filterLabel}>
              {tab === 'pagos-operacion' ? 'Buscar referencia o venta' : 'Buscar caja o turno'}
              <input className="input" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} />
            </label>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
            Resultado: {reporteActivo?.rows.length.toLocaleString('es-PE')} registros{filtrosAplicados ? ` · ${filtrosAplicados}` : ''}
          </span>
          <button type="button" className="rounded-lg border border-[#A61E22] px-4 py-2 text-sm font-semibold text-[#A61E22] hover:bg-[#A61E22]/5" onClick={() => {
            setTipoDocumentoFiltro('');
            setCajaFiltro('');
            setEstadoTurnoFiltro('');
            setCajeroAperturaFiltro('');
            setResponsablePagoFiltro('');
            setResponsableComprobanteFiltro('');
            setResponsableMovimientoFiltro('');
            setMedioPagoFiltro('');
            setTipoMovimientoFiltro('');
            setAfectaEfectivoFiltro('');
            setEstadoReservaFiltro('');
            setPersonasDesde('');
            setPersonasHasta('');
            setEstadoDeliveryFiltro('');
            setDistritoDeliveryFiltro('');
            setRepartidorDeliveryFiltro('');
            setBusqueda('');
            setMontoDesde('');
            setMontoHasta('');
            setDesde('');
            setHasta('');
          }}>
            Limpiar filtros
          </button>
        </div>
      </section>
      )}

      {error && <div className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</div>}

      {tabValido === 'rendiciones' ? (
        <RendicionHistorial />
      ) : cargando ? (
        <Loading text="Cargando reportes…" />
      ) : tab === 'ventas' ? (
        <TablaReporte
          columnas={['Fecha', 'Tipo doc', 'Comprobantes', 'Subtotal', 'IGV', 'Total']}
          filas={ventasFiltradas.map((v) => [v.fecha, tipoDocumento(v.tipodocumento), v.comprobantes, fmt(v.subtotal), fmt(v.igv), fmt(v.total)])}
          mensajeVacio="No hay ventas que coincidan con los filtros."
          alinearDerecha={[2, 3, 4, 5]}
        />
      ) : tab === 'pagos' ? (
        <TablaReporte
          columnas={['Fecha', 'Medio', 'Responsable', 'Comprobantes', 'Operaciones', 'Total cobrado', 'Efectivo físico']}
          filas={pagosFiltrados.map((p) => [p.fecha, p.metodoPago, p.usuario, p.comprobantes, p.operaciones, fmt(p.total), p.efectivoFisico ? 'Sí' : 'No'])}
          mensajeVacio="No hay pagos que coincidan con los filtros."
          alinearDerecha={[3, 4, 5]}
        />
      ) : tab === 'comprobantes' ? (
        <TablaReporte
          columnas={['Fecha', 'Comprobante', 'A nombre de', 'Caja / turno', 'Responsable', 'Total', ...(puedeVerComprobante ? ['Ver'] : [])]}
          filas={comprobantesFiltrados.map((c) => [
            new Date(c.fecha).toLocaleString('es-PE'),
            `${tipoDocumento(c.tipoDocumento)} ${c.serie}-${c.numero}`,
            c.clienteNombre,
            `${c.caja} / ${c.turno}`,
            c.usuario,
            fmt(c.total),
            ...(puedeVerComprobante
              ? [
                  <button key={`ver-${c.ventaId}`} type="button" className="y-btn line sm" onClick={() => setComprobanteAbierto({ idVenta: c.ventaId, tipoDocumento: c.tipoDocumento })}>
                    Ver
                  </button>,
                ]
              : []),
          ])}
          mensajeVacio="No hay comprobantes que coincidan con los filtros."
          alinearDerecha={[5]}
        />
      ) : tab === 'movimientos' ? (
        <TablaReporte
          columnas={['Fecha', 'Caja / turno', 'Tipo / concepto', 'Medio', 'Detalle', 'Responsable', 'Monto', 'Registro']}
          filas={movimientosFiltrados.map((m) => [
            new Date(m.fecha).toLocaleString('es-PE'),
            `${m.caja} / ${m.turno}`,
            `${m.tipoMovimiento} · ${m.concepto}`,
            m.metodoPago,
            `${m.descripcion ?? ''}${m.banco ? ` · ${m.banco}` : ''}${m.referencia ? ` · ${m.referencia}` : ''}`,
            m.usuario,
            fmt(m.monto),
            <div className="flex flex-col items-start gap-1" key={`registro-${m.id}`}>
              <MovimientoRegistroLink movimiento={m} />
              {m.tieneComprobante && <MovimientoComprobanteLink movimientoId={m.id} />}
            </div>,
          ])}
          mensajeVacio="No hay movimientos que coincidan con los filtros."
          alinearDerecha={[6]}
        />
      ) : tab === 'reservas' ? (
        <TablaReporte
          columnas={['Fecha y hora', 'Cliente', 'Mesa', 'Personas', 'Adelanto', 'Estado', 'Responsable', 'Observación']}
          filas={reservasFiltradas.map((row) => [new Date(row.fecha).toLocaleString('es-PE'), row.cliente, row.mesa, row.personas, fmt(row.adelanto), etiquetaEstadoReserva(row.estado), row.responsable, row.observacion ?? '—'])}
          mensajeVacio="No hay reservas que coincidan con los filtros."
          alinearDerecha={[3, 4]}
        />
      ) : tab === 'delivery' ? (
        <TablaReporte
          columnas={['Pedido', 'Distrito', 'Repartidor', 'Estado', 'Costo envío', 'Creado', 'Salida', 'Entrega']}
          filas={deliveryFiltrado.map((row) => [row.pedido, row.distrito, row.repartidor, row.estado, fmt(row.costoEnvio), formatoFecha(row.fechaCreacion), formatoFecha(row.fechaSalida), formatoFecha(row.fechaEntrega)])}
          mensajeVacio="No hay deliveries que coincidan con los filtros."
          alinearDerecha={[4]}
        />
      ) : tablaConfig ? (
        <TablaReporte {...tablaConfig} />
      ) : (
        <TablaReporte
          columnas={['Caja', 'Turno', 'Apertura', 'Cierre', 'Inicial', 'Ingresos', 'Egresos', 'Sistema', 'Declarado', 'Diferencia', 'Estado', ...(puedeVerActa ? ['Acta'] : [])]}
          filas={arqueoFiltrado.map((a) => [
            a.caja,
            a.numeroTurno,
            new Date(a.fechaApertura).toLocaleString(),
            a.fechaCierre ? new Date(a.fechaCierre).toLocaleString() : '—',
            fmt(a.montoInicial),
            fmt(a.totalIngresos),
            fmt(a.totalEgresos),
            fmt(a.montoSistema),
            fmt(a.montoDeclarado),
            fmt(a.diferencia),
            a.situacion === 'C' ? 'Cerrado' : 'Abierto',
            ...(puedeVerActa ? [<button key={a.turnoId} type="button" className="y-btn line sm" onClick={() => setActaAbierta(a.turnoId)}>Ver acta de cierre</button>] : []),
          ])}
          mensajeVacio="No hay arqueos que coincidan con los filtros."
          alinearDerecha={[4, 5, 6, 7, 8, 9]}
        />
      )}

      {actaAbierta !== null && (
        <CajaActa aperturaId={actaAbierta} onClose={() => setActaAbierta(null)} />
      )}

      {comprobanteAbierto && (
        comprobanteAbierto.tipoDocumento === '01' ? (
          <ComprobanteFactura
            ventaId={comprobanteAbierto.idVenta}
            onClose={() => setComprobanteAbierto(null)}
            desdeReportes
          />
        ) : (
          <ComprobanteTicket
            ventaId={comprobanteAbierto.idVenta}
            onClose={() => setComprobanteAbierto(null)}
            desdeReportes
          />
        )
      )}

    </div>
  );
}
