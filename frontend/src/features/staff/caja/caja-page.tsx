import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { NumericInput } from '../../../components/numeric-input';
import { ErrorBox, Loading } from '../../../components/ui';
import { Ico } from '../../../components/Icon';
import { PageHero } from '../../../components/PageHero';
import { fmtPEN } from '../../../lib/format';
import { API_URL } from '../../../lib/api-url';
import { useToast } from '../../../shared/ui/use-toast';
import { api } from '../../../shared/services/api-client';
import { leerPermisos, leerToken, leerUsuario } from '../../auth/login/auth-service';
import { StaffFeedbackModal, type StaffFeedback } from '../staff-feedback-modal';
import { CajaArqueo } from './CajaArqueo';
import { ComprobanteFactura } from './ComprobanteFactura';
import { ComprobanteTicket } from './ComprobanteTicket';
import { generarPdfMovimientoCaja } from './movimiento-caja-pdf';
import { RendicionRegistro } from '../../caja/rendicion/RendicionRegistro';
import type { PedidoPendienteRendicion } from '../../../shared/types/rendicion';

import {
  aperturarCaja,
  listarCajaMaestros,
  listarCajaPendientes,
  registrarCobro,
  registrarCobroParticipante,
  asignarConsumosCaja,
  finalizarPedidoCaja,
  registrarMovimientoCaja,
  listarComprobantesCajaDia,
  type CajaInfo,
  type CajaMaestros,
  type ConceptoCajaInfo,
  type MetodoPagoInfo,
  type Ticket,
  type TicketCombo,
  type ComprobanteHistorialItem,
} from '../staff-service';

const RETRASO_HISTORIAL_KEY = 'chifa.caja.retraso-historial-segundos';
const RETRASO_HISTORIAL_DEFAULT_SEGUNDOS = 10;
const RETRASO_HISTORIAL_MIN_SEGUNDOS = 1;
const RETRASO_HISTORIAL_MAX_SEGUNDOS = 600;
function mensajeCaja(codigo: string): string {
  const mensajes: Record<string, string> = {
    EFECTIVO_INSUFICIENTE: 'No hay efectivo suficiente en caja para completar la operación.',
    SALDO_MEDIO_INSUFICIENTE: 'El egreso supera el saldo disponible del medio de pago seleccionado.',
    REFERENCIA_REQUERIDA: 'Ingresa el número de operación para este método de pago.',
    PEDIDO_NO_POR_COBRAR: 'La cuenta todavía no fue solicitada por la mesa.',
    PEDIDO_FACTURADO: 'Este pedido ya fue cobrado.',
    PEDIDO_NO_COBRABLE: 'Este pedido ya fue cobrado o anulado. Actualiza la caja y verifica los comprobantes antes de intentar nuevamente.',
    CUENTA_NO_DISPONIBLE: 'La cuenta ya fue solicitada para cobro o dejó de estar disponible. Actualiza Caja; no se puede modificar el reparto de una cuenta en cobro.',
    CONSUMO_YA_COBRADO: 'Este consumo ya fue cobrado o está en proceso de cobro. Actualiza Caja para ver el estado vigente.',
    CONSUMO_NO_ENCONTRADO: 'Este consumo ya no está disponible para asignarlo. Actualiza Caja e inténtalo nuevamente.',
    NO_PARTICIPANTE: 'El integrante ya no pertenece a esta mesa. Actualiza Caja antes de continuar.',
    ASIGNACION_INVALIDA: 'La asignación del plato o combo no es válida. Actualiza Caja e inténtalo nuevamente.',
    ASIGNACION_DUPLICADA: 'El combo aparece más de una vez en la asignación. Actualiza Caja e inténtalo nuevamente.',
    PEDIDOS_POR_COBRAR: 'Hay pedidos esperando cobro. Cóbralos todos antes de realizar el arqueo y cerrar la caja.',
    NO_CAJA_ABIERTA: 'No hay ninguna caja con un turno abierto disponible para cobrar.',
    TURNO_NO_ABIERTO: 'El turno ya no está disponible para cierre.',
    CIERRE_NO_PENDIENTE: 'Este arqueo ya fue atendido.',
    SOLO_CAJERO_APERTURA: 'Solo quien aperturó el turno puede solicitar su cierre.',
    VALIDADOR_DEBE_SER_DISTINTO: 'El cierre debe ser aprobado por otra persona.',
    RUC_INVALIDO: 'El RUC asociado al cliente no es válido.',
    FACTURA_REQUIERE_EMPRESA: 'Selecciona un cliente asociado a una empresa con RUC.',
    FACTURA_CLIENTE_REQUERIDO: 'Busca y selecciona un cliente empresa registrado para emitir la factura.',
    DIRECCION_EMPRESA_INVALIDA: 'La dirección fiscal debe tener como máximo 150 caracteres.',
    MONTO_INVALIDO: 'Ingresa un monto válido.',
    APORTES_PENDIENTES: 'Asigna a cada participante pagos que cubran exactamente su consumo.',
    ASIGNACION_INCOMPLETA: 'Asigna cada plato o combo antes de guardar el reparto.',
    PLATOS_PENDIENTES: 'Todos los platos asignados deben estar listos antes de terminar el pedido.',
    PAGOS_NO_CUBREN_TOTAL: 'La suma de los medios de pago debe cubrir exactamente la cuenta.',
    BANCO_REQUERIDO: 'Selecciona o ingresa el banco de la transferencia.',
    PAGADOR_REQUERIDO: 'Asigna cada pago al integrante que lo realiza.',
    APORTE_NO_COINCIDE_CON_CONSUMO: 'El total pagado por cada integrante debe coincidir con su consumo asignado.',
    PAGO_INCOMPLETO: 'Completa el importe, efectivo recibido, referencia o banco requerido en cada pago.',
    MIGRACION_CAJA_PAGOS_MIXTOS_PENDIENTE: 'Falta aplicar en Supabase la migración de pagos mixtos y reportes antes de cobrar.',
    MIGRACION_APERTURA_OBSERVACION_PENDIENTE: 'Falta aplicar la migración de observación de apertura en Supabase.',
    DB_ASIGNAR_CONSUMOS_FAIL: 'La base de datos rechazó la asignación del consumo. Actualiza Caja e inténtalo nuevamente; si persiste, comparte el detalle del error del servidor.',
  };
  if (mensajes[codigo]) return mensajes[codigo];
  if (codigo.startsWith('DB_') || /failed to fetch|networkerror|network_error/i.test(codigo)) {
    return 'No se pudo conectar con el servicio. Revisa la conexión e inténtalo nuevamente.';
  }
  return 'No se pudo completar la operación. Revisa los datos e inténtalo nuevamente.';
}

type ParticipanteTicket = NonNullable<Ticket['participantes']>[number];

interface CobroPendienteItem {
  key: string;
  ticket: Ticket;
  participante: ParticipanteTicket | null;
  totalCobrar: number;
  detallesSinCombo: Ticket['detalles'];
  combos: TicketCombo[];
}

interface GrupoPendiente {
  key: string;
  mesaId: number | null;
  items: CobroPendienteItem[];
  enTransicion: boolean;
}

interface CobroEnTransicion {
  idVenta: number;
  tipoDocumento: string;
  ticket: Ticket;
  clienteId: number | null;
  total: number;
  venceEn: number;
}

interface UnidadConsumo {
  key: string;
  ticketId: number;
  tipo: 'd' | 'c';
  id: number;
  unidad: number;
  cantidad: number;
  etiqueta: string;
  importe: number;
  estadoPreparacion: Ticket['detalles'][number]['estadoPreparacion'];
  cantidadNoEntera?: boolean;
}

function importeUnidad(total: number, cantidad: number, _unidad: number): number {
  return Math.round((total * 100) / cantidad) / 100;
}

function unidadesTicket(ticket: Ticket): UnidadConsumo[] {
  const clientesPagados = new Set(
    (ticket.participantes ?? [])
      .filter((participante) => participante.cuentaPagada)
      .map((participante) => participante.clienteId),
  );
  const platos = ticket.detalles.flatMap((detalle) => {
    if (
      detalle.estadoRegistro === 'I'
      || detalle.estadoPreparacion === 'A'
      || detalle.pedidoComboId
      || (detalle.cuentaClienteId != null && clientesPagados.has(detalle.cuentaClienteId))
    ) return [];
    if (!Number.isInteger(detalle.cantidad) || (detalle.cantidad > 1 && detalle.estadoPreparacion !== 'L')) {
      return [{
        key: `${ticket.id}:d:${detalle.id}:0`,
        ticketId: ticket.id,
        tipo: 'd' as const,
        id: detalle.id,
        unidad: 0,
        cantidad: detalle.cantidad,
        etiqueta: `${detalle.producto} × ${detalle.cantidad}`,
        importe: detalle.subTotal,
        estadoPreparacion: detalle.estadoPreparacion,
        cantidadNoEntera: !Number.isInteger(detalle.cantidad),
      }];
    }
    return Array.from({ length: detalle.cantidad }, (_, unidad) => ({
      key: `${ticket.id}:d:${detalle.id}:${unidad}`,
      ticketId: ticket.id,
      tipo: 'd' as const,
      id: detalle.id,
      unidad,
      cantidad: 1,
      etiqueta: detalle.producto,
      importe: importeUnidad(detalle.subTotal, detalle.cantidad, unidad),
      estadoPreparacion: detalle.estadoPreparacion,
    }));
  });
  const combos = (ticket.combos ?? [])
    .filter((combo) => combo.cuentaClienteId == null || !clientesPagados.has(combo.cuentaClienteId))
    .map((combo) => {
    const componentes = ticket.detalles.filter((detalle) => detalle.pedidoComboId === combo.id && detalle.estadoRegistro !== 'I');
    return {
      key: `${ticket.id}:c:${combo.id}`,
      ticketId: ticket.id,
      tipo: 'c' as const,
      id: combo.id,
      unidad: 0,
      cantidad: combo.cantidad,
      etiqueta: `${combo.nombre} × ${combo.cantidad}`,
      importe: combo.subTotal,
      estadoPreparacion: componentes.length > 0 && componentes.every((detalle) => detalle.estadoPreparacion === 'L') ? 'L' as const : 'P' as const,
    };
    });
  return [...platos, ...combos];
}

function fechaHoyLima(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}

function fechaComprobanteLima(fecha: string): string {
  const parsed = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(fecha) ? fecha : `${fecha}Z`);
  return Number.isFinite(parsed)
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(parsed)
    : '';
}

function asignacionInicialTicket(ticket: Ticket): Record<string, string> {
  const destinoUnico = ticket.participantes?.length === 1
    ? String(ticket.participantes[0].clienteId)
    : '';
  const valores: Record<string, string> = {};
  for (const unidad of unidadesTicket(ticket)) {
    const linea = unidad.tipo === 'd'
      ? ticket.detalles.find((detalle) => detalle.id === unidad.id)
      : ticket.combos?.find((combo) => combo.id === unidad.id);
    valores[unidad.key] = linea?.cuentaId != null && linea.cuentaClienteId != null
      ? String(linea.cuentaClienteId)
      : destinoUnico;
  }
  return valores;
}

function asignacionPersistidaTicket(ticket: Ticket): Record<string, string> {
  const valores: Record<string, string> = {};
  for (const unidad of unidadesTicket(ticket)) {
    const linea = unidad.tipo === 'd'
      ? ticket.detalles.find((detalle) => detalle.id === unidad.id)
      : ticket.combos?.find((combo) => combo.id === unidad.id);
    valores[unidad.key] = linea?.cuentaId != null && linea.cuentaClienteId != null
      ? String(linea.cuentaClienteId)
      : '';
  }
  return valores;
}

