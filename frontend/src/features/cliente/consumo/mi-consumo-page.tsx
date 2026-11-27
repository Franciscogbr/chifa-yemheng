import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Clock3, LoaderCircle, UtensilsCrossed } from 'lucide-react';
import { Ico } from '../../../components/Icon';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { Loading } from '../../../components/ui';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { limpiarModoCliente, limpiarQrValidado } from '../auth/cliente-mode';
import { useCart } from '../../../contexts/CartContext';
import { API_URL } from '../../../lib/api-url';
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
  sinConsumo?: boolean;
  cuenta: {
    idCuenta: number;
    idVenta: number | null;
    estadoCuenta: 'ABIERTA' | 'PAGADA';
    saldoPendiente: number;
    montoPagado: number;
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
  saldoPendiente: number;
  montoPagado: number;
  idVenta: number | null;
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
  const [visitaSesion, setVisitaSesion] = useState(() =>
    cliente?.id == null ? null : leerVisitaSesion(cliente.id),
  );
  const [comanda, setComanda] = useState<ComandaActiva | null>(null);
  const [lineasCuenta, setLineasCuenta] = useState<LineaCuenta[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState(false);
  const [modalCuenta, setModalCuenta] = useState<ModalCuenta | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [miEstadoCuenta, setMiEstadoCuenta] = useState<MiCuentaEstado | null>(null);
  const solicitudEnviandose = useRef(false);
  const mesaIdVisita = mesaId || visitaSesion?.mesaId || '';

  const cargar = useCallback(async (): Promise<boolean> => {
    const visitaGuardada = cliente?.id == null ? null : leerVisitaSesion(cliente.id);
    const mesaIdConsulta = mesaId || visitaGuardada?.mesaId || '';
    if (!mesaIdConsulta || !token) {
      setLoading(false);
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
      if (
        visitaPagada &&
        Number.isSafeInteger(visitaDeEstaMesa.ventaId) &&
        Number(visitaDeEstaMesa.ventaId) > 0
      ) {
        setComanda(null);
        setLineasCuenta([]);
        return true;
      }

      let pedidoId: number | null = visitaDeEstaMesa?.pedidoId ?? null;
      let comandaActual: ComandaActiva | null = null;
      const recuperarComprobanteMesa = async (): Promise<boolean | null> => {
        if (pedidoId === null) return false;
        const comprobanteRes = await fetch(
          `${API_URL}/cliente/pedidos/comprobante-mesa?mesaId=${Number(mesaIdConsulta)}&pedidoId=${pedidoId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (comprobanteRes.status === 401) {
          void logoutCliente();
          return null;
        }
        if (!comprobanteRes.ok) {
          setErr('No se pudo verificar el comprobante de esta mesa.');
          return null;
        }
        const comprobanteData = await comprobanteRes.json() as unknown;
        if (comprobanteData === null) return false;
        if (typeof comprobanteData !== 'object' || Array.isArray(comprobanteData)) {
          setErr('No se pudo verificar el comprobante de esta mesa.');
          return null;
        }
        const comprobante = comprobanteData as Record<string, unknown>;
        const ventaId = comprobante['idVenta'];
        const montoPagado = comprobante['total'];
        if (
          typeof ventaId !== 'number' ||
          !Number.isSafeInteger(ventaId) ||
          ventaId <= 0 ||
          typeof montoPagado !== 'number' ||
          !Number.isFinite(montoPagado)
        ) {
          setErr('No se pudo verificar el comprobante de esta mesa.');
          return null;
        }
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
      } else {
        const res = await fetch(`${API_URL}/cliente/pedidos/comanda?mesaId=${Number(mesaIdConsulta)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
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
                cuentaSolicitada: visitaDeEstaMesa?.cuentaSolicitada === true ||
                  comandaActual.mesaEstado?.trim().toUpperCase().replace(/_/g, ' ') === 'POR COBRAR',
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
      });
      if (cuentaRes.status === 401) {
        void logoutCliente();
        return false;
      }
      if (!cuentaRes.ok) {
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
      const cuenta = cuentaData.cuenta;
      if (cuentaData.sinConsumo === true && cuenta === null) {
        const comprobanteRecuperado = await recuperarComprobanteMesa();
        if (comprobanteRecuperado === true) return true;
        if (comprobanteRecuperado === null) return false;
        if (visitaDeEstaMesa?.cuentaSolicitada) return true;
        setLineasCuenta([]);
        setMiEstadoCuenta({
          estadoCuenta: 'SIN_CONSUMO',
          saldoPendiente: 0,
          montoPagado: 0,
          idVenta: null,
        });
        return true;
      }
      if (!cuenta) {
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
        saldoPendiente: cuenta.saldoPendiente,
        montoPagado: cuenta.montoPagado,
        idVenta: ventaId,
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
        const cuentaSolicitada = visitaDeEstaMesa?.cuentaSolicitada === true ||
          comandaActual?.mesaEstado?.trim().toUpperCase().replace(/_/g, ' ') === 'POR COBRAR';
        guardarVisitaSesion({
          clienteId: cliente.id,
          mesaId: mesaIdConsulta,
          pedidoId,
          ventaId,
          montoPagado: cuenta.montoPagado,
          estado: 'ACTIVA',
          cuentaSolicitada,
          mesaQr: leerQrMesa(cliente.id, mesaIdConsulta) ?? undefined,
        });
        setVisitaSesion(leerVisitaSesion(cliente.id));
      }
      if (cuenta.estadoCuenta === 'PAGADA') {
        if (!ventaId) await recuperarComprobanteMesa();
        return true;
      }
      if (!comandaActual) {
        const comprobanteRecuperado = await recuperarComprobanteMesa();
        return comprobanteRecuperado !== null;
      }
      return true;
    } catch (error) {
      setErr(error instanceof Error ? 'No se pudo actualizar tu consumo. Revisa tu conexión e inténtalo nuevamente.' : 'No se pudo actualizar tu consumo.');
      return false;
    } finally {
      setLoading(false);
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
    return () => clearInterval(t);
  }, [cargar]);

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

  async function pedirLaCuenta() {
    if (solicitudEnviandose.current) return;
    const visitaActual = cliente?.id == null ? null : leerVisitaSesion(cliente.id);
    const mesaParaCuenta = comanda?.mesaId ?? mesaIdVisita;
    if (mesaPorCobrar || visitaActual?.cuentaSolicitada) {
      solicitudEnviandose.current = true;
      setPidiendo(true);
      try {
        const estadoVerificado = await cargar();
        const visitaActualizada = cliente?.id == null ? null : leerVisitaSesion(cliente.id);
        if (visitaActualizada?.estado === 'PAGADA') {
          if (Number.isSafeInteger(visitaActualizada.ventaId) && Number(visitaActualizada.ventaId) > 0) {
            navigate(`/cliente/comprobante/${visitaActualizada.ventaId}`, {
              state: { returnTo: '/cliente/mi-consumo' },
            });
          } else {
            setModalCuenta({
              titulo: 'Boleta en preparación',
              mensaje: 'El pago ya fue confirmado. Estamos preparando el comprobante; seguirá disponible aquí y en el historial.',
            });
          }
        } else if (estadoVerificado) {
          setModalCuenta({
            titulo: 'Cuenta pendiente en Caja',
            mensaje: 'Caja ya recibió la solicitud de cuenta y todavía la está procesando. No necesitas volver a solicitarla.',
          });
        } else {
          setModalCuenta({
            titulo: 'No se pudo verificar el pago',
            mensaje: 'No pudimos actualizar el estado de tu cuenta. Inténtalo nuevamente antes de volver a solicitarla.',
          });
        }
      } finally {
        solicitudEnviandose.current = false;
        setPidiendo(false);
      }
      return;
    }
    if (!mesaParaCuenta || !token || pidiendo) return;
    solicitudEnviandose.current = true;
    setPidiendo(true);
    try {
      let cajaAbiertaResponse: Response;
      try {
        cajaAbiertaResponse = await fetch(`${API_URL}/cliente/pedidos/caja-abierta`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        setModalCuenta({
          titulo: 'No se pudo verificar Caja',
          mensaje: 'No fue posible confirmar si hay una caja abierta. Verifica tu conexión e inténtalo nuevamente.',
        });
        return;
      }

      const cajaAbiertaData = (await cajaAbiertaResponse.json().catch(() => ({}))) as {
        abierta?: boolean;
      };
      if (!cajaAbiertaResponse.ok || typeof cajaAbiertaData.abierta !== 'boolean') {
        setModalCuenta({
          titulo: 'No se pudo verificar Caja',
          mensaje: 'No fue posible confirmar si hay una caja abierta. Inténtalo nuevamente.',
        });
        return;
      }
      if (!cajaAbiertaData.abierta) {
        setModalCuenta({
          titulo: 'Caja cerrada',
          mensaje: 'En este momento no hay ninguna caja abierta. El personal debe abrir un turno de Caja antes de que puedas solicitar la cuenta o pagar.',
        });
        return;
      }

      let res: Response;
      try {
        res = await fetch(`${API_URL}/cliente/pedidos/cuenta`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ mesaId: Number(mesaParaCuenta) }),
        });
      } catch {
        setModalCuenta({
          titulo: 'Error de conexión',
          mensaje: 'No se pudo enviar la solicitud. Verifica tu conexión e inténtalo nuevamente.',
        });
        return;
      }

      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        if (body.error === 'PLATOS_PENDIENTES') {
          setModalCuenta({
            titulo: 'No se puede pedir la cuenta todavía',
            mensaje: 'Hay platos de tu pedido que siguen pendientes en cocina. La cuenta se habilitará cuando todos los platos activos de todas tus tandas aparezcan como “Listo”.',
          });
        } else if (body.error === 'YA_POR_COBRAR') {
          registrarSolicitudCuenta(Number(mesaParaCuenta));
          setModalCuenta({
            titulo: 'Cuenta pendiente en Caja',
            mensaje: 'Caja ya recibió la solicitud de cuenta y todavía la está procesando. No necesitas volver a solicitarla.',
          });
        } else if (body.error === 'NO_COMANDA_ACTIVA') {
          setModalCuenta({
            titulo: 'No hay comanda activa',
            mensaje: 'No hay una comanda activa en esta mesa.',
          });
        } else if (body.error === 'NO_CAJA_ABIERTA') {
          setModalCuenta({
            titulo: 'Caja cerrada',
            mensaje: 'Ya no hay ninguna caja abierta. El personal debe abrir un turno de Caja antes de solicitar la cuenta o registrar el pago.',
          });
        } else {
          setModalCuenta({
            titulo: 'No se pudo pedir la cuenta',
            mensaje: body.error ?? 'Inténtalo nuevamente.',
          });
        }
        return;
      }
      registrarSolicitudCuenta(Number(mesaParaCuenta));
      setModalCuenta({
        titulo: 'Solicitud enviada',
        mensaje: 'La solicitud de cuenta fue enviada.',
      });
      try {
        await cargar();
      } catch {
        setModalCuenta({
          titulo: 'Solicitud enviada',
          mensaje: 'La solicitud fue enviada, pero no se pudo actualizar el estado de la mesa.',
        });
      }
    } finally {
      solicitudEnviandose.current = false;
      setPidiendo(false);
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
  const mesaPorCobrar = comanda?.mesaEstado?.trim().toUpperCase().replace(/_/g, ' ') === 'POR COBRAR' ||
    visitaSesion?.cuentaSolicitada === true;
  const etiquetaBotonCuenta = pidiendo
    ? mesaPorCobrar ? 'Consultando estado…' : 'Enviando solicitud…'
    : mesaPorCobrar ? 'Esperando boleta' : 'Pedir la cuenta';
  const totalCuentaCliente = cuentaYaPagada
    ? miEstadoCuenta?.montoPagado ?? visitaSesion?.montoPagado ?? 0
    : miEstadoCuenta?.saldoPendiente ?? 0;
  const cantidadProductosCuenta = lineasCuenta.reduce((total, linea) => total + linea.cantidad, 0);
  const puedeSolicitarCuenta = Boolean(
    !cuentaYaPagada &&
    !sinConsumo &&
    !err &&
    (mesaPorCobrar || (comanda && miEstadoCuenta && totalCuentaCliente > 0)),
  );

  function finalizarVisita() {
    if (cliente?.id != null) limpiarVisitaSesion(cliente.id);
    clear();
    setMesaId('');
    limpiarModoCliente();
    limpiarQrValidado();
    navigate('/cliente/inicio');
  }

  function registrarSolicitudCuenta(mesaIdSolicitud: number) {
    if (cliente?.id == null) return;
    const visita = leerVisitaSesion(cliente.id) ?? {
      clienteId: cliente.id,
      mesaId: String(mesaIdSolicitud),
      pedidoId: comanda?.id ?? null,
      ventaId: null,
      montoPagado: 0,
      estado: 'ACTIVA' as const,
      cuentaSolicitada: false,
    };
    guardarVisitaSesion({ ...visita, cuentaSolicitada: true });
    setVisitaSesion(leerVisitaSesion(cliente.id));
  }

  function verBoleta() {
    if (boletaLista && ventaIdComprobante) {
      navigate(`/cliente/comprobante/${ventaIdComprobante}`, {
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
          La mesa fue liberada. {boletaLista
            ? 'Tu boleta también estará disponible desde el historial de tu perfil.'
            : 'Boleta en preparación; aparecerá aquí cuando esté disponible.'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="y-btn y-btn-hero" onClick={verBoleta}>
            Ver mi boleta
          </button>
          <button type="button" className="y-btn line" onClick={finalizarVisita}>
            Finalizar visita e ir al inicio
          </button>
          <button type="button" className="y-btn line" onClick={() => setScannerOpen(true)}>
            Escanear otra mesa disponible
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
          onScan={(_mesaId, _ambiente, codigoQr) => {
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
            {boletaLista ? 'Tu boleta' : pagoConfirmadoSinBoleta ? 'Pago confirmado' : 'Tu cuenta'}
          </h1>
          <p className="y-flow-hero__description">
            {boletaLista
              ? 'El pago está confirmado. Esta visita ya terminó.'
              : pagoConfirmadoSinBoleta
                ? 'Estamos preparando tu comprobante. No necesitas volver a solicitar el pago.'
                : 'Resumen de tu mesa y sus pagos.'}
          </p>
        </div>
        </section>

        {err && <div className="y-banner" style={{ borderColor: '#ba1a1a', background: '#ffdad6', color: '#93000a' }}>{err}</div>}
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
            {mesaPorCobrar && (
              <div className="y-banner" style={{ marginTop: 12 }}>La solicitud de cuenta está registrada para esta mesa.</div>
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
            <section style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>Forma de pago</span>
                <span className="y-chip" style={{ background: 'var(--surface-lowest)', border: '1px solid var(--border)', color: 'var(--ink)', fontSize: 12 }}>
                  {comanda.modoPagoMesa === 'POR_CONSUMO' ? 'Tu cuenta individual' : 'Cuenta única'}
                </span>
              </div>
            </section>

            {sinConsumo && (
              <div className="y-banner" style={{ marginTop: 16 }}>
                Aún no tienes pedidos en esta mesa. No tienes nada que pagar. Puedes agregar una tanda desde la carta.
              </div>
            )}

            {puedeSolicitarCuenta && (
              <button
                className="y-btn y-btn-hero"
                style={{ width: '100%', marginTop: 16 }}
                onClick={() => void pedirLaCuenta()}
                disabled={pidiendo}
                aria-busy={pidiendo || mesaPorCobrar}
              >
                {(pidiendo || mesaPorCobrar) && (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                )}
                {etiquetaBotonCuenta}
              </button>
            )}

          </div>
        ) : !cuentaYaPagada && !err && (!loading || visitaSesion) ? (
          <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
            {visitaSesion ? (
              <Ico n="alert" size={24} />
            ) : (
              <UtensilsCrossed size={26} color="#b42318" aria-hidden="true" />
            )}
            <h2 style={{ margin: '8px 0 4px', fontSize: 18 }}>
              {visitaSesion?.cuentaSolicitada
                ? 'Verificando el estado de tu pago…'
                : visitaSesion
                  ? 'Consultando el estado de tu mesa…'
                  : '¿Se te antoja algo rico?'}
            </h2>
            <p style={{ color: 'var(--muted)', margin: '0 0 16px' }}>
              {visitaSesion?.cuentaSolicitada
                ? 'Caja recibió tu solicitud. Estamos verificando el estado del pago.'
                : visitaSesion
                  ? 'Conservamos los datos de tu visita y volveremos a consultar tu comanda.'
                  : 'Explora la carta y encuentra algo que te guste. Puedes agregarlo a tu pedido cuando quieras.'}
            </p>
            {puedeSolicitarCuenta ? (
              <button
                type="button"
                className="y-btn y-btn-hero"
                onClick={() => void pedirLaCuenta()}
                disabled={pidiendo}
                aria-busy={pidiendo || mesaPorCobrar}
              >
                {(pidiendo || mesaPorCobrar) && (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                )}
                {etiquetaBotonCuenta}
              </button>
            ) : visitaSesion ? (
              <button type="button" className="y-btn line" onClick={() => void cargar()} disabled={loading}>
                {loading ? 'Actualizando…' : 'Actualizar estado'}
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

        <QrScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onScan={(_mesaId, _ambiente, codigoQr) => {
            setScannerOpen(false);
            navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
          }}
        />
        {comanda && (
          <Link className="y-cliente-mesa-prev" to="/cliente/mi-mesa">
            <ArrowLeft size={19} aria-hidden="true" />
            <span>Regresar al pedido</span>
          </Link>
        )}
      </div>
    );
  }
