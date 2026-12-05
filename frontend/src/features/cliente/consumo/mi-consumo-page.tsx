import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Clock3, Home, LoaderCircle, QrCode, ReceiptText, UtensilsCrossed } from 'lucide-react';
import { Ico } from '../../../components/Icon';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { Loading, Skeleton } from '../../../components/ui';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { limpiarModoCliente, limpiarQrValidado } from '../auth/cliente-mode';
import { useCart } from '../../../contexts/CartContext';
import { prepararEscaneoPedidoQr } from '../mesa/qr-order-location';
import { API_URL } from '../../../lib/api-url';
import { fmtDate, fmtPEN } from '../../../lib/format';
import {
  guardarVisitaPagada,
  guardarVisitaSesion,
  guardarPedidoMesa,
  leerQrMesa,
  leerVisitaSesion,
  limpiarVisitaSesion,
  VISITA_PAGADA_EVENT,
  pedidoMesaSessionKey,
} from './visita-session';

interface MiCuentaResponse {
  presente: boolean;
  sinConsumo?: boolean;
  cuenta: {
    idCuenta: number;
    idVenta: number | null;
    estadoCuenta: 'ABIERTA' | 'PAGADA';
    saldoPendiente: number;
    montoPagado: number;
    cuentaSolicitada?: boolean;
    platos: {
      id: number;
      producto: string;
      cantidad: number;
      precioUnitario: number;
      subTotal: number;
      estadoPreparacion: string;
    }[];
  } | null;
}

interface ModalCuenta {
  titulo: string;
  mensaje: string;
}

interface ComandaActiva {
  id: number;
  numero: string;
  mesaId: number;
  estado: string;
  estadoComandaDerivado: string;
  total: number;
  cantidadDetalles: number;
  mesaEstado: string | null;
  modoPagoMesa: 'CUENTA_UNICA' | 'POR_CONSUMO';
  participantes?: { clienteId: number; pedidoFinalizado?: boolean }[];
}

interface PlatoCuenta {
  id: number;
  producto: string;
  cantidad: number;
  precioUnitario: number;
  subTotal: number;
  estadoPreparacion: string;
}

interface LineaCuenta {
  id: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
}

interface MiCuentaEstado {
  estadoCuenta: 'ABIERTA' | 'PAGADA' | 'SIN_CONSUMO';
  presente?: boolean;
  saldoPendiente: number;
  montoPagado: number;
  idVenta: number | null;
  cuentaSolicitada?: boolean;
}

interface ComprobanteVisita {
  idVenta: number;
  fecha: string;
  tipoDocumento: '01' | '03';
  serie: string;
  numero: string;
  total: number;
  anulada: boolean;
}

const ESTUDIOS: Record<string, string> = {
  'EN PREPARACION': 'f59e0b',
  'SERVIDO': '22c55e',
  ABIERTO: '6c757d',
};

const ETIQUETAS_ESTADO_COMANDA: Record<string, string> = {
  'EN PREPARACION': 'En preparación',
  SERVIDO: 'Servido',
  ABIERTO: 'Abierto',
};

function crearLineasCuenta(platos: PlatoCuenta[]): LineaCuenta[] {
  const agrupados = new Map<string, LineaCuenta>();

  for (const plato of platos) {
    const clave = `${plato.producto}|${plato.precioUnitario}`;
    const existente = agrupados.get(clave);
    if (existente) {
      existente.cantidad += plato.cantidad;
      existente.subtotal += plato.subTotal;
    } else {
      agrupados.set(clave, {
        id: `plato-${clave}`,
        nombre: plato.producto,
        cantidad: plato.cantidad,
        precioUnitario: plato.precioUnitario,
        subtotal: plato.subTotal,
      });
    }
  }

  return [...agrupados.values()];
}