export function StaffCajaPage() {
  const [pendientes, setPendientes] = useState<Ticket[] | null>(null);
  const [maestros, setMaestros] = useState<CajaMaestros | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<CobroPendienteItem | null>(null);
  const [grupoAbierto, setGrupoAbierto] = useState<GrupoPendiente | null>(null);
  const [asignacionValores, setAsignacionValores] = useState<Record<string, string>>({});
  const [guardandoAsignacion, setGuardandoAsignacion] = useState(false);
  const [asignacionModificada, setAsignacionModificada] = useState(false);
  const [retrasoHistorialSegundos, setRetrasoHistorialSegundos] = useState(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS);
  const [retrasoHistorialDraft, setRetrasoHistorialDraft] = useState(String(RETRASO_HISTORIAL_DEFAULT_SEGUNDOS));
  const [configuracionAbierta, setConfiguracionAbierta] = useState(false);
  const [errorConfiguracion, setErrorConfiguracion] = useState<string | null>(null);
  const [historial, setHistorial] = useState<ComprobanteHistorialItem[]>([]);
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null);
  const [cobrosEnTransicion, setCobrosEnTransicion] = useState<CobroEnTransicion[]>([]);
  const [ahora, setAhora] = useState(Date.now);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<StaffFeedback | null>(null);
  const [cajaTurno, setCajaTurno] = useState<number>(0);
  const [pendientesDeliveryRendicion, setPendientesDeliveryRendicion] = useState<
    Array<PedidoPendienteRendicion & { repartidorId: number; repartidor: string }> | null
  >(null);
  const [errorPendientesDelivery, setErrorPendientesDelivery] = useState<string | null>(null);
  const [recibiendoPedidoDeliveryId, setRecibiendoPedidoDeliveryId] = useState<number | null>(null);
  const [rendicionConfirmacion, setRendicionConfirmacion] = useState<
    (PedidoPendienteRendicion & { repartidorId: number; repartidor: string }) | null
  >(null);
  const [montoInicial, setMontoInicial] = useState('');
  const [observacionApertura, setObservacionApertura] = useState('');
  const [aperturando, setAperturando] = useState(false);
  const [aperturaAbierta, setAperturaAbierta] = useState(false);
  const [movimientoAbierto, setMovimientoAbierto] = useState(false);
  const [arqueoAbierto, setArqueoAbierto] = useState(false);
  const [comprobanteAbierto, setComprobanteAbierto] = useState<{ idVenta: number; tipoDocumento: string } | null>(null);
  const { toast } = useToast();
  const permisos = leerPermisos();
  const puedeVerRendiciones = permisos.includes('REN_VER');
  const puedeRegistrarRendicion = permisos.includes('REN_REGISTRAR');
  const puedeCerrar = permisos.includes('CAJ_CERRAR');
  const hoyISO = fechaHoyLima();

  useEffect(() => {
    try {
      const guardado = window.localStorage.getItem(RETRASO_HISTORIAL_KEY);
      if (guardado === null) return;
      const segundos = Number(guardado);
      if (
        Number.isInteger(segundos)
        && segundos >= RETRASO_HISTORIAL_MIN_SEGUNDOS
        && segundos <= RETRASO_HISTORIAL_MAX_SEGUNDOS
      ) {
        setRetrasoHistorialSegundos(segundos);
        setRetrasoHistorialDraft(String(segundos));
      }
    } catch {
      setErrorConfiguracion('No se pudo leer el tiempo guardado en este navegador.');
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setCobrosEnTransicion((actuales) => actuales.filter((cobro) => cobro.venceEn > ahora));
  }, [ahora]);

  const cargar = useCallback(async (): Promise<Ticket[] | null> => {
    try {
      const [pend, mast] = await Promise.all([
        listarCajaPendientes(),
        listarCajaMaestros(),
      ]);
      const activos = pend.filter((p) => p.anulado === 'N' && p.facturado === 'N');
      setPendientes(activos);
      setMaestros(mast);
      setCajaTurno(
        (prev) =>
          prev ||
          mast.cajas.find((caja) => caja.aperturada === 'S')?.id ||
          mast.cajas[0]?.id ||
          0,
      );
      setError(null);
      return activos;
    } catch (e) {
      setError(e instanceof Error ? mensajeCaja(e.message) : 'No se pudo cargar la caja. Intenta actualizar.');
      return null;
    }
  }, []);

  useEffect(() => {
    void cargar();
    const timer = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(timer);
  }, [cargar]);

  useEffect(() => {
    if (pendientes === null) return;
    setGrupoAbierto((actual) => {
      if (!actual) return actual;
      const items = actual.items.flatMap((item) => {
        const actualizado = pendientes.find((ticket) => ticket.id === item.ticket.id);
        if (actualizado) {
          return [{ ...item, ticket: actualizado, totalCobrar: actualizado.total }];
        }
        const transicion = cobrosEnTransicion.find(
          (cobro) => cobro.ticket.id === item.ticket.id && cobro.venceEn > ahora,
        );
        return transicion
          ? [{ ...item, ticket: transicion.ticket, totalCobrar: transicion.total }]
          : [];
      });
      if (items.length === 0) return null;
      if (
        items.length === actual.items.length &&
        items.every((item, index) => item.ticket === actual.items[index]?.ticket)
      ) {
        return actual;
      }
      return { ...actual, items };
    });
  }, [pendientes, cobrosEnTransicion, ahora]);

  const cajaSel = maestros?.cajas.find((c) => c.id === cajaTurno) ?? null;
  const netosPorMedioVisibles = cajaSel?.netoPorMedio.filter((saldo) => saldo.total >= 0) ?? [];
  const cargarPendientesDelivery = useCallback(async () => {
    if (!puedeVerRendiciones) {
      setPendientesDeliveryRendicion([]);
      setErrorPendientesDelivery(null);
      return;
    }
    try {
      const repartidores = await api.getRepartidoresRendicion();
      const pendientesPorRepartidor = await Promise.all(
        repartidores.map(async (repartidor) => ({
          id: repartidor.id,
          nombre: repartidor.nombre,
          pedidos: await api.getPendientesRendicion(repartidor.id),
        })),
      );
      setPendientesDeliveryRendicion(
        pendientesPorRepartidor.flatMap(({ id, nombre, pedidos }) =>
          pedidos.map((pedido) => ({ ...pedido, repartidorId: id, repartidor: nombre })),
        ),
      );
      setErrorPendientesDelivery(null);
    } catch (e) {
      setErrorPendientesDelivery(
        e instanceof Error ? mensajeCaja(e.message) : 'No se pudieron cargar los delivery pendientes de rendición.',
      );
    }
  }, [puedeVerRendiciones]);

  useEffect(() => {
    void cargarPendientesDelivery();
    const timer = window.setInterval(() => void cargarPendientesDelivery(), 15_000);
    return () => window.clearInterval(timer);
  }, [cargarPendientesDelivery]);

  const cargarHistorial = useCallback(async () => {
    if (!cajaSel) {
      setHistorial([]);
      return;
    }
    try {
      const resultado: ComprobanteHistorialItem[] = [];
      let offset = 0;
      let total = 0;
      do {
        const pagina = await listarComprobantesCajaDia(cajaSel.id, hoyISO, offset, 100);
        if (
          !Number.isSafeInteger(pagina.total) || pagina.total < 0 ||
          !Number.isSafeInteger(pagina.limit) || pagina.limit < 1
        ) {
          throw new Error('PAGINACION_COMPROBANTES_INVALIDA');
        }
        resultado.push(...pagina.data);
        total = pagina.total;
        offset += pagina.limit;
      } while (offset < total);
      setHistorial(resultado.filter((item) => fechaComprobanteLima(item.fecha) === hoyISO));
      setErrorHistorial(null);
    } catch (e) {
      setErrorHistorial(e instanceof Error ? mensajeCaja(e.message) : 'No se pudo cargar el historial del día.');
    }
  }, [cajaSel, hoyISO]);

  const recibirRendicionDelivery = useCallback(async (
    pedido: PedidoPendienteRendicion & { repartidorId: number; repartidor: string },
  ) => {
    if (recibiendoPedidoDeliveryId !== null) return;
    if (cajaSel?.aperturada !== 'S') {
      toast({ title: 'Caja cerrada', description: 'Apertura un turno para registrar la recepción.', variant: 'destructive' });
      return;
    }
    if (!Number.isFinite(pedido.total) || pedido.total <= 0) {
      toast({ title: 'Monto inválido', description: 'No se puede registrar un monto pendiente inválido.', variant: 'destructive' });
      return;
    }

    setRecibiendoPedidoDeliveryId(pedido.idPedidoDelivery);
    try {
      const resultado = await api.registrarRendicion({
        repartidorId: pedido.repartidorId,
        pedidoIds: [pedido.pedidoId],
        montoEntregado: Number(pedido.total.toFixed(2)),
      });
      toast({
        title: `Recepción registrada · ${fmtPEN(resultado.totalEsperado)}`,
        description: `Pedido #${pedido.pedidoId} recibido de ${pedido.repartidor}.`,
        variant: 'success',
      });
      setRendicionConfirmacion(null);
      await Promise.all([cargarPendientesDelivery(), cargarHistorial(), cargar()]);
    } catch (e) {
      toast({
        title: 'No se pudo recibir el efectivo',
        description: e instanceof Error ? e.message : 'Intenta actualizar Caja y volver a intentar.',
        variant: 'destructive',
      });
    } finally {
      setRecibiendoPedidoDeliveryId(null);
    }
  }, [cajaSel?.aperturada, recibiendoPedidoDeliveryId, toast, cargarPendientesDelivery, cargarHistorial, cargar]);

  useEffect(() => {
    void cargarHistorial();
    const timer = window.setInterval(() => void cargarHistorial(), 15000);
    return () => window.clearInterval(timer);
  }, [cargarHistorial]);

  const guardarRetrasoHistorial = useCallback(() => {
    const segundos = Number(retrasoHistorialDraft);
    if (
      !Number.isInteger(segundos)
      || segundos < RETRASO_HISTORIAL_MIN_SEGUNDOS
      || segundos > RETRASO_HISTORIAL_MAX_SEGUNDOS
    ) {
      setErrorConfiguracion(`Ingresa un tiempo entero entre ${RETRASO_HISTORIAL_MIN_SEGUNDOS} y ${RETRASO_HISTORIAL_MAX_SEGUNDOS} segundos.`);
      return;
    }
    try {
      window.localStorage.setItem(RETRASO_HISTORIAL_KEY, String(segundos));
    } catch {
      setErrorConfiguracion('No se pudo guardar el tiempo en este navegador.');
      return;
    }
    setRetrasoHistorialSegundos(segundos);
    setErrorConfiguracion(null);
    setConfiguracionAbierta(false);
  }, [retrasoHistorialDraft]);

  const itemsPendientes = useMemo<CobroPendienteItem[]>(() => {
    if (!pendientes) return [];
    return pendientes.map((ticket) => ({
      key: String(ticket.id),
      ticket,
      participante: null,
      totalCobrar: ticket.total,
      detallesSinCombo: ticket.detalles.filter((detalle) => !detalle.pedidoComboId),
      combos: ticket.combos ?? [],
    }));
  }, [pendientes]);
  const gruposPendientes = useMemo<GrupoPendiente[]>(() => {
    const grupos = new Map<string, GrupoPendiente>();
    for (const item of itemsPendientes) {
      const mesaId = item.ticket.mesaId;
      const key = mesaId == null ? `pedido-${item.ticket.id}` : `mesa-${mesaId}`;
      const grupo = grupos.get(key) ?? { key, mesaId, items: [], enTransicion: false };
      grupo.items.push(item);
      grupos.set(key, grupo);
    }
    const pedidosVisibles = new Set(itemsPendientes.map((item) => item.ticket.id));
    for (const cobro of cobrosEnTransicion) {
      if (pedidosVisibles.has(cobro.ticket.id)) continue;
      const item: CobroPendienteItem = {
        key: `transicion-${cobro.ticket.id}`,
        ticket: cobro.ticket,
        participante: null,
        totalCobrar: cobro.total,
        detallesSinCombo: cobro.ticket.detalles.filter((detalle) => !detalle.pedidoComboId),
        combos: cobro.ticket.combos ?? [],
      };
      const mesaId = cobro.ticket.mesaId;
      const key = mesaId == null ? `pedido-${cobro.ticket.id}` : `mesa-${mesaId}`;
      const grupo = grupos.get(key) ?? { key, mesaId, items: [], enTransicion: true };
      grupo.items.push(item);
      grupos.set(key, grupo);
    }
    return [...grupos.values()];
  }, [itemsPendientes, cobrosEnTransicion]);
  const historialVisible = useMemo(() => {
    const retardados = new Set(
      cobrosEnTransicion.filter((cobro) => cobro.venceEn > ahora).map((cobro) => cobro.idVenta),
    );
    return historial.filter((comprobante) => !retardados.has(comprobante.idVenta));
  }, [ahora, cobrosEnTransicion, historial]);
  const totalPendienteCobro = useMemo(
    () => (pendientes ?? []).reduce((total, pedido) => total + Number(pedido.total ?? 0), 0),
    [pendientes],
  );
  useEffect(() => {
    if (!aperturaAbierta && !movimientoAbierto && !arqueoAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setAperturaAbierta(false);
      setMovimientoAbierto(false);
      setArqueoAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [aperturaAbierta, movimientoAbierto, arqueoAbierto]);

  const aperturar = useCallback(async () => {
    if (!cajaSel) return;
    setAperturando(true);
    try {
      const r = await aperturarCaja(cajaSel.id, Number(montoInicial || 0), observacionApertura);
      setMensaje(`Turno aperturado en ${cajaSel.nombre}. ${r.mensaje}`.trim());
      toast({ title: 'Caja abierta', description: `Turno aperturado en ${cajaSel.nombre}`, variant: 'success' });
      setMontoInicial('');
      setObservacionApertura('');
      setAperturaAbierta(false);
      await cargar();
    } catch (e) {
      setFeedback({
        kind: 'error',
        title: 'No se pudo aperturar la caja',
        description: e instanceof Error ? mensajeCaja(e.message) : 'Inténtalo nuevamente.',
      });
    } finally {
      setAperturando(false);
    }
  }, [cajaSel, montoInicial, observacionApertura, cargar]);

  const finalizarParticipantes = useCallback(async (ticket: Ticket, clienteId?: number) => {
    if (guardandoAsignacion || asignacionModificada) {
      setFeedback({
        kind: 'warning',
        title: 'Espera a que se guarde el reparto',
        description: 'No se puede terminar el pedido mientras hay cambios de asignación pendientes.',
      });
      return;
    }

    const unidades = unidadesTicket(ticket);
    const unidadesObjetivo = clienteId == null
      ? unidades
      : unidades.filter((unidad) => asignacionValores[unidad.key] === String(clienteId));
    const platosPendientes = unidadesObjetivo.filter((unidad) => unidad.estadoPreparacion !== 'L');
    if (unidadesObjetivo.length === 0 || platosPendientes.length > 0) {
      setFeedback({
        kind: 'warning',
        title: 'No se puede terminar todavía',
        description: unidadesObjetivo.length === 0
          ? 'Asigna los platos a la cuenta antes de terminar el pedido.'
          : `Todos los platos deben estar listos.${platosPendientes.length > 0
            ? ` Pendientes: ${platosPendientes.map((unidad) => unidad.etiqueta).join(', ')}.`
            : ''}`,
      });
      return;
    }

    const confirmacion = clienteId == null
      ? '¿Confirmas que todos los pedidos están listos y se pueden terminar?'
      : '¿Confirmas que todos los platos de este integrante están listos y se puede terminar su pedido?';
    if (!window.confirm(confirmacion)) return;
    try {
      await finalizarPedidoCaja(ticket.id, clienteId);
      toast({
        title: 'Pedido actualizado',
        description: clienteId == null
          ? 'Se marcaron como finalizados los pedidos de todos los integrantes.'
          : 'El integrante ya no podrá agregar más platos.',
        variant: 'success',
      });
      await cargar();
    } catch (error) {
      setFeedback({
        kind: 'error',
        title: 'No se pudo finalizar el pedido',
        description: error instanceof Error ? mensajeCaja(error.message) : 'Inténtalo nuevamente.',
      });
    }
  }, [asignacionModificada, asignacionValores, cargar, guardandoAsignacion, setFeedback, toast]);

  const guardarAsignacion = useCallback(async (
    valores: Record<string, string>,
    grupo = grupoAbierto,
  ): Promise<Ticket[] | null> => {
    if (!grupo || guardandoAsignacion) return null;
    setGuardandoAsignacion(true);
    setAsignacionModificada(true);
    try {
      for (const { ticket } of grupo.items) {
        const porCliente = new Map<number | null, {
          detalleUnidades: Map<number, number>;
          comboIds: number[];
        }>();
        const agregarAsignacion = (clienteId: number | null, unidad: UnidadConsumo) => {
          const asignacion = porCliente.get(clienteId) ?? {
            detalleUnidades: new Map<number, number>(),
            comboIds: [],
          };
          if (unidad.tipo === 'd') {
            asignacion.detalleUnidades.set(
              unidad.id,
              (asignacion.detalleUnidades.get(unidad.id) ?? 0) + unidad.cantidad,
            );
          } else {
            asignacion.comboIds.push(unidad.id);
          }
          porCliente.set(clienteId, asignacion);
        };
        for (const unidad of unidadesTicket(ticket)) {
          if (unidad.cantidadNoEntera || !Number.isInteger(unidad.cantidad)) {
            throw new Error('ASIGNACION_CANTIDAD_NO_ENTERA');
          }
          const destino = valores[unidad.key] ?? '';
          const clienteId = destino === '' ? null : Number(destino);
          if (clienteId !== null && (!Number.isSafeInteger(clienteId) || clienteId <= 0)) {
            throw new Error('ASIGNACION_INVALIDA');
          }
          agregarAsignacion(clienteId, unidad);
        }
        const asignaciones = [...porCliente].map(([clienteId, unidades]) => ({
          clienteId,
          detalleUnidades: [...unidades.detalleUnidades].map(([id, cantidad]) => ({ id, cantidad })),
          comboIds: unidades.comboIds,
        }));
        if (asignaciones.length > 0) {
          await asignarConsumosCaja({ pedidoId: ticket.id, asignaciones });
        }
      }
      const actualizados = await cargar();
      if (!actualizados) throw new Error('ACTUALIZACION_CAJA_FAIL');
      const valoresActualizados = Object.assign(
        {},
        ...grupo.items.flatMap(({ ticket }) => {
          const actualizado = actualizados.find((item) => item.id === ticket.id);
          return actualizado ? [asignacionPersistidaTicket(actualizado)] : [];
        }),
      );
      setAsignacionValores(valoresActualizados);
      setAsignacionModificada(false);
      return actualizados;
    } catch (error) {
      const codigo = error instanceof Error ? error.message : '';
      const actualizados = await cargar();
      setAsignacionValores(Object.assign(
        {},
        ...grupo.items.map(({ ticket }) => {
          const actualizado = actualizados?.find((item) => item.id === ticket.id);
          return asignacionPersistidaTicket(actualizado ?? ticket);
        }),
      ));
      setAsignacionModificada(false);
      setFeedback({
        kind: 'error',
        title: 'No se pudo asignar el consumo',
        description: codigo === 'ASIGNACION_INCOMPLETA'
          ? 'No se pudo distribuir cada plato activo. Actualiza Caja e inténtalo nuevamente.'
          : codigo === 'ASIGNACION_CANTIDAD_NO_ENTERA'
            ? 'La asignación individual requiere que la cantidad de platos sea un número entero.'
            : mensajeCaja(codigo),
      });
      return null;
    } finally {
      setGuardandoAsignacion(false);
    }
  }, [grupoAbierto, guardandoAsignacion, cargar]);

  const abrirDetalle = useCallback((grupo: GrupoPendiente) => {
    const valores = Object.assign(
      {},
      ...grupo.items.map(({ ticket }) => asignacionInicialTicket(ticket)),
    );
    setAsignacionValores(valores);
    setAsignacionModificada(false);
    setGrupoAbierto(grupo);
    const autoAsignarUnico = grupo.items.some(({ ticket }) =>
      ticket.participantes?.length === 1 &&
      unidadesTicket(ticket).some((unidad) => {
        const linea = unidad.tipo === 'd'
          ? ticket.detalles.find((detalle) => detalle.id === unidad.id)
          : ticket.combos?.find((combo) => combo.id === unidad.id);
        return linea?.cuentaId == null;
      }),
    );
    if (autoAsignarUnico) void guardarAsignacion(valores, grupo);
  }, [guardarAsignacion]);

  const registrarCobroEnTransicion = useCallback((
    item: CobroPendienteItem,
    idVenta: number,
    tipoDocumento: string,
    total: number,
    mesaLiquidada: boolean,
  ) => {
    const clienteId = item.participante?.clienteId ?? null;
    const ticket = clienteId == null
      ? { ...item.ticket, facturado: 'S' as const }
      : {
          ...item.ticket,
          facturado: mesaLiquidada ? 'S' as const : item.ticket.facturado,
          participantes: (item.ticket.participantes ?? []).map((participante) =>
            participante.clienteId === clienteId
              ? { ...participante, consumoEstimado: 0, cuentaPagada: true, idVenta }
              : participante,
          ),
        };
    const cobro: CobroEnTransicion = {
      idVenta,
      tipoDocumento,
      ticket,
      clienteId,
      total,
      venceEn: Date.now() + retrasoHistorialSegundos * 1000,
    };
    setCobrosEnTransicion((actuales) => [
      ...actuales.filter((actual) => actual.idVenta !== idVenta),
      cobro,
    ]);
    setGrupoAbierto((actual) => actual
      ? {
          ...actual,
          items: actual.items.map((anterior) =>
            anterior.ticket.id === ticket.id
              ? { ...anterior, ticket, totalCobrar: ticket.total }
              : anterior,
          ),
        }
      : actual);
  }, [retrasoHistorialSegundos]);

  const cambiarDestinoUnidad = useCallback((key: string, clienteId: string) => {
    if (!grupoAbierto || guardandoAsignacion) return;
    if ((asignacionValores[key] ?? '') === clienteId) return;
    const valores = { ...asignacionValores, [key]: clienteId };
    setAsignacionValores(valores);
    setAsignacionModificada(true);
    void guardarAsignacion(valores, grupoAbierto);
  }, [grupoAbierto, guardandoAsignacion, asignacionValores, guardarAsignacion]);

  const abrirComprobanteVenta = useCallback((idVenta: number) => {
    const comprobante = historial.find((item) => item.idVenta === idVenta);
    const transicion = cobrosEnTransicion.find((item) => item.idVenta === idVenta);
    const tipoDocumento = comprobante?.tipoDocumento ?? transicion?.tipoDocumento;
    if (!tipoDocumento) {
      setFeedback({
        kind: 'error',
        title: 'No se encontró el comprobante',
        description: 'Actualiza el historial e inténtalo nuevamente.',
      });
      return;
    }
    setComprobanteAbierto({ idVenta, tipoDocumento });
  }, [cobrosEnTransicion, historial]);

  const renderUnidad = (unidad: UnidadConsumo, ticket: Ticket, bloquearAsignacion = false) => {
    const puedeArrastrar = !guardandoAsignacion &&
      !bloquearAsignacion &&
      !unidad.cantidadNoEntera &&
      !ticket.facturado?.includes('S');
    const estadoTexto = unidad.estadoPreparacion === 'L'
      ? 'Listo'
      : unidad.estadoPreparacion === 'A'
        ? 'Anulado'
        : 'En cocina';
    const estadoColor = unidad.estadoPreparacion === 'L'
      ? { color: '#166534', background: '#dcfce7' }
      : unidad.estadoPreparacion === 'A'
        ? { color: '#475569', background: '#e2e8f0' }
        : { color: '#92400e', background: '#fef3c7' };
    return (
      <div
        key={unidad.key}
        draggable={puedeArrastrar}
        onDragStart={(event) => {
          if (!puedeArrastrar) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.setData('text/plain', unidad.key);
          event.dataTransfer.effectAllowed = 'move';
        }}
        style={{
          display: 'grid',
          gap: 5,
          minWidth: 150,
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: 8,
          background: 'var(--surface, #fff)',
          cursor: puedeArrastrar ? 'grab' : 'default',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>
            {unidad.etiqueta} · {fmtPEN(unidad.importe)}
          </span>
          <span
            aria-label={`Estado: ${estadoTexto}`}
            style={{
              flexShrink: 0,
              borderRadius: 999,
              padding: '2px 7px',
              fontSize: 10,
              fontWeight: 700,
              ...estadoColor,
            }}
          >
            {estadoTexto}
          </span>
        </div>
        {unidad.cantidadNoEntera && (
          <small style={{ color: '#b45309' }}>Cantidad fraccionada: no se puede repartir por unidad.</small>
        )}
      </div>
    );
  };

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHero
        titleId="caja-hero-title"
        eyebrow="Operación y control de efectivo"
        title="Caja, clara y bajo control."
        description="Administra tu turno, cobra las cuentas solicitadas y entrega el arqueo para validación."
        actions={(
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="y-btn line" onClick={() => setConfiguracionAbierta(true)}>
              Tiempo al historial · {retrasoHistorialSegundos}s
            </button>
            <button className="y-btn line" onClick={() => { void cargar(); void cargarHistorial(); void cargarPendientesDelivery(); }}>
              Actualizar información
            </button>
          </div>
        )}
      />
      {error && <ErrorBox msg={error} retry={cargar} />}
      {pendientes === null && !error && <Loading text="Cargando caja..." />}
      {pendientes && maestros && !error && (
        <>
          <section className="y-section" aria-label="Control y resumen de caja">
            <div className="y-section-header">
              <span className="y-section-eyebrow">Operación</span>
              <h2 className="y-section-title">Control del turno</h2>
            </div>
            <div className="card" style={{ padding: 20, border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'end', gap: 14, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 220 }}>
                  <label htmlFor="caja-turno-select" style={{ display: 'block', marginBottom: 6, fontSize: 13, color: 'var(--text-muted)' }}>Caja seleccionada</label>
                  <select id="caja-turno-select" className="select" value={cajaTurno} onChange={(e) => setCajaTurno(Number(e.target.value))} style={{ width: '100%' }}>
                    {maestros.cajas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} · {c.aperturada === 'S' ? 'ABIERTA' : 'CERRADA'}
                      </option>
                    ))}
                  </select>
                </div>
                {!cajaSel ? (
                  <span className="caja-muted">No hay cajas activas configuradas.</span>
                ) : cajaSel.aperturada !== 'S' ? (
                  <>
                    <span className="ys-status" style={{ color: 'var(--text-muted)', background: '#f3f4f6', padding: '8px 12px', borderRadius: 8 }}>
                      <i /> Turno cerrado
                    </span>
                    {permisos.some((permiso) => ['CAJ_APERTURAR', 'CAJA_APERTURA'].includes(permiso)) && (
                      <button className="btn btn-gold" onClick={() => setAperturaAbierta(true)}>Aperturar turno</button>
                    )}
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <span className="ys-status" style={{ color: '#166534', background: '#dcfce7', padding: '8px 12px', borderRadius: 8 }}>
                        <i /> Turno abierto
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {permisos.includes('CAJ_EGRESO') && (
                        <button className="btn btn-ghost" onClick={() => setMovimientoAbierto(true)}>Registrar movimiento</button>
                      )}
                      {puedeCerrar && cajaSel.turnoId && (
                        <button
                          className="btn btn-primary"
                          style={{ background: '#A61E22', borderColor: '#A61E22', color: '#fff' }}
                          onClick={() => {
                            if (pendientes === null) {
                              setFeedback({
                                kind: 'warning',
                                title: 'No se puede verificar el cierre',
                                description: 'No se pudo cargar la lista de pedidos por cobrar. Actualiza Caja e inténtalo nuevamente.',
                              });
                              return;
                            }
                            if (pendientes.length > 0) {
                              setFeedback({
                                kind: 'warning',
                                title: 'No se puede realizar el arqueo',
                                description: `Hay ${pendientes.length} pedido(s) esperando cobro (${fmtPEN(totalPendienteCobro)}). Cóbralos todos antes de solicitar el cierre.`,
                              });
                              return;
                            }
                            setArqueoAbierto(true);
                          }}
                        >
                          Cerrar Caja
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {cajaSel && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 14 }}>
                {cajaSel.turnoId !== null && cajaSel.montoSistema !== null && (
                <article className="card" style={{ padding: 16, border: '1px solid var(--border)' }}>
                  <span className="y-section-eyebrow">Saldo teórico</span>
                  <strong style={{ display: 'block', marginTop: 6, fontSize: 24 }}>{fmtPEN(cajaSel.montoSistema)}</strong>
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Importe que el sistema espera en esta caja</span>
                </article>
                )}
                <article className="card" style={{ padding: 16, border: '1px solid var(--border)' }}>
                  <span className="y-section-eyebrow">Saldo por medio de pago</span>
                  {netosPorMedioVisibles.length ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 }}>
                      {netosPorMedioVisibles.map((saldo) => (
                        <span
                          key={saldo.medio}
                          title={`${saldo.medio}: ${fmtPEN(saldo.total)}`}
                          aria-label={`${saldo.medio}: ${fmtPEN(saldo.total)}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px', background: 'var(--surface-subtle, #f5f5f5)', borderRadius: 6, fontSize: 12 }}
                        >
                          <CajaMetodoIcono metodo={{ nombre: saldo.medio }} />
                          <b>{fmtPEN(saldo.total)}</b>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)', fontSize: 12 }}>Sin saldos disponibles por medio de pago</span>
                  )}
                </article>
              </div>
            )}
          </section>
          {puedeVerRendiciones && (
            <section className="y-section" aria-label="Delivery con efectivo pendiente de entrega a Caja">
              <div className="y-section-header">
                <span className="y-section-eyebrow">Delivery · efectivo</span>
                <h2 className="y-section-title">Pendiente de entrega a Caja</h2>
              </div>
              {errorPendientesDelivery ? (
                <ErrorBox msg={errorPendientesDelivery} retry={() => void cargarPendientesDelivery()} />
              ) : pendientesDeliveryRendicion === null ? (
                <Loading text="Cargando delivery pendientes..." />
              ) : pendientesDeliveryRendicion.length === 0 ? (
                <div className="card" style={{ padding: 18, border: '1px solid var(--border)' }}>
                  <p style={{ margin: 0, color: 'var(--text-muted)' }}>No hay cobros en efectivo de delivery pendientes de entrega.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                  {pendientesDeliveryRendicion.map((pedido) => (
                    <article
                      key={pedido.idPedidoDelivery}
                      className="card"
                      style={{
                        padding: 16,
                        border: '1px solid #f59e0b',
                        borderLeft: '5px solid #f59e0b',
                        background: '#fff7ed',
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
                        <div style={{ display: 'grid', gap: 3 }}>
                          <strong>Pedido #{pedido.pedidoId}</strong>
                          <small style={{ color: '#9a3412' }}>Efectivo por entregar</small>
                        </div>
                        <strong>{fmtPEN(pedido.total)}</strong>
                      </div>
                      <span style={{ fontSize: 13 }}>{pedido.cliente}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Repartidor: {pedido.repartidor}</span>
                      <span style={{ color: '#9a3412', fontSize: 12, fontWeight: 600 }}>
                        {pedido.metodoPago} · pendiente de entrega a Caja
                      </span>
                      {puedeRegistrarRendicion && (
                        <button
                          type="button"
                          className="btn btn-gold"
                          disabled={cajaSel?.aperturada !== 'S' || recibiendoPedidoDeliveryId !== null}
                          title={cajaSel?.aperturada === 'S' ? undefined : 'Apertura una caja para registrar la rendición.'}
                          onClick={() => setRendicionConfirmacion(pedido)}
                        >
                          Recibir {fmtPEN(pedido.total)}
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
          <section className="y-section" aria-label="Pedidos pendientes de cobro">
            <div className="y-section-header">
              <span className="y-section-eyebrow">Cobros</span>
              <h2 className="y-section-title">Pedidos pendientes</h2>
            </div>
            {gruposPendientes.length === 0 ? (
              <div className="card" style={{ padding: 40, textAlign: 'center', border: '1px solid var(--border)' }}>
                <Ico n="ok" size={44} />
                <h3 style={{ margin: '10px 0 6px', color: 'var(--text)' }}>Todo en orden</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: 0 }}>No hay pedidos pendientes de cobro.</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
                {gruposPendientes.map((grupo) => {
                  const primerItem = grupo.items[0];
                  if (!primerItem) return null;
                  const totalMesa = grupo.items.reduce((total, item) =>
                    total + (grupo.enTransicion
                      ? item.totalCobrar
                      : item.ticket.modoPagoMesa === 'POR_CONSUMO'
                      ? (item.ticket.participantes ?? []).reduce(
                          (suma, participante) => suma + participante.consumoEstimado,
                          0,
                        )
                      : item.totalCobrar), 0);
                  return (
                    <div key={grupo.key} className="ys-ticket card" style={{ border: '1px solid var(--border)', padding: 16, borderRadius: 10, background: '#fff', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Ico n="receipt" size={16} />
                          <b style={{ fontSize: 15 }}>
                            {grupo.mesaId == null
                              ? `Pedido ${primerItem.ticket.numero}`
                              : `Mesa ${primerItem.ticket.mesaNumero ?? grupo.mesaId}`}
                          </b>
                        </div>
                        <b style={{ fontSize: 13 }}>{fmtPEN(totalMesa)}</b>
                      </div>
                      <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
                        {grupo.items.length} comanda(s) · {grupo.enTransicion
                          ? `se archivará en ${Math.max(0, Math.ceil((Math.min(...cobrosEnTransicion.filter((cobro) => grupo.items.some((item) => item.ticket.id === cobro.ticket.id)).map((cobro) => cobro.venceEn)) - ahora) / 1000))} s`
                          : 'Revisa integrantes, asigna platos y cobra desde el detalle.'}
                      </p>
                      <button
                        className={grupo.enTransicion ? 'btn btn-ghost' : 'btn btn-gold'}
                        onClick={() => abrirDetalle(grupo)}
                        style={{ width: '100%', padding: 10, fontWeight: 600, fontSize: 14 }}
                      >
                        Ver
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          <section className="y-section" aria-label="Historial de cobros del día">
            <div className="y-section-header">
              <span className="y-section-eyebrow">Comprobantes</span>
              <h2 className="y-section-title">Historial de hoy · {hoyISO}</h2>
            </div>
            {errorHistorial ? (
              <ErrorBox msg={errorHistorial} retry={() => void cargarHistorial()} />
            ) : historialVisible.length === 0 ? (
              <div className="card" style={{ padding: 24, textAlign: 'center', border: '1px solid var(--border)' }}>
                <p style={{ color: 'var(--text-muted)', margin: 0 }}>Todavía no hay comprobantes en el historial de hoy.</p>
              </div>
            ) : (
              <div className="card" style={{ overflowX: 'auto', border: '1px solid var(--border)' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 920 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', background: 'var(--surface-subtle, #f5f5f5)' }}>
                      <th style={{ padding: 12 }}>Hora</th>
                      <th style={{ padding: 12 }}>Comprobante</th>
                      <th style={{ padding: 12 }}>Cliente</th>
                      <th style={{ padding: 12 }}>Tipo</th>
                      <th style={{ padding: 12 }}>Origen / pago</th>
                      <th style={{ padding: 12 }}>Rendición</th>
                      <th style={{ padding: 12, textAlign: 'right' }}>Total</th>
                      <th style={{ padding: 12 }}>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historialVisible.map((comprobante) => (
                      <tr key={comprobante.idVenta} style={{ borderTop: '1px solid var(--border)' }}>
                        <td style={{ padding: 12 }}>{new Date(Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(comprobante.fecha) ? comprobante.fecha : `${comprobante.fecha}Z`)).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' })}</td>
                        <td style={{ padding: 12 }}>{comprobante.serie}-{comprobante.numero}</td>
                        <td style={{ padding: 12 }}>{comprobante.clienteNombre || 'Cliente varios'}</td>
                        <td style={{ padding: 12 }}>{comprobante.tipoDocumento === '01' ? 'Factura' : 'Boleta'}{comprobante.anulada ? ' · Anulada' : ''}</td>
                        <td style={{ padding: 12 }}>
                          {comprobante.esDelivery
                            ? `Delivery · ${comprobante.metodoPago || 'Pago registrado'} · Pagado`
                            : '—'}
                        </td>
                        <td style={{ padding: 12 }}>
                          {comprobante.estadoRendicion === 'P' ? 'Pendiente de entrega'
                            : comprobante.estadoRendicion === 'R' ? 'Entregado a Caja'
                              : comprobante.estadoRendicion === 'O' ? 'Diferencia por revisar'
                                : comprobante.estadoRendicion === 'V' ? 'Rendición validada'
                                  : comprobante.estadoRendicion === 'N' ? 'Marcado no rendido'
                                    : comprobante.esDelivery ? 'No aplica' : '—'}
                        </td>
                        <td style={{ padding: 12, textAlign: 'right' }}>{fmtPEN(comprobante.total)}</td>
                        <td style={{ padding: 12 }}>
                          <button
                            className="btn btn-ghost"
                            onClick={() => setComprobanteAbierto({ idVenta: comprobante.idVenta, tipoDocumento: comprobante.tipoDocumento })}
                          >
                            Ver
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {aperturaAbierta && cajaSel && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setAperturaAbierta(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="apertura-modal-title"
            style={{ width: 'min(480px, 100%)', padding: 22 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="apertura-modal-title" style={{ margin: '0 0 16px' }}>Aperturar turno · {cajaSel.nombre}</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void aperturar();
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <label style={{ display: 'grid', gap: 6, color: 'var(--text-muted)', fontSize: 13 }}>
                Monto inicial
                <NumericInput
                  className="input"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  value={montoInicial}
                  onChange={(event) => setMontoInicial(event.target.value)}
                />
              </label>
              <label style={{ display: 'grid', gap: 6, color: 'var(--text-muted)', fontSize: 13 }}>
                Observación (opcional)
                <input
                  className="input"
                  maxLength={200}
                  value={observacionApertura}
                  onChange={(event) => setObservacionApertura(event.target.value)}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'end', gap: 8, marginTop: 4 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setAperturaAbierta(false)}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-gold"
                  disabled={aperturando || montoInicial === '' || !Number.isFinite(Number(montoInicial)) || Number(montoInicial) < 0}
                >
                  {aperturando ? 'Aperturando…' : 'Aperturar turno'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {rendicionConfirmacion && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 90, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.5)' }}
          onClick={() => {
            if (recibiendoPedidoDeliveryId === null) setRendicionConfirmacion(null);
          }}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rendicion-delivery-confirm-title"
            style={{ width: 'min(460px, 100%)', padding: 24 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="rendicion-delivery-confirm-title" style={{ margin: 0, color: 'var(--primary)' }}>
              Confirmar recepción de efectivo
            </h2>
            <p style={{ margin: '10px 0 16px', color: 'var(--text-muted)' }}>
              Confirma el total que recibes del repartidor para este pedido.
            </p>
            <dl style={{ display: 'grid', gap: 10, margin: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <dt>Repartidor</dt><dd style={{ margin: 0, fontWeight: 600 }}>{rendicionConfirmacion.repartidor}</dd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <dt>Pedido</dt><dd style={{ margin: 0, fontWeight: 600 }}>#{rendicionConfirmacion.pedidoId}</dd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <dt>Cliente</dt><dd style={{ margin: 0, fontWeight: 600 }}>{rendicionConfirmacion.cliente}</dd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                <dt>Total a recibir</dt><dd style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{fmtPEN(rendicionConfirmacion.total)}</dd>
              </div>
            </dl>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 22 }}>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={recibiendoPedidoDeliveryId !== null}
                onClick={() => setRendicionConfirmacion(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-gold"
                disabled={cajaSel?.aperturada !== 'S' || recibiendoPedidoDeliveryId !== null}
                onClick={() => void recibirRendicionDelivery(rendicionConfirmacion)}
              >
                {recibiendoPedidoDeliveryId === rendicionConfirmacion.idPedidoDelivery
                  ? 'Recibiendo…'
                  : 'Confirmar recepción'}
              </button>
            </div>
          </section>
        </div>
      )}
      {movimientoAbierto && cajaSel && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setMovimientoAbierto(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="movimiento-modal-title"
            style={{ width: 'min(760px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h2 id="movimiento-modal-title" style={{ margin: 0 }}>
                {`Movimiento · ${cajaSel.nombre}`}
              </h2>
              <button
                className="btn btn-ghost"
                onClick={() => setMovimientoAbierto(false)}
              >
                Cerrar
              </button>
            </div>
            <CajaMovimientoForm
              cajaId={cajaSel.id}
              cajaNombre={cajaSel.nombre}
              turnoId={cajaSel.turnoId}
              conceptos={maestros?.conceptos ?? []}
              metodos={maestros?.metodosPago ?? []}
              onRendicionActualizada={() => {
                void cargarPendientesDelivery();
                void cargarHistorial();
              }}
              onRegistrado={async () => {
                setMensaje('Movimiento de caja registrado.');
                await cargar();
                setMovimientoAbierto(false);
              }}
            />
          </section>
        </div>
      )}
      {arqueoAbierto && cajaSel?.turnoId && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setArqueoAbierto(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="arqueo-modal-title"
            style={{ width: 'min(720px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
              <h2 id="arqueo-modal-title" style={{ margin: 0 }}>Arqueo · {cajaSel.nombre}</h2>
              <button className="btn btn-ghost" onClick={() => setArqueoAbierto(false)}>Cerrar</button>
            </div>
            <CajaArqueo
              cajaId={cajaSel.id}
              aperturaId={cajaSel.turnoId}
              cajaNombre={cajaSel.nombre}
              onBlocked={(codigo) => {
                setArqueoAbierto(false);
                setFeedback({
                  kind: 'warning',
                  title: 'No se puede solicitar el cierre',
                  description: mensajeCaja(codigo),
                });
              }}
              onHecho={async (msg) => {
                setMensaje(msg);
                await cargar();
                setArqueoAbierto(false);
              }}
            />
          </section>
        </div>
      )}
      {seleccion && maestros && cajaSel && (
        <CobroModal
          key={seleccion.key}
          item={seleccion}
          caja={cajaSel}
          metodos={maestros.metodosPago}
          onClose={() => {
            setSeleccion(null);
            setMensaje(null);
          }}
          onCobrar={async (payload) => {
            const hayCajaAbierta = maestros.cajas.some(
              (caja) => caja.turnoId !== null,
            );
            if (!hayCajaAbierta) {
              setSeleccion(null);
              setFeedback({
                kind: 'error',
                title: 'No se puede registrar el pago',
                description: 'No hay ninguna caja abierta. Abre un turno de Caja antes de cobrar.',
              });
              return;
            }

            if (seleccion.participante) {
              const participante = seleccion.participante;
              const pagos = payload.pagos.map((pago) => ({
                metodoPagoId: pago.metodoPagoId,
                monto: pago.monto,
                montoRecibido: pago.montoRecibido,
                referencia: pago.referencia,
                banco: pago.banco,
              }));
              try {
                const resultado = await registrarCobroParticipante({
                  pedidoId: seleccion.ticket.id,
                  clienteId: participante.clienteId,
                  cajaId: payload.cajaId,
                  tipoDocumento: payload.tipoDocumento as '03' | '01',
                  participanteNombre: participante.nombre,
                  empresa: payload.empresa
                    ? {
                        ruc: payload.empresa.ruc,
                        razonSocial: payload.empresa.razonSocial,
                        direccionFiscal: payload.empresa.direccion,
                      }
                    : undefined,
                  pagos,
                });
                setMensaje(`${payload.tipoDocumento === '01' ? 'Factura' : 'Boleta'} ${resultado.serie}-${resultado.numero} emitida (${participante.nombre})`);
                toast({
                  title: 'Cobro registrado',
                  description: `${payload.tipoDocumento === '01' ? 'Factura' : 'Boleta'} ${resultado.serie}-${resultado.numero} emitida para ${participante.nombre}.`,
                  variant: 'success',
                });
                registrarCobroEnTransicion(
                  seleccion,
                  resultado.idVenta,
                  payload.tipoDocumento,
                  resultado.total,
                  resultado.mesaLiquidada,
                );
                setSeleccion(null);
                setComprobanteAbierto({ idVenta: resultado.idVenta, tipoDocumento: payload.tipoDocumento });
                await cargar();
                await cargarHistorial();
                return;
              } catch (error) {
                const detalleError = error instanceof Error ? mensajeCaja(error.message) : 'Error desconocido';
                setSeleccion(null);
                setFeedback({
                  kind: 'error',
                  title: 'No se pudo registrar el cobro',
                  description: `${participante.nombre}: ${detalleError}`,
                });
                await cargar();
                return;
              }
            }

            const res = await registrarCobro(payload);
            setMensaje(`Comprobante ${res.serie}-${res.numero} emitido`);
            toast({ title: 'Pago registrado', description: `Comprobante ${res.serie}-${res.numero} emitido por S/ ${payload.pagos.reduce((s, p) => s + p.monto, 0).toFixed(2)}`, variant: 'success' });
            registrarCobroEnTransicion(
              seleccion,
              res.idVenta,
              payload.tipoDocumento,
              payload.pagos.reduce((sum, pago) => sum + pago.monto, 0),
              false,
            );
            setSeleccion(null);
            setComprobanteAbierto({ idVenta: res.idVenta, tipoDocumento: payload.tipoDocumento });
            await cargar();
            await cargarHistorial();
          }}
        />
      )}
      {configuracionAbierta && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setConfiguracionAbierta(false)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="caja-config-historial-title"
            onClick={(event) => event.stopPropagation()}
            style={{ width: 'min(380px, 100%)', padding: 22 }}
          >
            <h2 id="caja-config-historial-title" style={{ margin: '0 0 16px' }}>Configurar tiempo al historial</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                guardarRetrasoHistorial();
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <label style={{ display: 'grid', gap: 6, color: 'var(--text-muted)', fontSize: 13 }}>
                Segundos antes de mover el cobro
                <NumericInput
                  className="input"
                  min={RETRASO_HISTORIAL_MIN_SEGUNDOS}
                  max={RETRASO_HISTORIAL_MAX_SEGUNDOS}
                  step={1}
                  required
                  value={retrasoHistorialDraft}
                  onChange={(event) => setRetrasoHistorialDraft(event.target.value)}
                />
              </label>
              {errorConfiguracion && <p role="alert" style={{ margin: 0, color: '#b91c1c' }}>{errorConfiguracion}</p>}
              <div style={{ display: 'flex', justifyContent: 'end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setConfiguracionAbierta(false)}>Cancelar</button>
                <button type="submit" className="btn btn-gold">Guardar</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {grupoAbierto && (
        <div
          className="ys-veil caja-cobro-veil"
          style={{ zIndex: 60 }}
          onClick={() => {
            if (!guardandoAsignacion && !seleccion) setGrupoAbierto(null);
          }}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="caja-detalle-grupo-title"
            onClick={(event) => event.stopPropagation()}
            style={{ width: 'min(1160px, 100%)', maxHeight: '92vh', overflow: 'auto', padding: 22 }}
          >
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12, marginBottom: 12 }}>
              <div>
                <h2 id="caja-detalle-grupo-title" style={{ margin: '0 0 4px' }}>
                  {grupoAbierto.mesaId == null
                    ? `Pedido ${grupoAbierto.items[0]?.ticket.numero ?? ''}`
                    : `Mesa ${grupoAbierto.items[0]?.ticket.mesaNumero ?? grupoAbierto.mesaId}`}
                </h2>
                <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                  {grupoAbierto.items.length} comanda(s) · arrastra cada plato a la tarjeta del integrante para guardarlo automáticamente.
                </span>
              </div>
              <button className="btn btn-ghost" onClick={() => setGrupoAbierto(null)}>Cerrar</button>
            </header>

            <div style={{ display: 'grid', gap: 18 }}>
              {grupoAbierto.items.map(({ ticket }) => {
                const unidades = unidadesTicket(ticket);
                const participantes = (ticket.participantes ?? []).filter(
                  (participante) => participante.presente !== false || participante.cuentaPagada,
                );
                const cuentaSolicitadaConConsumo = participantes.some((participante) =>
                  participante.cuentaSolicitada &&
                  unidades.some((unidad) => asignacionValores[unidad.key] === String(participante.clienteId)),
                );
                const participantesPorFinalizar = participantes.filter(
                  (participante) =>
                    participante.presente !== false &&
                    !participante.cuentaPagada &&
                    !participante.pedidoFinalizado &&
                    participante.consumoEstimado > 0,
                );
                const todosLosPlatosListos = unidades.length > 0 &&
                  unidades.every((unidad) => unidad.estadoPreparacion === 'L');
                const itemGeneral: CobroPendienteItem = {
                  key: String(ticket.id),
                  ticket,
                  participante: null,
                  totalCobrar: ticket.total,
                  detallesSinCombo: ticket.detalles.filter((detalle) => !detalle.pedidoComboId),
                  combos: ticket.combos ?? [],
                };
                return (
                  <section key={ticket.id} style={{ display: 'grid', gap: 12, padding: 14, border: '1px solid var(--border)', borderRadius: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{ticket.numero}</strong>
                        <span style={{ marginLeft: 8, color: 'var(--text-muted)', fontSize: 13 }}>
                          {ticket.estado} · {fmtPEN(ticket.total)}
                        </span>
                      </div>
                      {ticket.modoPagoMesa === 'POR_CONSUMO' && participantesPorFinalizar.length > 0 && (
                        <button
                          className="btn btn-ghost"
                          disabled={
                            !cajaSel || cajaSel.aperturada !== 'S' ||
                            asignacionModificada || guardandoAsignacion
                          }
                          title={!todosLosPlatosListos
                            ? 'Todos los platos del pedido deben estar listos antes de terminar a todos.'
                            : undefined}
                          onClick={() => void finalizarParticipantes(ticket)}
                        >
                          Cerrar todos los pedidos
                        </button>
                      )}
                    </div>

                    {ticket.modoPagoMesa === 'POR_CONSUMO' ? (
                      <>
                        <p aria-live="polite" style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>
                          {guardandoAsignacion
                            ? 'Guardando el reparto. Espera a que termine para mover otro consumo.'
                            : cuentaSolicitadaConConsumo
                              ? 'No se puede modificar el reparto: una cuenta con consumo ya fue solicitada para cobro.'
                            : 'Si una línea tiene varias unidades y aún no está lista, se mueve completa para conservar las reservas de cocina. Cuando esté lista, podrás repartir cada unidad por separado.'}
                        </p>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(225px, 1fr))', gap: 10 }}>
                          <div
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={(event) => {
                              event.preventDefault();
                              if (cuentaSolicitadaConConsumo) return;
                              const key = event.dataTransfer.getData('text/plain');
                              if (key.startsWith(`${ticket.id}:`)) cambiarDestinoUnidad(key, '');
                            }}
                            style={{ minHeight: 140, padding: 10, border: '1px dashed var(--border)', borderRadius: 10, background: 'var(--surface-subtle, #f8fafc)' }}
                          >
                            <strong style={{ display: 'block', marginBottom: 8 }}>Sin asignar</strong>
                            <div style={{ display: 'grid', gap: 7 }}>
                              {unidades.filter((unidad) => !asignacionValores[unidad.key]).map((unidad) => renderUnidad(unidad, ticket, cuentaSolicitadaConConsumo))}
                              {!unidades.some((unidad) => !asignacionValores[unidad.key]) && (
                                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Todo está asignado.</span>
                              )}
                            </div>
                          </div>
                          {participantes.map((participante) => {
                            const cobroReciente = cobrosEnTransicion.find(
                              (cobro) => cobro.ticket.id === ticket.id && cobro.clienteId === participante.clienteId,
                            );
                            if (participante.cuentaPagada && (!cobroReciente || cobroReciente.venceEn <= ahora)) return null;
                            const asignadas = unidades.filter(
                              (unidad) => Number(asignacionValores[unidad.key]) === participante.clienteId,
                            );
                            const detallesIds = new Set(asignadas.filter((unidad) => unidad.tipo === 'd').map((unidad) => unidad.id));
                            const combosIds = new Set(asignadas.filter((unidad) => unidad.tipo === 'c').map((unidad) => unidad.id));
                            const detallesParticipante = ticket.detalles.filter(
                              (detalle) => detallesIds.has(detalle.id) && !detalle.pedidoComboId,
                            );
                            const combosParticipante = (ticket.combos ?? []).filter((combo) => combosIds.has(combo.id));
                            const totalAsignado = detallesParticipante.reduce((total, detalle) => total + detalle.subTotal, 0) +
                              combosParticipante.reduce((total, combo) => total + combo.subTotal, 0);
                            const listoParaCobrar = asignadas.length > 0 &&
                              asignadas.every((unidad) => unidad.estadoPreparacion === 'L');
                            const platosPendientes = asignadas.filter((unidad) => unidad.estadoPreparacion !== 'L');
                            const puedeCobrarParticipante = Boolean(
                              cajaSel &&
                              cajaSel.aperturada === 'S' &&
                              !asignacionModificada &&
                              !guardandoAsignacion &&
                              listoParaCobrar &&
                              participante.pedidoFinalizado &&
                              totalAsignado > 0,
                            );
                            const itemParticipante: CobroPendienteItem = {
                              key: `${ticket.id}-${participante.clienteId}`,
                              ticket,
                              participante,
                              totalCobrar: totalAsignado,
                              detallesSinCombo: detallesParticipante,
                              combos: combosParticipante,
                            };
                            return (
                              <article
                                key={participante.clienteId}
                                onDragOver={(event) => event.preventDefault()}
                                onDrop={(event) => {
                                  event.preventDefault();
                                  if (cuentaSolicitadaConConsumo) return;
                                  const key = event.dataTransfer.getData('text/plain');
                                  if (key.startsWith(`${ticket.id}:`)) cambiarDestinoUnidad(key, String(participante.clienteId));
                                }}
                                style={{ minHeight: 140, padding: 10, border: '1px solid var(--border)', borderRadius: 10, background: '#fff' }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start', marginBottom: 8 }}>
                                  <div>
                                    <strong>{participante.nombre}</strong>
                                    <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                                      {participante.presente !== false && participante.consumoEstimado <= 0
                                        ? 'Presente en la mesa · sin consumo'
                                        : participante.pedidoFinalizado
                                          ? 'Pedido finalizado'
                                          : 'Pedido abierto'} · {fmtPEN(totalAsignado)}
                                    </div>
                                  </div>
                                  {!participante.pedidoFinalizado &&
                                    participante.presente !== false &&
                                    !participante.cuentaPagada &&
                                    participante.consumoEstimado > 0 && (
                                    <button
                                      className="btn btn-ghost"
                                      disabled={
                                        !cajaSel || cajaSel.aperturada !== 'S' ||
                                        asignacionModificada || guardandoAsignacion
                                      }
                                      title={platosPendientes.length > 0
                                        ? 'Todos los platos de esta persona deben estar listos.'
                                        : undefined}
                                      onClick={() => void finalizarParticipantes(ticket, participante.clienteId)}
                                      style={{ padding: '5px 8px', fontSize: 11 }}
                                    >
                                      Cerrar pedido
                                    </button>
                                  )}
                                </div>
                                {participante.cuentaPagada && participante.idVenta ? (
                                  <div style={{ display: 'grid', gap: 8 }}>
                                    <span style={{ color: '#166534', fontWeight: 600, fontSize: 13 }}>Cobro registrado · pasa al historial en {Math.max(0, Math.ceil(((cobroReciente?.venceEn ?? ahora) - ahora) / 1000))} s</span>
                                    <button className="btn btn-ghost" onClick={() => abrirComprobanteVenta(participante.idVenta!)}>
                                      Ver comprobante
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    {participante.presente !== false && participante.consumoEstimado <= 0 ? (
                                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                                        No tiene importe que cobrar.
                                      </span>
                                    ) : (
                                      <div style={{ display: 'grid', gap: 7, minHeight: 54 }}>
                                        {asignadas.map((unidad) => (
                                          renderUnidad(unidad, ticket, cuentaSolicitadaConConsumo)
                                        ))}
                                        {asignadas.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Suelta aquí los platos de este integrante.</span>}
                                      </div>
                                    )}
                                    {totalAsignado > 0 && (
                                      <button
                                        className="btn btn-gold"
                                        disabled={
                                          !cajaSel || cajaSel.aperturada !== 'S' ||
                                          asignacionModificada || guardandoAsignacion
                                        }
                                        onClick={() => {
                                          if (!listoParaCobrar) {
                                            setFeedback({
                                              kind: 'warning',
                                              title: 'No se puede cobrar todavía',
                                              description: platosPendientes.length > 0
                                                ? `Debes terminar el pedido y esperar a que estén listos todos sus platos. Pendientes: ${platosPendientes.map((unidad) => unidad.etiqueta).join(', ')}.`
                                                : 'Asigna los platos a esta persona antes de cobrar.',
                                            });
                                            return;
                                          }
                                          if (!participante.pedidoFinalizado) {
                                            setFeedback({
                                              kind: 'warning',
                                              title: 'Pedido sin terminar',
                                              description: `Debes terminar el pedido de ${participante.nombre} antes de cobrar.`,
                                            });
                                            return;
                                          }
                                          setSeleccion(itemParticipante);
                                        }}
                                        style={{
                                          width: '100%',
                                          marginTop: 10,
                                          opacity: puedeCobrarParticipante ? 1 : 0.58,
                                          cursor: 'pointer',
                                        }}
                                        aria-disabled={!puedeCobrarParticipante}
                                        title={!listoParaCobrar
                                          ? 'Todos los platos deben estar listos.'
                                          : !participante.pedidoFinalizado
                                            ? 'Primero debes terminar el pedido.'
                                            : undefined}
                                      >
                                        {`Cobrar cuenta · ${fmtPEN(totalAsignado)}`}
                                      </button>
                                    )}
                                  </>
                                )}
                              </article>
                            );
                          })}
                        </div>
                        {guardandoAsignacion && (
                          <p role="status" style={{ margin: 0, textAlign: 'right', color: 'var(--text-muted)', fontSize: 12 }}>
                            Guardando asignación…
                          </p>
                        )}
                      </>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                        <span>{itemGeneral.detallesSinCombo.length + itemGeneral.combos.length} ítems · {fmtPEN(itemGeneral.totalCobrar)}</span>
                        <button
                          className="btn btn-gold"
                          disabled={!cajaSel || cajaSel.aperturada !== 'S' || grupoAbierto.enTransicion}
                          onClick={() => setSeleccion(itemGeneral)}
                        >
                          Cobrar {fmtPEN(itemGeneral.totalCobrar)}
                        </button>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </section>
        </div>
      )}
      {comprobanteAbierto && (
        comprobanteAbierto.tipoDocumento === '01' ? (
          <ComprobanteFactura ventaId={comprobanteAbierto.idVenta} onClose={() => setComprobanteAbierto(null)} />
        ) : (
          <ComprobanteTicket ventaId={comprobanteAbierto.idVenta} onClose={() => setComprobanteAbierto(null)} />
        )
      )}
      {mensaje && !seleccion && (
        <p className="caja-feedback" role="status">{mensaje}</p>
      )}
      {feedback && (
        <StaffFeedbackModal feedback={feedback} onClose={() => setFeedback(null)} />
      )}
    </div>
  );
}

let nextPagoDraftKey = 1;

function CobroModal({
  item,
  caja,
  metodos,
  onClose,
  onCobrar,
}: {
  item: CobroPendienteItem;
  caja: CajaInfo;
  metodos: MetodoPagoInfo[];
  onClose: () => void;
  onCobrar: (payload: {
    pedidoId: number;
    cajaId: number;
    tipoDocumento: string;
    clienteId: number | null;
    empresa?: { razonSocial: string; direccion: string; ruc: string };
    pagos: {
      metodoPagoId: number;
      monto: number;
      montoRecibido: number | null;
      referencia: string;
      banco: string;
      clienteId: number | null;
    }[];
    aportes?: { clienteId: number; monto: number; referencia: string }[];
  }) => Promise<void>;
}) {
  const { ticket, participante, totalCobrar, detallesSinCombo, combos } = item;
  const metodosDisponibles = metodos;
  type Draft = {
    key: number;
    metodoPagoId: number;
    recibido: string;
    referencia: string;
    banco: string;
    clienteId: number | null;
  };
  const crearLinea = (clienteId: number | null): Draft => ({
    key: nextPagoDraftKey++,
    metodoPagoId: metodosDisponibles[0]?.id ?? 0,
    recibido: totalCobrar.toFixed(2),
    referencia: '',
    banco: '',
    clienteId,
  });
  const cajaId = caja.id;
  const [tipoDocumento, setTipoDocumento] = useState('03');
  const [rucEmpresa, setRucEmpresa] = useState('');
  const [factilizaLoading, setFactilizaLoading] = useState(false);
  const [factilizaError, setFactilizaError] = useState<string | null>(null);
  const [datosRuc, setDatosRuc] = useState<{ razonSocial: string; direccion: string | null; ruc: string } | null>(null);
  const [pagos, setPagos] = useState<Draft[]>(() => [
    crearLinea(participante?.clienteId ?? null),
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cajaCerrada = (caja.aperturada ?? 'N') === 'N';
  const cantidadItems = detallesSinCombo.length + combos.length;
  const cents = (value: string | number) => Math.round(Number(value) * 100);
  const pagosCalculados = pagos.map((pago) => ({ ...pago, montoAplicado: totalCobrar }));
  const totalPagos = pagosCalculados.reduce(
    (sum, pago) => sum + (Number.isFinite(pago.montoAplicado) ? cents(pago.montoAplicado) : 0),
    0,
  );
  const pagosCubrenTotal = totalPagos === cents(totalCobrar);
  const lineaInvalida = pagosCalculados.some((pago) => {
    const metodo = metodosDisponibles.find((itemMetodo) => itemMetodo.id === pago.metodoPagoId);
    const monto = pago.montoAplicado;
    if (!metodo || !Number.isFinite(monto) || monto <= 0) return true;
    if (metodo.afectaEfectivo && (!Number.isFinite(Number(pago.recibido)) || cents(pago.recibido) < cents(monto))) return true;
    if (metodo.requiereReferencia && !pago.referencia.trim()) return true;
    return metodo.nombre.toUpperCase().includes('TRANSF') && !pago.banco.trim();
  });

  const actualizarPago = (key: number, patch: Partial<Draft>) => {
    setPagos((actuales) => actuales.map((pago) => pago.key === key ? { ...pago, ...patch } : pago));
  };

  const cambiarMetodoPago = (pago: Draft, metodoNuevoId: number) => {
    const metodoNuevo = metodosDisponibles.find((itemMetodo) => itemMetodo.id === metodoNuevoId);
    const cambio: Partial<Draft> = { metodoPagoId: metodoNuevoId };
    if (metodoNuevo?.afectaEfectivo) cambio.recibido = totalCobrar.toFixed(2);
    actualizarPago(pago.key, cambio);
  };

  const consultarRucFactiliza = useCallback(async (ruc: string) => {
    if (!ruc || !/^\d{11}$/.test(ruc)) return;
    setFactilizaLoading(true);
    setFactilizaError(null);
    try {
      const res = await fetch(`${API_URL}/factiliza/ruc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${leerToken() ?? ''}`,
        },
        body: JSON.stringify({ ruc }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        const mensajes: Record<string, string> = {
          CREDENCIALES_INVALIDAS: 'Tu sesión de caja venció o ya no es válida. Cierra sesión e inicia nuevamente.',
          SESION_REVOCADA: 'Tu sesión de caja fue revocada. Inicia sesión nuevamente.',
          FORBIDDEN: 'Tu usuario no tiene permiso para consultar RUC. Solicita el permiso EMP_VER al administrador.',
          FACTILIZA_NOT_CONFIGURED: 'La consulta de RUC no está configurada en el servidor.',
          FACTILIZA_CREDENTIALS_INVALID: 'Factiliza rechazó las credenciales configuradas en el servidor.',
          FACTILIZA_RATE_LIMITED: 'Se alcanzó el límite de consultas de Factiliza. Intenta nuevamente más tarde.',
          FACTILIZA_TIMEOUT: 'La consulta a Factiliza tardó demasiado. Intenta nuevamente.',
          FACTILIZA_UNAVAILABLE: 'Factiliza no está disponible en este momento. Intenta nuevamente más tarde.',
          FACTILIZA_INVALID_RESPONSE: 'Factiliza respondió con datos inesperados. Intenta nuevamente más tarde.',
          DOCUMENT_NOT_FOUND: 'No se encontraron datos para el RUC ingresado.',
          RUC_INVALIDO: 'Ingresa un RUC válido de 11 dígitos.',
        };
        setFactilizaError(mensajes[body.error ?? ''] ?? 'No se pudo consultar el RUC. Intenta nuevamente.');
        return;
      }
      const data = await res.json();
      setDatosRuc({
        razonSocial: data.razonSocial,
        direccion: data.direccion ?? null,
        ruc,
      });
    } catch {
      setFactilizaError('No se pudo conectar con Factiliza');
    } finally {
      setFactilizaLoading(false);
    }
  }, []);

  const enviar = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (tipoDocumento === '01' && (!datosRuc || datosRuc.ruc !== rucEmpresa)) {
        throw new Error('FACTURA_CLIENTE_REQUERIDO');
      }
      if (tipoDocumento === '01' && (datosRuc?.direccion?.length ?? 0) > 150) {
        throw new Error('DIRECCION_EMPRESA_INVALIDA');
      }
      if (!pagosCubrenTotal) throw new Error('PAGOS_NO_CUBREN_TOTAL');
      if (lineaInvalida) throw new Error('PAGO_INCOMPLETO');
      await onCobrar({
        pedidoId: ticket.id,
        cajaId,
        tipoDocumento,
        clienteId: participante?.clienteId ?? null,
        empresa: tipoDocumento === '01' && datosRuc ? {
          razonSocial: datosRuc.razonSocial,
          direccion: datosRuc.direccion ?? '',
          ruc: datosRuc.ruc,
        } : undefined,
        pagos: pagosCalculados.map((pago) => {
          const metodo = metodosDisponibles.find((itemMetodo) => itemMetodo.id === pago.metodoPagoId);
          return {
            metodoPagoId: pago.metodoPagoId,
            monto: pago.montoAplicado,
            montoRecibido: metodo?.afectaEfectivo ? Number(pago.recibido) : null,
            referencia: pago.referencia.trim(),
            banco: pago.banco.trim(),
            clienteId: pago.clienteId,
          };
        }),
      });
    } catch (e) {
      setError(e instanceof Error ? mensajeCaja(e.message) : 'No se pudo registrar el cobro');
    } finally {
      setBusy(false);
    }
  }, [onCobrar, ticket, participante, cajaId, tipoDocumento, rucEmpresa, datosRuc, pagosCalculados, metodosDisponibles, pagosCubrenTotal, lineaInvalida]);

  useEffect(() => {
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [busy, onClose]);

  return (
    <div
      className="ys-veil caja-cobro-veil"
      onClick={onClose}
    >
      <div
        className="card caja-cobro-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cobro-modal-title"
      >
        <header className="caja-cobro-header">
          <div className="caja-cobro-heading">
            <span className="caja-cobro-eyebrow">Registro de cobro</span>
            <h2 id="cobro-modal-title">Cobrar {ticket.numero}</h2>
            <div className="caja-cobro-meta">
              <span>{ticket.mesaId ? `Mesa ${ticket.mesaId}` : 'Delivery'}</span>
              <span>{cantidadItems} {cantidadItems === 1 ? 'ítem' : 'ítems'}</span>
              {participante && <span>{participante.nombre}</span>}
              <span>{caja.nombre}</span>
            </div>
          </div>
          <div className="caja-cobro-header-total">
            <span>Total a cobrar</span>
            <strong>{fmtPEN(totalCobrar)}</strong>
          </div>
          <button
            type="button"
            className="caja-cobro-close"
            aria-label="Cerrar cobro"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="caja-cobro-body">
          <div className="caja-cobro-overview-grid">
            <section className="caja-cobro-section caja-cobro-order">
              <div className="caja-cobro-section-heading">
                <strong>Detalle del pedido</strong>
              </div>
              <div className="caja-cobro-item-list">
              {detallesSinCombo.map((detalle) => (
                <div key={detalle.id} className="caja-cobro-item-row">
                  <span className="caja-cobro-item-name">{detalle.cantidad} × {detalle.producto}</span>
                  <strong className="caja-cobro-item-price">{fmtPEN(detalle.subTotal)}</strong>
                </div>
              ))}
              {combos.map((combo) => (
                <LineaComboCobro key={combo.id} combo={combo} />
              ))}
              {cantidadItems === 0 && (
                <span className="caja-cobro-empty">Este pedido no tiene ítems.</span>
              )}
              </div>
              <div className="caja-cobro-order-total">
                <span>Consumo</span>
                <strong>{fmtPEN(totalCobrar)}</strong>
              </div>
            </section>

          <div className="caja-cobro-side">
            <section className="caja-cobro-section caja-cobro-payments">
            <div className="caja-cobro-section-heading">
              <div>
                <strong>Medios de pago</strong>
                <span>Selecciona el medio de pago.</span>
              </div>
            </div>
            {metodosDisponibles.length === 0 && (
              <p className="caja-cobro-inline-error" role="alert">
                No hay métodos de pago habilitados para cobrar.
              </p>
            )}
            {pagosCalculados.map((pago) => {
              const metodo = metodosDisponibles.find((item) => item.id === pago.metodoPagoId);
              const efectivo = metodo?.afectaEfectivo ?? false;
              const efectivoRecibido = Number(pago.recibido);
              const efectivoInsuficiente =
                !Number.isFinite(efectivoRecibido) || cents(efectivoRecibido) < cents(pago.montoAplicado);
              const diferenciaEfectivo = efectivoInsuficiente
                ? cents(pago.montoAplicado) - (Number.isFinite(efectivoRecibido) ? cents(efectivoRecibido) : 0)
                : cents(efectivoRecibido) - cents(pago.montoAplicado);
              const transferencia = metodo?.nombre.toUpperCase().includes('TRANSF') ?? false;
              return               <article key={pago.key} className="caja-cobro-payment-line">
                <div className={`caja-cobro-method-row ${efectivo ? 'is-cash' : ''}`}>
                  <div className="caja-cobro-method-options" role="group" aria-label="Método de pago">
                    {metodosDisponibles.map((opcion) => (
                      <button
                        key={opcion.id}
                        type="button"
                        aria-pressed={pago.metodoPagoId === opcion.id}
                        aria-label={opcion.nombre}
                        className={`caja-cobro-method-option${pago.metodoPagoId === opcion.id ? ' is-selected' : ''}`}
                        onClick={() => cambiarMetodoPago(pago, opcion.id)}
                      >
                        <CajaMetodoIcono metodo={opcion} />
                        <span>{opcion.nombre}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <span className="caja-cobro-applied">
                  Total a pagar <b>{fmtPEN(totalCobrar)}</b>
                </span>
                {efectivo && (
                  <label className="caja-cobro-field">
                    Efectivo recibido
                    <input
                      className="input"
                      aria-label="Efectivo recibido"
                      inputMode="decimal"
                      value={pago.recibido}
                      onChange={(event) => actualizarPago(pago.key, { recibido: event.target.value })}
                    />
                  </label>
                )}
                {efectivo && (
                  <div className="caja-cobro-applied" role="status" aria-live="polite">
                    {efectivoInsuficiente ? 'Falta recibir' : 'Vuelto a devolver'}
                    <b>{fmtPEN(diferenciaEfectivo / 100)}</b>
                  </div>
                )}
                {!efectivo && (
                  <label className="caja-cobro-field">
                    Número de operación{metodo?.requiereReferencia ? '' : ' (opcional)'}
                    <input
                      className="input"
                      maxLength={50}
                      value={pago.referencia}
                      onChange={(event) => actualizarPago(pago.key, { referencia: event.target.value })}
                    />
                  </label>
                )}
                {transferencia && (
                  <label className="caja-cobro-field">
                    Banco
                    <input
                      className="input"
                      maxLength={60}
                      value={pago.banco}
                      onChange={(event) => actualizarPago(pago.key, { banco: event.target.value })}
                    />
                  </label>
                )}
              </article>;
            })}
            </section>

            <section className="caja-cobro-section caja-cobro-document">
            <div className="caja-cobro-section-heading">
              <div>
                <strong>Comprobante</strong>
                <span>Elige el documento que solicita el cliente.</span>
              </div>
              <select className="select" value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)}>
                <option value="03">Boleta</option>
                <option value="01">Factura</option>
              </select>
            </div>
            </section>

            {tipoDocumento === '01' && (
              <section className="caja-cobro-section caja-cobro-ruc">
              <label htmlFor="caja-cobro-ruc">RUC de la empresa</label>
              <div className="caja-cobro-ruc-search">
                <input
                  id="caja-cobro-ruc"
                  className="input"
                  placeholder="RUC (11 dígitos)"
                  inputMode="numeric"
                  maxLength={11}
                  value={rucEmpresa}
                  onChange={(e) => {
                    setRucEmpresa(e.target.value.replace(/\D/g, '').slice(0, 11));
                    setDatosRuc(null);
                    setFactilizaError(null);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={factilizaLoading || !/^\d{11}$/.test(rucEmpresa)}
                  onClick={() => void consultarRucFactiliza(rucEmpresa)}
                >
                  {factilizaLoading ? 'Buscando…' : 'Buscar'}
                </button>
              </div>
              {factilizaError && (
                <p className="caja-cobro-inline-error" role="alert">{factilizaError}</p>
              )}
              {datosRuc && (
                <div className="caja-cobro-company">
                  <p>{datosRuc.razonSocial}</p>
                  <label className="caja-cobro-field">
                    Dirección fiscal (opcional)
                    <input
                      className="input"
                      maxLength={150}
                      value={datosRuc.direccion ?? ''}
                      onChange={(event) => setDatosRuc((actual) => actual
                        ? { ...actual, direccion: event.target.value }
                        : actual)}
                    />
                  </label>
                  {(datosRuc.direccion?.length ?? 0) > 150 && (
                    <p className="caja-cobro-inline-error" role="alert">
                      La dirección supera los 150 caracteres permitidos. Ajústala para continuar.
                    </p>
                  )}
                </div>
              )}
              </section>
            )}
          </div>
          </div>
        </div>

        <footer className="caja-cobro-footer">
          {error && <p className="caja-cobro-error" role="alert">{error}</p>}
          {cajaCerrada && !error && (
            <p className="caja-cobro-warning" role="status">
              La caja seleccionada está cerrada: apertura el turno primero.
            </p>
          )}
          <div className="caja-cobro-footer-actions">
            <p>
              Se emitirá un comprobante individual para esta cuenta. Los medios se registran individualmente y solo el efectivo aumenta el arqueo físico.
            </p>
            <div>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
              <button
                type="button"
                className="btn btn-gold"
                disabled={busy || cajaCerrada || lineaInvalida || !pagosCubrenTotal || pagos.length === 0}
                onClick={() => void enviar()}
              >
                {busy ? 'Procesando cobro…' : 'Confirmar cobro'}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

function LineaComboCobro({ combo }: { combo: TicketCombo }) {
  return (
    <div className="caja-cobro-item-row caja-cobro-combo">
      <strong className="caja-cobro-item-name">{combo.cantidad} × {combo.nombre}</strong>
      <strong>{fmtPEN(combo.subTotal)}</strong>
    </div>
  );
}

function CajaMetodoIcono({ metodo }: { metodo: Pick<MetodoPagoInfo, 'nombre'> }) {
  const nombre = metodo.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (nombre.includes('YAPE')) return <span className="caja-cobro-brand is-yape">yape</span>;
  if (nombre.includes('PLIN')) return <span className="caja-cobro-brand is-plin">PLIN</span>;
  if (nombre.includes('MASTERCARD')) {
    return (
      <span className="caja-cobro-brand is-mastercard" aria-hidden="true">
        <i />
        <i />
      </span>
    );
  }
  if (nombre.includes('VISA')) return <span className="caja-cobro-brand is-visa">VISA</span>;
  if (nombre.includes('DOLAR') || nombre.includes('USD')) {
    return <span className="caja-cobro-brand is-currency">$</span>;
  }
  if (nombre.includes('EFECTIVO') || nombre.includes('SOLES') || nombre.includes('PEN')) {
    return <span className="caja-cobro-brand is-currency">S/</span>;
  }
  return <Ico n={nombre.includes('TRANSF') ? 'money' : 'card'} size={25} />;
}

/** Valor de UI para el flujo de rendición en el select de conceptos (no es un concepto real de la BD). */
const CONCEPTO_RENDICION = -1;

async function descargarComprobanteMovimientoCaja(movimiento: {
  movimientoId: number;
  cajaNombre: string;
  turnoId: number | null;
  concepto: string;
  tipoMovimiento: string;
  metodo: string;
  monto: number;
  descripcion: string;
  referencia: string;
  banco: string;
  operador: string;
  fecha: Date;
}): Promise<void> {
  const pdf = await generarPdfMovimientoCaja({
    ...movimiento,
    turno: movimiento.turnoId == null ? '' : String(movimiento.turnoId),
  });
  const url = URL.createObjectURL(pdf);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `movimiento-caja-${movimiento.movimientoId}.pdf`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CajaMovimientoForm({
  cajaId,
  cajaNombre,
  turnoId,
  conceptos,
  metodos,
  onRendicionActualizada,
  onRegistrado,
}: {
  cajaId: number;
  cajaNombre: string;
  turnoId: number | null;
  conceptos: ConceptoCajaInfo[];
  metodos: MetodoPagoInfo[];
  onRendicionActualizada: () => void;
  onRegistrado: () => Promise<void>;
}) {
  const [conceptoId, setConceptoId] = useState(conceptos[0]?.id ?? 0);
  const [metodoPagoId, setMetodoPagoId] = useState(metodos[0]?.id ?? 0);
  const [monto, setMonto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [referencia, setReferencia] = useState('');
  const [banco, setBanco] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [feedback, setFeedback] = useState<StaffFeedback | null>(null);
  const [rendicionAbierta, setRendicionAbierta] = useState(false);
  const { toast } = useToast();
  const metodo = metodos.find((item) => item.id === metodoPagoId);
  const requiereBanco = metodo?.nombre.toUpperCase().includes('TRANSF') ?? false;
  const esRendicion = conceptoId === CONCEPTO_RENDICION;

  const registrar = async () => {
    setEnviando(true);
    setFeedback(null);
    try {
      const { movimientoId } = await registrarMovimientoCaja({
        cajaId,
        conceptoId,
        metodoPagoId,
        monto: Number(monto),
        descripcion,
        referencia,
        banco,
      });
      try {
        await descargarComprobanteMovimientoCaja({
          movimientoId,
          cajaNombre,
          turnoId,
          concepto: conceptos.find((item) => item.id === conceptoId)?.nombre ?? 'Movimiento de caja',
          tipoMovimiento: conceptos.find((item) => item.id === conceptoId)?.tipoMovimiento ?? '',
          metodo: metodo?.nombre ?? '—',
          monto: Number(monto),
          descripcion: descripcion.trim(),
          referencia: referencia.trim(),
          banco: banco.trim(),
          operador: leerUsuario()?.empleado || leerUsuario()?.logeo || '—',
          fecha: new Date(),
        });
      } catch (error) {
        toast({
          title: `Movimiento #${movimientoId} registrado, pero no se generó el PDF`,
          description: error instanceof Error ? error.message : 'Vuelve a consultar el movimiento en el historial.',
          variant: 'destructive',
        });
      }
      setMonto('');
      setDescripcion('');
      setReferencia('');
      setBanco('');
      await onRegistrado();
    } catch (cause) {
      setFeedback({
        kind: 'error',
        title: 'No se pudo registrar el movimiento',
        description: cause instanceof Error ? mensajeCaja(cause.message) : 'Inténtalo nuevamente.',
      });
    } finally {
      setEnviando(false);
    }
  };

  if (conceptos.length === 0 || metodos.length === 0) return null;

  return (
    <section className="card" style={{ padding: 16, marginBottom: 16 }} aria-labelledby="caja-movimientos-title">
      <h2 id="caja-movimientos-title" style={{ margin: '0 0 10px' }}>Registrar movimiento</h2>
      <div className="caja-movimiento-fields">
        <label className="caja-cobro-field">
          Motivo
          <select className="select" value={conceptoId} onChange={(event) => setConceptoId(Number(event.target.value))} aria-label="Motivo">
            {conceptos.map((item) => <option key={item.id} value={item.id}>{item.tipoMovimiento} · {item.nombre}</option>)}
            <option value={CONCEPTO_RENDICION}>EFECTIVO DEL REPARTIDOR</option>
          </select>
        </label>
        {esRendicion ? (
          <button type="button" className="btn btn-gold" onClick={() => setRendicionAbierta(true)}>
            Abrir rendición de repartidor
          </button>
        ) : (
          <>
            <div className="caja-cobro-field">
              <span>Medio</span>
              <div className="caja-cobro-method-options" role="group" aria-label="Medio del movimiento">
                {metodos.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={metodoPagoId === item.id}
                    aria-label={item.nombre}
                    className={`caja-cobro-method-option${metodoPagoId === item.id ? ' is-selected' : ''}`}
                    onClick={() => setMetodoPagoId(item.id)}
                  >
                    <CajaMetodoIcono metodo={item} />
                    <span>{item.nombre}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="caja-movimiento-amount-fields">
              <div className="caja-movimiento-amount-column">
                <label className="caja-cobro-field">
                  Monto
                  <NumericInput className="input" min="0.01" step="0.01" placeholder="Monto" value={monto} onChange={(event) => setMonto(event.target.value)} />
                </label>
              </div>
              <label className="caja-cobro-field">
                Descripción
                <input className="input" maxLength={200} placeholder="Descripción" value={descripcion} onChange={(event) => setDescripcion(event.target.value)} />
              </label>
            </div>
            {(requiereBanco || metodo?.requiereReferencia) && (
              <div className={`caja-movimiento-extra-fields${requiereBanco && metodo?.requiereReferencia ? '' : ' is-single'}`}>
                {requiereBanco && (
                  <label className="caja-cobro-field">
                    Banco
                    <input className="input" maxLength={60} placeholder="Banco" value={banco} onChange={(event) => setBanco(event.target.value)} />
                  </label>
                )}
                {metodo?.requiereReferencia && (
                  <label className="caja-cobro-field">
                    Operación / referencia
                    <input className="input" maxLength={30} placeholder="Operación / referencia" value={referencia} onChange={(event) => setReferencia(event.target.value)} />
                  </label>
                )}
              </div>
            )}
            <p style={{ margin: '-4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
              Al registrar, se descargará automáticamente el comprobante interno en PDF.
            </p>
            <button
              type="button"
              className="btn btn-gold"
              disabled={enviando || !Number.isFinite(Number(monto)) || Number(monto) <= 0 || descripcion.trim().length < 3 || (metodo?.requiereReferencia && !referencia.trim()) || (requiereBanco && !banco.trim())}
              onClick={() => void registrar()}
            >
              {enviando ? 'Registrando…' : 'Registrar'}
            </button>
          </>
        )}
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: 12, marginBottom: 0 }}>
        {esRendicion
          ? 'Registra el efectivo entregado por el repartidor. Abre la rendición real: concilia los pedidos entregados y genera los movimientos de caja correspondientes.'
          : 'Ingresos, egresos, devoluciones y ajustes quedan asociados al turno activo. Los medios digitales no alteran el efectivo esperado.'}
      </p>
      {feedback && (
        <StaffFeedbackModal feedback={feedback} onClose={() => setFeedback(null)} />
      )}
      {rendicionAbierta && createPortal(
        <div className="rendicion-modal-veil" onClick={() => setRendicionAbierta(false)}>
          <section
            className="rendicion-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rendicion-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="rendicion-modal__head">
              <div>
                <span className="rendicion-modal__eyebrow">Caja · EFECTIVO DEL REPARTIDOR</span>
                <h2 id="rendicion-modal-title">Rendición de repartidor</h2>
                <p>Concilia los pedidos entregados y confirma el efectivo recibido.</p>
              </div>
              <button type="button" className="y-btn ghost" onClick={() => setRendicionAbierta(false)}>Cerrar</button>
            </header>
            <div className="rendicion-modal__body">
              <RendicionRegistro onChange={onRendicionActualizada} />
            </div>
          </section>
        </div>,
        document.body,
      )}
    </section>
  );
}