export function ClienteMiConsumoPage() {
  const { mesaId, setMesaId, clear } = useCart();
  const { token, cliente, logoutCliente } = useClienteAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(() =>
    Boolean(mesaId || (cliente?.id != null && leerVisitaSesion(cliente.id))),
  );
  const [mostrarSkeletonRecuperacion, setMostrarSkeletonRecuperacion] = useState(() =>
    Boolean(cliente?.id != null && leerVisitaSesion(cliente.id)),
  );
  const [visitaSesion, setVisitaSesion] = useState(() =>
    cliente?.id == null ? null : leerVisitaSesion(cliente.id),
  );
  const [comanda, setComanda] = useState<ComandaActiva | null>(null);
  const [lineasCuenta, setLineasCuenta] = useState<LineaCuenta[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [retirando, setRetirando] = useState(false);
  const [modalCuenta, setModalCuenta] = useState<ModalCuenta | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [miEstadoCuenta, setMiEstadoCuenta] = useState<MiCuentaEstado | null>(null);
  const [comprobantesVisita, setComprobantesVisita] = useState<ComprobanteVisita[]>([]);
  const [boletasModalAbierto, setBoletasModalAbierto] = useState(false);
  const solicitudEnviandose = useRef(false);
  const cargaActual = useRef<AbortController | null>(null);
  const mesaIdVisita = mesaId || visitaSesion?.mesaId || '';

  const cargar = useCallback(async (): Promise<boolean> => {
    cargaActual.current?.abort();
    const controller = new AbortController();
    cargaActual.current = controller;
    const visitaGuardada = cliente?.id == null ? null : leerVisitaSesion(cliente.id);
    const mesaIdConsulta = mesaId || visitaGuardada?.mesaId || '';
    if (!mesaIdConsulta || !token) {
      if (cargaActual.current === controller) cargaActual.current = null;
      setLoading(false);
      setMostrarSkeletonRecuperacion(false);
      return false;
    }

    setLoading(true);
    setErr(null);
    const pedidoCacheKey = pedidoMesaSessionKey(cliente?.id ?? 0, mesaIdConsulta);
    const visitaDeEstaMesa = visitaGuardada?.mesaId === mesaIdConsulta ? visitaGuardada : null;
    const visitaPagada = visitaDeEstaMesa?.estado === 'PAGADA';
    const pedidoGuardado = Number(
      sessionStorage.getItem(pedidoCacheKey) ?? localStorage.getItem(pedidoCacheKey) ?? '',
    );
    const tienePedidoGuardado = Number.isSafeInteger(pedidoGuardado) && pedidoGuardado > 0;
    if (visitaPagada) {
      setMiEstadoCuenta({
        estadoCuenta: 'PAGADA',
        saldoPendiente: 0,
        montoPagado: visitaDeEstaMesa.montoPagado,
        idVenta: visitaDeEstaMesa.ventaId,
      });
    }
    try {
      let pedidoId: number | null = visitaDeEstaMesa?.pedidoId ?? null;
      let comandaActual: ComandaActiva | null = null;
      const recuperarComprobanteMesa = async (): Promise<boolean | null> => {
        if (pedidoId === null) return false;
        const comprobanteRes = await fetch(
          `${API_URL}/cliente/pedidos/comprobante-mesa?mesaId=${Number(mesaIdConsulta)}&pedidoId=${pedidoId}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal },
        );
        if (controller.signal.aborted) return null;
        if (comprobanteRes.status === 401) {
          void logoutCliente();
          return null;
        }
        if (!comprobanteRes.ok) {
          setErr('No se pudo verificar el comprobante de esta mesa.');
          return null;
        }
        const comprobanteData = await comprobanteRes.json() as unknown;
        if (controller.signal.aborted) return null;
        if (comprobanteData === null) return false;
        if (typeof comprobanteData !== 'object' || Array.isArray(comprobanteData)) {
          setErr('No se pudo verificar el comprobante de esta mesa.');
          return null;
        }
        const comprobante = comprobanteData as Record<string, unknown>;
        const listaDisponible = comprobante['comprobantes'];
        const comprobantes: ComprobanteVisita[] = [];
        if (Array.isArray(listaDisponible)) {
          for (const item of listaDisponible) {
            if (typeof item !== 'object' || item === null || Array.isArray(item)) {
              setErr('No se pudo verificar el comprobante de esta mesa.');
              return null;
            }
            const registro = item as Record<string, unknown>;
            const tipoDocumento = registro['tipoDocumento'];
            if (
              typeof registro['idVenta'] !== 'number' ||
              !Number.isSafeInteger(registro['idVenta']) ||
              registro['idVenta'] <= 0 ||
              typeof registro['fecha'] !== 'string' ||
              (tipoDocumento !== '01' && tipoDocumento !== '03') ||
              typeof registro['serie'] !== 'string' ||
              typeof registro['numero'] !== 'string' ||
              typeof registro['total'] !== 'number' ||
              !Number.isFinite(registro['total']) ||
              typeof registro['anulada'] !== 'boolean'
            ) {
              setErr('No se pudo verificar el comprobante de esta mesa.');
              return null;
            }
            comprobantes.push({
              idVenta: registro['idVenta'],
              fecha: registro['fecha'],
              tipoDocumento,
              serie: registro['serie'],
              numero: registro['numero'],
              total: registro['total'],
              anulada: registro['anulada'],
            });
          }
        } else {
          const ventaIdAnterior = comprobante['idVenta'];
          const totalAnterior = comprobante['total'];
          if (
            typeof ventaIdAnterior !== 'number' ||
            !Number.isSafeInteger(ventaIdAnterior) ||
            ventaIdAnterior <= 0 ||
            typeof totalAnterior !== 'number' ||
            !Number.isFinite(totalAnterior)
          ) {
            setErr('No se pudo verificar el comprobante de esta mesa.');
            return null;
          }
        }
        if (comprobantes.length === 0) {
          setComprobantesVisita([]);
          return false;
        }
        const ventaId = comprobantes[0].idVenta;
        const montoPagado = comprobantes.reduce((total, registro) => total + registro.total, 0);
        setComprobantesVisita(comprobantes);
        setLineasCuenta([]);
        setMiEstadoCuenta({
          estadoCuenta: 'PAGADA',
          saldoPendiente: 0,
          montoPagado,
          idVenta: ventaId,
        });
        if (cliente?.id != null) {
          guardarVisitaPagada({
            clienteId: cliente.id,
            mesaId: mesaIdConsulta,
            pedidoId: visitaDeEstaMesa?.pedidoId ?? pedidoId,
            ventaId,
            montoPagado,
            mesaQr: leerQrMesa(cliente.id, mesaIdConsulta) ?? undefined,
          });
          setVisitaSesion(leerVisitaSesion(cliente.id));
        }
        return true;
      };

      if (visitaPagada) {
        setComanda(null);
        setLineasCuenta([]);
        const recuperado = await recuperarComprobanteMesa();
        return recuperado !== null;
      }

      if (!visitaPagada) {
        const pedidoIdConsulta = pedidoId ?? (tienePedidoGuardado ? pedidoGuardado : null);
        const pedidoIdQuery = pedidoIdConsulta == null ? '' : `&pedidoId=${pedidoIdConsulta}`;
        const res = await fetch(
          `${API_URL}/cliente/pedidos/comanda?mesaId=${Number(mesaIdConsulta)}${pedidoIdQuery}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return false;
        if (!res.ok) {
          if (res.status === 401) {
            void logoutCliente();
            return false;
          }
          if (res.status !== 404 || !tienePedidoGuardado) {
            setErr('No se pudo cargar tu consumo.');
            return false;
          }
        }

        const data = res.ok ? (await res.json()) as ComandaActiva | null : null;
        if (controller.signal.aborted) return false;
        const comandaEncontrada = data && typeof data === 'object' && 'id' in data ? data : null;
        const pedidoIdGuardado = visitaDeEstaMesa?.pedidoId ??
          (tienePedidoGuardado ? pedidoGuardado : null);
        comandaActual = pedidoIdGuardado && comandaEncontrada?.id !== pedidoIdGuardado
          ? null
          : comandaEncontrada;
        pedidoId = pedidoIdGuardado ?? comandaActual?.id ?? null;
        setComanda(comandaActual);

        if (comandaActual) {
          if (pedidoGuardado !== comandaActual.id) {
            setMiEstadoCuenta(null);
            setComprobantesVisita([]);
          }
          if (cliente?.id != null) {
            guardarPedidoMesa(cliente.id, mesaIdConsulta, comandaActual.id);
            if (!visitaPagada) {
              guardarVisitaSesion({
                clienteId: cliente.id,
                mesaId: mesaIdConsulta,
                pedidoId: comandaActual.id,
                ventaId: null,
                montoPagado: 0,
                estado: 'ACTIVA',
                cuentaSolicitada: visitaDeEstaMesa?.cuentaSolicitada === true,
                pedidoFinalizado: visitaDeEstaMesa?.pedidoFinalizado === true ||
                  comandaActual.participantes?.some(
                    (participante) =>
                      participante.clienteId === cliente.id && participante.pedidoFinalizado,
                  ) === true,
                mesaQr: leerQrMesa(cliente.id, mesaIdConsulta) ?? undefined,
              });
              setVisitaSesion(leerVisitaSesion(cliente.id));
            }
          }
        } else if (pedidoId === null && !visitaDeEstaMesa) {
          sessionStorage.removeItem(pedidoCacheKey);
          localStorage.removeItem(pedidoCacheKey);
          setLineasCuenta([]);
          setMiEstadoCuenta(null);
        }
      }

      if (!pedidoId) {
        if (visitaPagada) {
          return (await recuperarComprobanteMesa()) !== null;
        }
        if (visitaDeEstaMesa) return visitaDeEstaMesa.cuentaSolicitada;
        return (await recuperarComprobanteMesa()) === true;
      }

      const cuentaRes = await fetch(`${API_URL}/cliente/pedidos/${pedidoId}/mi-cuenta`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return false;
      if (cuentaRes.status === 401) {
        void logoutCliente();
        return false;
      }
      if (!cuentaRes.ok) {
        const errorBody = await cuentaRes.json().catch(() => ({})) as { error?: string };
        if (controller.signal.aborted) return false;
        if (cuentaRes.status === 404 && errorBody.error === 'SIN_CUENTA' && comandaActual) {
          setLineasCuenta([]);
          setMiEstadoCuenta({
            estadoCuenta: 'ABIERTA',
            saldoPendiente: 0,
            montoPagado: 0,
            idVenta: null,
          });
          return true;
        }
        if (!comandaActual && cuentaRes.status === 404) {
          if (visitaDeEstaMesa) {
            if (visitaDeEstaMesa.estado === 'PAGADA') {
              setMiEstadoCuenta({
                estadoCuenta: 'PAGADA',
                saldoPendiente: 0,
                montoPagado: visitaDeEstaMesa.montoPagado,
                idVenta: visitaDeEstaMesa.ventaId,
              });
            }
          }
          return (await recuperarComprobanteMesa()) !== null;
        }
        setErr('No se pudo cargar el estado de tu cuenta.');
        return false;
      }
      const cuentaData = (await cuentaRes.json()) as MiCuentaResponse;
      if (controller.signal.aborted) return false;
      const cuenta = cuentaData.cuenta;
      if (cuentaData.sinConsumo === true && cuenta === null) {
        const comprobanteRecuperado = await recuperarComprobanteMesa();
        if (comprobanteRecuperado === true) return true;
        if (comprobanteRecuperado === null) return false;
        if (visitaDeEstaMesa?.cuentaSolicitada) return true;
        setLineasCuenta([]);
        setMiEstadoCuenta({
          estadoCuenta: 'SIN_CONSUMO',
          presente: cuentaData.presente,
          saldoPendiente: 0,
          montoPagado: 0,
          idVenta: null,
        });
        return true;
      }
      if (!cuenta) {
        if (comandaActual) {
          setLineasCuenta([]);
          setMiEstadoCuenta({
            estadoCuenta: 'ABIERTA',
            saldoPendiente: 0,
            montoPagado: 0,
            idVenta: null,
          });
          return true;
        }
        setErr('No se pudo cargar el estado de tu cuenta.');
        return false;
      }
      if (visitaPagada && cuenta.estadoCuenta !== 'PAGADA') {
        await recuperarComprobanteMesa();
        return true;
      }
      const ventaId = Number.isSafeInteger(cuenta.idVenta) && Number(cuenta.idVenta) > 0
        ? cuenta.idVenta
        : null;
      setLineasCuenta(crearLineasCuenta(Array.isArray(cuenta.platos) ? cuenta.platos : []));
      setMiEstadoCuenta({
        estadoCuenta: cuenta.estadoCuenta,
        presente: cuentaData.presente,
        saldoPendiente: cuenta.saldoPendiente,
        montoPagado: cuenta.montoPagado,
        idVenta: ventaId,
        cuentaSolicitada: cuenta.cuentaSolicitada === true,
      });
      if (cuenta.estadoCuenta === 'PAGADA' && cliente?.id != null) {
        guardarVisitaPagada({
          clienteId: cliente.id,
          mesaId: mesaIdConsulta,
          pedidoId,
          ventaId,
          montoPagado: cuenta.montoPagado,
          mesaQr: leerQrMesa(cliente.id, mesaIdConsulta) ?? undefined,
        });
        setVisitaSesion(leerVisitaSesion(cliente.id));
      } else if (cliente?.id != null && !visitaPagada) {
        const cuentaSolicitada = cuenta.cuentaSolicitada === true ||
          visitaDeEstaMesa?.cuentaSolicitada === true;
        guardarVisitaSesion({
          clienteId: cliente.id,
          mesaId: mesaIdConsulta,
          pedidoId,
          ventaId,
          montoPagado: cuenta.montoPagado,
          estado: 'ACTIVA',
          cuentaSolicitada,
          pedidoFinalizado: visitaDeEstaMesa?.pedidoFinalizado === true ||
            comandaActual?.participantes?.some(
              (participante) =>
                participante.clienteId === cliente.id && participante.pedidoFinalizado,
            ) === true,
          mesaQr: leerQrMesa(cliente.id, mesaIdConsulta) ?? undefined,
        });
        setVisitaSesion(leerVisitaSesion(cliente.id));
      }
      if (cuenta.estadoCuenta === 'PAGADA') {
        const recuperado = await recuperarComprobanteMesa();
        return recuperado !== null;
      }
      if (!comandaActual) {
        const comprobanteRecuperado = await recuperarComprobanteMesa();
        return comprobanteRecuperado !== null;
      }
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      setErr(error instanceof Error ? 'No se pudo actualizar tu consumo. Revisa tu conexión e inténtalo nuevamente.' : 'No se pudo actualizar tu consumo.');
      return false;
    } finally {
      if (cargaActual.current === controller) {
        cargaActual.current = null;
        if (!controller.signal.aborted) {
          setLoading(false);
          setMostrarSkeletonRecuperacion(false);
        }
      }
    }
  }, [mesaId, token, cliente?.id, logoutCliente]);

  useEffect(() => {
    const actualizarVisita = () => {
      setVisitaSesion(cliente?.id == null ? null : leerVisitaSesion(cliente.id));
    };
    window.addEventListener(VISITA_PAGADA_EVENT, actualizarVisita);
    window.addEventListener('storage', actualizarVisita);
    return () => {
      window.removeEventListener(VISITA_PAGADA_EVENT, actualizarVisita);
      window.removeEventListener('storage', actualizarVisita);
    };
  }, [cliente?.id]);

  useEffect(() => {
    void cargar();
    const t = setInterval(() => void cargar(), 10000);
    return () => {
      clearInterval(t);
      cargaActual.current?.abort();
    };
  }, [cargar]);

  const reintentarConsultaVisita = () => {
    setMostrarSkeletonRecuperacion(true);
    void cargar();
  };

  useEffect(() => {
    if (mesaIdVisita || cliente?.id == null) return;
    const visita = leerVisitaSesion(cliente.id);
    if (visita?.estado !== 'PAGADA') return;
    setMiEstadoCuenta({
      estadoCuenta: 'PAGADA',
      saldoPendiente: 0,
      montoPagado: visita.montoPagado,
      idVenta: visita.ventaId,
    });
  }, [cliente?.id, mesaIdVisita]);

  useEffect(() => {
    if (!modalCuenta) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalCuenta(null);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [modalCuenta]);

  useEffect(() => {
    if (!boletasModalAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBoletasModalAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [boletasModalAbierto]);

  async function terminarPedido() {
    if (solicitudEnviandose.current) return;
    const mesaParaFinalizar = comanda?.mesaId ?? mesaIdVisita;
    if (!mesaParaFinalizar || !token || pidiendo || miPedidoFinalizado) return;
    solicitudEnviandose.current = true;
    setPidiendo(true);
    try {
      const res = await fetch(`${API_URL}/cliente/pedidos/finalizar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mesaId: Number(mesaParaFinalizar) }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setModalCuenta({
          titulo: 'No se pudo finalizar el pedido',
          mensaje: body.error === 'NO_COMANDA_ACTIVA'
            ? 'No hay una comanda activa en esta mesa.'
            : body.error ?? 'Inténtalo nuevamente.',
        });
        return;
      }
      if (cliente?.id != null) {
        const visita = leerVisitaSesion(cliente.id);
        if (visita) guardarVisitaSesion({ ...visita, pedidoFinalizado: true });
        setVisitaSesion(leerVisitaSesion(cliente.id));
      }
      setComanda((actual) => actual
        ? {
            ...actual,
            participantes: actual.participantes?.map((participante) =>
              participante.clienteId === cliente?.id
                ? { ...participante, pedidoFinalizado: true }
                : participante,
            ),
          }
        : actual);
      setModalCuenta({
        titulo: 'Pedido finalizado',
        mensaje: 'Caja ya sabe que terminaste de pedir. Puedes seguir en la mesa mientras preparan tus platos o salir cuando quieras.',
      });
      try {
        await cargar();
      } catch {
        setModalCuenta({
          titulo: 'Pedido finalizado',
          mensaje: 'El pedido quedó finalizado, pero no se pudo actualizar la información de la mesa.',
        });
      }
    } finally {
      solicitudEnviandose.current = false;
      setPidiendo(false);
    }
  }

  async function retirarseDeMesa() {
    if (retirando || pidiendo || !miEstadoCuenta?.presente || !sinConsumo) return;
    const mesaParaRetirarse = comanda?.mesaId ?? mesaIdVisita;
    if (!mesaParaRetirarse || !token) return;
    setRetirando(true);
    try {
      const response = await fetch(`${API_URL}/cliente/pedidos/retirarse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mesaId: Number(mesaParaRetirarse) }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (body.error === 'TIENE_CONSUMO') {
          await cargar();
          setModalCuenta({
            titulo: 'Ya tienes un pedido',
            mensaje: 'No puedes retirarte porque ya hay consumo asociado a tu cuenta. Caja conservará tu cuenta hasta que pagues.',
          });
          return;
        }
        setModalCuenta({
          titulo: 'No se pudo salir de la mesa',
          mensaje: body.error === 'NO_COMANDA_ACTIVA'
            ? 'La mesa ya no tiene una comanda activa.'
            : body.error ?? 'Inténtalo nuevamente.',
        });
        return;
      }
      finalizarVisita();
    } finally {
      setRetirando(false);
    }
  }

  const cuentaYaPagada = miEstadoCuenta?.estadoCuenta === 'PAGADA' ||
    visitaSesion?.estado === 'PAGADA';
  const ventaIdComprobante = miEstadoCuenta?.idVenta ?? visitaSesion?.ventaId ?? null;
  const boletaLista = cuentaYaPagada &&
    Number.isSafeInteger(ventaIdComprobante) &&
    Number(ventaIdComprobante) > 0;
  const pagoConfirmadoSinBoleta = cuentaYaPagada && !boletaLista;
  const sinConsumo = miEstadoCuenta?.estadoCuenta === 'SIN_CONSUMO';
  const miCuentaEnCaja = miEstadoCuenta?.cuentaSolicitada === true ||
    visitaSesion?.cuentaSolicitada === true;
  const miPedidoFinalizado = comanda?.participantes?.some(
    (participante) => participante.clienteId === cliente?.id && participante.pedidoFinalizado,
  ) === true || visitaSesion?.pedidoFinalizado === true;
  const totalCuentaCliente = cuentaYaPagada
    ? comprobantesVisita.length > 0
      ? comprobantesVisita.reduce((total, comprobante) => total + comprobante.total, 0)
      : miEstadoCuenta?.montoPagado ?? visitaSesion?.montoPagado ?? 0
    : miEstadoCuenta?.saldoPendiente ?? 0;
  const cantidadProductosCuenta = lineasCuenta.reduce((total, linea) => total + linea.cantidad, 0);
  const puedeFinalizarPedido = Boolean(
    !cuentaYaPagada &&
    !miPedidoFinalizado &&
    !miCuentaEnCaja &&
    !sinConsumo &&
    !err &&
    comanda &&
    comanda.cantidadDetalles > 0,
  );

  function finalizarVisita() {
    cargaActual.current?.abort();
    cargaActual.current = null;
    if (cliente?.id != null) limpiarVisitaSesion(cliente.id);
    setVisitaSesion(null);
    setComanda(null);
    setLineasCuenta([]);
    setMiEstadoCuenta(null);
    setComprobantesVisita([]);
    setBoletasModalAbierto(false);
    setErr(null);
    clear();
    setMesaId('');
    limpiarModoCliente();
    limpiarQrValidado();
    navigate('/cliente/inicio', { replace: true });
  }

  function verBoleta() {
    if (comprobantesVisita.length > 1) {
      setBoletasModalAbierto(true);
      return;
    }
    const ventaId = comprobantesVisita[0]?.idVenta ?? ventaIdComprobante;
    if (boletaLista && ventaId) {
      navigate(`/cliente/comprobante/${ventaId}`, {
        state: { returnTo: '/cliente/mi-consumo' },
      });
      return;
    }
    setModalCuenta({
      titulo: 'Boleta en preparación',
      mensaje: 'El pago ya fue confirmado. Estamos preparando el comprobante; seguirá disponible aquí y en el historial.',
    });
    void cargar();
  }

  function renderPagoConfirmado() {
    return (
      <section className="y-panel" style={{ marginTop: 12, padding: 18, textAlign: 'center' }} aria-live="polite">
        <Ico n={boletaLista ? 'ok' : 'alert'} size={24} />
        <h2 style={{ margin: '8px 0 4px', fontSize: 18 }}>
          Pago confirmado · S/ {totalCuentaCliente.toFixed(2)}
        </h2>
        <p style={{ color: 'var(--muted)', fontSize: 13, margin: '0 0 16px' }}>
          Tu cuenta está cerrada para nuevos pedidos. La mesa se libera cuando no quedan participantes presentes ni saldos o platos pendientes. {boletaLista
            ? comprobantesVisita.length > 1
              ? 'Tus comprobantes también estarán disponibles desde el historial de tu perfil.'
              : 'Tu boleta también estará disponible desde el historial de tu perfil.'
            : 'Boleta en preparación; aparecerá aquí cuando esté disponible.'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="y-btn y-btn-hero"
            onClick={verBoleta}
            disabled={loading && comprobantesVisita.length === 0}
          >
            <ReceiptText size={17} aria-hidden="true" />
            {loading && comprobantesVisita.length === 0
              ? 'Cargando comprobantes…'
              : comprobantesVisita.length > 1
                ? `Ver mis boletas (${comprobantesVisita.length})`
                : 'Ver mi boleta'}
          </button>
          <button type="button" className="y-btn line" onClick={finalizarVisita}>
            <Home size={17} aria-hidden="true" />
            Ir a inicio
          </button>
          <button type="button" className="y-btn line" onClick={() => setScannerOpen(true)}>
            <QrCode size={17} aria-hidden="true" />
            Escanear otra mesa
          </button>
        </div>
      </section>
    );
  }

  if (!mesaIdVisita) {
    return (
      <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 520, margin: '0 auto' }}>
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="consumo-scan-title">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Autoconsumo QR</span>
            <h1 id="consumo-scan-title" className="y-flow-hero__title">
              Escanea tu mesa y comparte el consumo.
            </h1>
            <p className="y-flow-hero__description">
              Todas las personas de la mesa pueden seguir los pedidos y consultar el total acumulado.
            </p>
            <div className="y-flow-hero__actions">
              {token
                ? <button className="y-btn line" onClick={() => setScannerOpen(true)}>Escanear mesa</button>
                : <Link className="y-btn line" to="/cliente/login">Iniciar sesión para escanear</Link>}
            </div>
          </div>
        </section>
        <QrScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          beforeOpen={() => prepararEscaneoPedidoQr(token)}
          onScan={(_mesaId, _ambiente, codigoQr) => {
            cargaActual.current?.abort();
            setScannerOpen(false);
            navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
          }}
        />
      </div>
    );
  }

  if (loading && !comanda && !cuentaYaPagada && !visitaSesion) {
    return <div className="y-shell" style={{ padding: 24 }}><Loading text="Cargando tu consumo…" /></div>;
  }

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 520, margin: '0 auto' }}>
      <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="consumo-hero-title">
        <div className="y-flow-hero__content">
          <span className="y-flow-hero__eyebrow">Mesa {mesaIdVisita}</span>
          <h1 id="consumo-hero-title" className="y-flow-hero__title">
            {boletaLista
              ? comprobantesVisita.length > 1 ? 'Tus comprobantes' : 'Tu boleta'
              : pagoConfirmadoSinBoleta ? 'Pago confirmado' : 'Tu cuenta'}
          </h1>
          <p className="y-flow-hero__description">
            {boletaLista
              ? comprobantesVisita.length > 1
                ? 'Tu cuenta está pagada. Puedes consultar cada comprobante de esta visita.'
                : 'Tu cuenta individual está pagada. La mesa se libera cuando no quedan participantes presentes, saldos pendientes ni platos por terminar.'
              : pagoConfirmadoSinBoleta
                ? 'Tu cuenta individual fue pagada. Caja está preparando el comprobante.'
                : 'Resumen de tu mesa y sus pagos.'}
          </p>
        </div>
        </section>

        {err && (
          <div className="y-banner" role="alert" style={{ borderColor: '#ba1a1a', background: '#ffdad6', color: '#93000a' }}>
            {err}
            {visitaSesion && (
              <button type="button" className="y-btn line" onClick={reintentarConsultaVisita} style={{ marginLeft: 10 }}>
                Reintentar
              </button>
            )}
          </div>
        )}
        {comanda && !cuentaYaPagada ? (
          <div className="y-panel" style={{ padding: 20, display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 3 }}>Tu mesa</span>
                <b className="font-d" style={{ fontSize: 18 }}>Mesa {comanda.mesaId}</b>
              </div>
              <span
                className="y-chip"
                aria-label={`Estado del pedido: ${ETIQUETAS_ESTADO_COMANDA[comanda.estadoComandaDerivado] ?? comanda.estadoComandaDerivado}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '7px 11px',
                  border: '1px solid var(--border)',
                  background: 'var(--surface-lowest)',
                  color: 'var(--ink)',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: `#${ESTUDIOS[comanda.estadoComandaDerivado] ?? '6c757d'}`, display: 'inline-block' }} />
                {ETIQUETAS_ESTADO_COMANDA[comanda.estadoComandaDerivado] ?? comanda.estadoComandaDerivado}
              </span>
            </div>
            {miCuentaEnCaja && (
              <div className="y-banner" style={{ marginTop: 12 }}>Tu cuenta individual está en Caja.</div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.8fr) minmax(0, 1.2fr)', gap: 10 }}>
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--surface-lowest)', border: '1px solid var(--border)' }}>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 5 }}>Tus productos</span>
                <b style={{ fontSize: 17 }}>{cantidadProductosCuenta} {cantidadProductosCuenta === 1 ? 'ítem' : 'ítems'}</b>
              </div>
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--surface-lowest)', border: '1px solid var(--border)' }}>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 5 }}>
                  {cuentaYaPagada ? 'Total pagado' : 'Total de tu cuenta'}
                </span>
                <b className="y-price" style={{ fontSize: 20 }}>S/ {totalCuentaCliente.toFixed(2)}</b>
              </div>
            </div>
            <section aria-labelledby="consumo-detalle-title" style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
                <h2 id="consumo-detalle-title" style={{ margin: 0, fontSize: 15 }}>Detalle del pedido</h2>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>Cantidad · precio · subtotal</span>
              </div>
              {lineasCuenta.length > 0 ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {lineasCuenta.map((linea) => (
                    <div
                      key={linea.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) auto',
                        gap: '5px 12px',
                        alignItems: 'center',
                        padding: '11px 12px',
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        background: 'var(--surface-lowest)',
                      }}
                    >
                      <b style={{ fontSize: 13 }}>{linea.cantidad} × {linea.nombre}</b>
                      <b style={{ gridColumn: 2, gridRow: '1 / span 2', fontSize: 14, whiteSpace: 'nowrap' }}>
                        S/ {linea.subtotal.toFixed(2)}
                      </b>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        S/ {linea.precioUnitario.toFixed(2)} c/u
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12 }}>
                  No hay productos activos en este pedido.
                </p>
              )}
            </section>
            {sinConsumo && miEstadoCuenta?.presente !== false && (
              <div className="y-banner" style={{ marginTop: 16 }}>
                Aún no tienes pedidos en esta mesa. No tienes nada que pagar. Puedes agregar una tanda desde la carta.
              </div>
            )}
            {sinConsumo && miEstadoCuenta?.presente === false && (
              <div className="y-banner" style={{ marginTop: 16 }}>
                Tu presencia en esta mesa ya terminó. No tienes pedidos ni saldo pendiente.
                <button
                  type="button"
                  className="y-btn line"
                  style={{ marginLeft: 10 }}
                  onClick={finalizarVisita}
                >
                  Volver al inicio
                </button>
              </div>
            )}
            {sinConsumo && miEstadoCuenta?.presente === true && (
              <button
                type="button"
                className="y-btn line"
                style={{ width: '100%', marginTop: 12 }}
                onClick={() => void retirarseDeMesa()}
                disabled={retirando || pidiendo}
                aria-busy={retirando}
              >
                {retirando && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
                {retirando ? 'Saliendo de la mesa…' : 'Me retiro de la mesa'}
              </button>
            )}

            {miPedidoFinalizado && !cuentaYaPagada && (
              <div className="y-banner" style={{ marginTop: 16 }}>
                Ya terminaste de pedir. Caja puede preparar tu cuenta cuando tus platos estén listos. Puedes salir de la mesa si lo necesitas.
              </div>
            )}

            {puedeFinalizarPedido && (
              <button
                className="y-btn y-btn-hero"
                style={{ width: '100%', marginTop: 16 }}
                onClick={() => void terminarPedido()}
                disabled={pidiendo}
                aria-busy={pidiendo}
              >
                {pidiendo && (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                )}
                {pidiendo ? 'Finalizando pedido…' : 'Terminé mis pedidos'}
              </button>
            )}

          </div>
        ) : !cuentaYaPagada && !err && !loading ? (
          <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
            {visitaSesion ? (
              <Ico n="alert" size={24} />
            ) : (
              <UtensilsCrossed size={26} color="#b42318" aria-hidden="true" />
            )}
            <h2 style={{ margin: '8px 0 4px', fontSize: 18 }}>
              {miEstadoCuenta?.estadoCuenta === 'SIN_CONSUMO' && miEstadoCuenta.presente === false
                ? 'Ya saliste de esta mesa'
                : visitaSesion
                  ? visitaSesion.cuentaSolicitada
                    ? 'No pudimos confirmar el estado del pago'
                    : 'No pudimos mostrar el estado de tu mesa'
                  : '¿Se te antoja algo rico?'}
            </h2>
            <p style={{ color: 'var(--muted)', margin: '0 0 16px' }}>
              {miEstadoCuenta?.estadoCuenta === 'SIN_CONSUMO' && miEstadoCuenta.presente === false
                ? 'Tu sesión terminó automáticamente porque no tenías pedidos. Puedes volver al inicio y escanear otra mesa cuando quieras.'
                : visitaSesion
                  ? 'Conservamos los datos de tu visita. Vuelve a consultar para actualizar la información.'
                  : 'Explora la carta y encuentra algo que te guste. Puedes agregarlo a tu pedido cuando quieras.'}
            </p>
            {miEstadoCuenta?.estadoCuenta === 'SIN_CONSUMO' && miEstadoCuenta.presente === false ? (
              <button type="button" className="y-btn line" onClick={finalizarVisita}>
                Volver al inicio
              </button>
            ) : visitaSesion ? (
              <button type="button" className="y-btn line" onClick={reintentarConsultaVisita} disabled={loading}>
                Consultar de nuevo
              </button>
            ) : (
              <Link className="y-btn y-btn-hero" to="/cliente/menu">
                <BookOpen size={16} aria-hidden="true" />
                Ver la carta
              </Link>
            )}
          </div>
        ) : null}

        {cuentaYaPagada && renderPagoConfirmado()}

        {boletasModalAbierto && comprobantesVisita.length > 1 && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setBoletasModalAbierto(false);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="consumo-boletas-title"
              className="y-panel"
              style={{ width: 'min(560px, 100%)', maxHeight: '85dvh', overflowY: 'auto', padding: 22 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase' }}>
                    Mesa {mesaIdVisita}
                  </span>
                  <h2 id="consumo-boletas-title" style={{ margin: '4px 0 0', fontSize: 22 }}>
                    Tus boletas y facturas
                  </h2>
                </div>
                <button
                  type="button"
                  className="y-btn line"
                  onClick={() => setBoletasModalAbierto(false)}
                  aria-label="Cerrar lista de comprobantes"
                >
                  Cerrar
                </button>
              </div>
              <p style={{ margin: '8px 0 16px', color: 'var(--muted)', fontSize: 13 }}>
                Selecciona un comprobante para verlo en PDF.
              </p>
              <div style={{ display: 'grid', gap: 10 }}>
                {comprobantesVisita.map((comprobante) => (
                  <button
                    key={comprobante.idVenta}
                    type="button"
                    className="y-panel"
                    onClick={() => {
                      setBoletasModalAbierto(false);
                      navigate(`/cliente/comprobante/${comprobante.idVenta}`, {
                        state: { returnTo: '/cliente/mi-consumo' },
                      });
                    }}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr auto',
                      alignItems: 'center',
                      gap: 12,
                      padding: 14,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span>
                      <strong style={{ display: 'block' }}>
                        {comprobante.tipoDocumento === '01' ? 'Factura' : 'Boleta'} {comprobante.serie}-{comprobante.numero}
                      </strong>
                      <span style={{ color: 'var(--muted)', fontSize: 12 }}>
                        {fmtDate(comprobante.fecha)}
                      </span>
                    </span>
                    <strong>{fmtPEN(comprobante.total)}</strong>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {modalCuenta && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="presentation"
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="consumo-modal-cuenta-title"
              className="y-panel"
              style={{ width: 'min(440px, 100%)', padding: 24, textAlign: 'center' }}
            >
              {modalCuenta.titulo === 'No se puede pedir la cuenta todavía' && (
                <Clock3 size={28} color="#925500" aria-hidden="true" />
              )}
              <h2 id="consumo-modal-cuenta-title" style={{ margin: '12px 0 8px', fontSize: 20 }}>
                {modalCuenta.titulo}
              </h2>
              <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>{modalCuenta.mensaje}</p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="y-btn y-btn-hero-secondary"
                  onClick={() => setModalCuenta(null)}
                  autoFocus
                >
                  Entendido
                </button>
              </div>
            </section>
          </div>
        )}

        {mostrarSkeletonRecuperacion && loading && !comanda && visitaSesion && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" role="presentation">
            <section
              className="y-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="consumo-recuperacion-title"
              aria-busy="true"
              style={{ width: 'min(440px, 100%)', padding: 24 }}
            >
              <h2 id="consumo-recuperacion-title" style={{ margin: '0 0 18px', textAlign: 'center', fontSize: 18 }}>
                Consultando tu visita
              </h2>
              <div style={{ display: 'grid', gap: 14 }}>
                <Skeleton style={{ width: '58%', height: 14, margin: '0 auto' }} />
                <Skeleton style={{ width: '88%', height: 22, margin: '0 auto' }} />
                <Skeleton style={{ width: '100%', height: 58, borderRadius: 12 }} />
                <Skeleton style={{ width: '100%', height: 58, borderRadius: 12 }} />
              </div>
              <p role="status" style={{ margin: '18px 0 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                Estamos actualizando el estado de tu mesa…
              </p>
            </section>
          </div>
        )}

        <QrScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          beforeOpen={() => prepararEscaneoPedidoQr(token)}
          onScan={(_mesaId, _ambiente, codigoQr) => {
            cargaActual.current?.abort();
            setScannerOpen(false);
            navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
          }}
        />
        {comanda && comanda.estadoComandaDerivado !== 'SERVIDO' && !miCuentaEnCaja && !cuentaYaPagada && (
          <Link className="y-cliente-mesa-prev" to="/cliente/mi-mesa">
            <ArrowLeft size={19} aria-hidden="true" />
            <span>Regresar al pedido</span>
          </Link>
        )}
      </div>
    );
  }
