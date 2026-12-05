import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBox, Loading, PageHeader } from '../../../components/ui';
import { NumericInput } from '../../../components/numeric-input';
import { Ico } from '../../../components/Icon';
import { PageHero } from '../../../components/PageHero';
import { fmtPEN, timeAgo } from '../../../lib/format';
import { listarMesas, listarOcupacion } from '../../admin/mesas/mesas-service';
import { COLOR_POR_ESTADO, type Mesa, type OcupacionMesa } from '../../admin/mesas/mesas-types';
import { listarProductos } from '../../admin/productos/productos-service';
import type { Producto } from '../../admin/productos/productos-types';
import {
  abrirPedidoMesa,
  abrirPedidoReservaMozo,
  agregarComboPedido,
  agregarLinea,
  cancelarAperturaMesaVacia,
  cerrarMesaCuentasPagadas,
  finalizarPedidoCaja,
  listarCuentasMesaMozo,
  listarCombosMozo,
  listarReservasEsperandoMozo,
  listarPedidoPorMesa,
  pedirCuenta,
  verComprobanteCuentaMozo,
  type ComprobanteData,
  type CuentaMesaMozo,
  type ComboMozo,
  type ReservaEsperandoMozo,
  type Ticket,
} from '../staff-service';
import { ComprobanteTicket } from '../caja/ComprobanteTicket';
import { ComprobanteFactura } from '../caja/ComprobanteFactura';
import { EstadoBadge } from '../../../shared/ui/EstadoBadge';
import { useRealtimePedido } from '../../../shared/hooks/useRealtimePedido';
import { StaffFeedbackModal } from '../staff-feedback-modal';
import { useReservasRefresco } from '../../../shared/hooks/useReservasRefresco';
import { MozoPlatosModal } from './mozo-platos-modal';

function tone(mesa: Mesa): string {
  return mesa.color || COLOR_POR_ESTADO[mesa.estadoOperativo] || '#d4a017';
}

type FeedbackKind = 'info' | 'warning' | 'error' | 'success';

interface MozoFeedback {
  kind: FeedbackKind;
  title: string;
  description: string;
  onRefresh?: () => Promise<void>;
}

function describirError(error: unknown, fallback: string): Omit<MozoFeedback, 'onRefresh'> {
  const raw = error instanceof Error ? error.message : '';
  const code = raw.split(':', 1)[0]?.trim().toUpperCase() ?? '';
  const known: Record<string, Omit<MozoFeedback, 'onRefresh'>> = {
    YA_POR_COBRAR: {
      kind: 'info',
      title: 'Cuenta ya solicitada',
      description: 'Esta mesa está pendiente de cobro. El cajero continuará con el pago desde Caja.',
    },
    MESA_POR_COBRAR: {
      kind: 'warning',
      title: 'Mesa pendiente de cobro',
      description: 'No se puede modificar este pedido mientras espera el cobro en Caja.',
    },
    MOZO_PEDIDO_DIGITAL: {
      kind: 'info',
      title: 'Pedido digital',
      description: 'Puedes consultar el avance, pero el cliente administra este pedido desde su dispositivo.',
    },
    PEDIDO_FACTURADO: {
      kind: 'info',
      title: 'Pedido ya cobrado',
      description: 'Este pedido ya fue cobrado. Actualiza la mesa para ver su estado actual.',
    },
    PEDIDO_ANULADO: {
      kind: 'warning',
      title: 'Pedido anulado',
      description: 'Este pedido fue anulado. Actualiza la mesa antes de continuar.',
    },
    MESA_OCUPADA: {
      kind: 'warning',
      title: 'Mesa ya ocupada',
      description: 'La mesa ya tiene un pedido activo. Actualízala para abrir la comanda actual.',
    },
    CAPACIDAD_INSUFICIENTE: {
      kind: 'warning',
      title: 'La mesa no tiene capacidad suficiente',
      description: 'Reduce el número de comensales o selecciona otra mesa.',
    },
    COMENSALES_INVALIDOS: {
      kind: 'warning',
      title: 'Revisa las cuentas individuales',
      description: 'Cada nombre debe corresponder a una persona que solicita boleta separada.',
    },
    MESA_CON_PEDIDO: {
      kind: 'warning',
      title: 'No se puede cerrar la mesa',
      description: 'Ya se registraron platos o combos. La apertura solo se puede cancelar antes de agregar pedidos.',
    },
    CANCELACION_MESA_NO_DISPONIBLE: {
      kind: 'warning',
      title: 'No se puede cancelar esta apertura',
      description: 'Actualiza la mesa y verifica que sea una apertura presencial sin reserva.',
    },
    CUENTA_NO_DISPONIBLE: {
      kind: 'warning',
      title: 'La cuenta ya no está disponible',
      description: 'Actualiza el estado de la mesa antes de volver a solicitar el cobro.',
    },
    CUENTA_NO_SOLICITADA: {
      kind: 'warning',
      title: 'Falta solicitar la cuenta',
      description: 'La Caja solo puede cobrar una cuenta individual que el mozo haya solicitado.',
    },
    PLATOS_PENDIENTES: {
      kind: 'warning',
      title: 'Hay platos pendientes',
      description: 'Cierra este pedido cuando todos los platos y combos de la cuenta estén listos.',
    },
    CIERRE_MESA_NO_DISPONIBLE: {
      kind: 'warning',
      title: 'Aún no se puede cerrar la mesa',
      description: 'Cierra todos los pedidos cuando sus platos estén listos. Además, todas las cuentas deben estar pagadas y no debe haber productos pendientes de enviar.',
    },
    PRODUCTO_NO_DISPONIBLE: {
      kind: 'warning',
      title: 'Producto no disponible',
      description: 'Ese producto ya no está disponible. Elige otro producto de la carta.',
    },
    COMBO_CLIENTE_REQUERIDO: {
      kind: 'warning',
      title: 'Asigna el combo a un comensal',
      description: 'Esta mesa está pagando por consumo. Actualiza la lista de participantes e inténtalo nuevamente.',
    },
    COMBO_NO_ENCONTRADO: {
      kind: 'warning',
      title: 'Combo no disponible',
      description: 'No encontramos ese combo. Actualiza la lista y vuelve a intentarlo.',
    },
    COMBO_NO_INICIADO: {
      kind: 'warning',
      title: 'Combo aún no vigente',
      description: 'La vigencia de este combo todavía no comienza. Elige otro combo.',
    },
    COMBO_SIN_COMPONENTES: {
      kind: 'warning',
      title: 'Combo incompleto',
      description: 'Este combo no tiene productos disponibles para preparar. Elige otro combo.',
    },
    COMBO_COMPONENTE_NO_DISPONIBLE: {
      kind: 'warning',
      title: 'Combo temporalmente no disponible',
      description: 'Uno de los productos del combo ya no está disponible. Elige otro combo.',
    },
    COMBO_FINALIZADO: {
      kind: 'warning',
      title: 'Combo vencido',
      description: 'La vigencia de este combo terminó. Actualiza la lista y elige otro.',
    },
    COMBO_INACTIVO: {
      kind: 'warning',
      title: 'Combo inactivo',
      description: 'Este combo ya no está disponible. Actualiza la lista y elige otro.',
    },
    NOT_FOUND: {
      kind: 'warning',
      title: 'Información desactualizada',
      description: 'La mesa o el pedido ya no está disponible. Actualiza el salón para continuar.',
    },
    TIPO_INVALIDO: {
      kind: 'warning',
      title: 'No se puede abrir el pedido',
      description: 'El tipo de pedido no es válido. Actualiza la mesa y vuelve a intentarlo.',
    },
    VALIDATION_ERROR: {
      kind: 'warning',
      title: 'Revisa los datos',
      description: 'Falta información o alguno de los datos no es válido. Revísalos e inténtalo nuevamente.',
    },
    NETWORK_ERROR: {
      kind: 'error',
      title: 'No se pudo conectar',
      description: 'Revisa la conexión e inténtalo nuevamente.',
    },
  };
  if (known[code]) return known[code];
  if (code.startsWith('DB_') || /failed to fetch|networkerror/i.test(raw)) {
    return {
      kind: 'error',
      title: 'No se pudo completar la acción',
      description: fallback,
    };
  }
  return {
    kind: 'error',
    title: 'No se pudo completar la acción',
    description: fallback,
  };
}

function esGestionablePorMozo(mesa: Mesa): boolean {
  return mesa.estadoOperativo === 'OCUPADA' && mesa.ocupacion?.canalOrigen === 'PRESENCIAL';
}

function tipoAtencion(mesa: Mesa): 'PRESENCIAL' | 'DIGITAL' | 'DESCONOCIDO' | null {
  if (!mesa.ocupacion) return null;
  if (mesa.ocupacion.canalOrigen === 'PRESENCIAL') return 'PRESENCIAL';
  if (mesa.ocupacion.canalOrigen === 'QR' || mesa.ocupacion.canalOrigen === 'WEB') return 'DIGITAL';
  return 'DESCONOCIDO';
}

function colorAtencion(mesa: Mesa): string | null {
  const tipo = tipoAtencion(mesa);
  if (tipo === 'PRESENCIAL') return '#0f9d83';
  if (tipo === 'DIGITAL') return '#8b5cf6';
  if (tipo === 'DESCONOCIDO') return '#6b7280';
  return null;
}

export function StaffMozoPage() {
  const [mesas, setMesas] = useState<Mesa[] | null>(null);
  const mesasRef = useRef<Mesa[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [abierta, setAbierta] = useState<Mesa | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [cargandoComanda, setCargandoComanda] = useState(false);
  const [feedback, setFeedback] = useState<MozoFeedback | null>(null);
  const [reservasMozo, setReservasMozo] = useState<ReservaEsperandoMozo[]>([]);
  const [errorReservasMozo, setErrorReservasMozo] = useState<string | null>(null);
  const [cargandoReservaId, setCargandoReservaId] = useState<number | null>(null);
  const [aperturaMesa, setAperturaMesa] = useState<Mesa | null>(null);
  const [observacionApertura, setObservacionApertura] = useState('');
  const [mostrarPlatos, setMostrarPlatos] = useState(false);

  const mostrarError = useCallback(
    (err: unknown, fallback: string, onRefresh?: () => Promise<void>) => {
      setFeedback({ ...describirError(err, fallback), onRefresh });
    },
    [],
  );

  const cargarMesas = useCallback(async () => {
    try {
      const [lista, ocupaciones] = await Promise.all([
        listarMesas({ page: 1, limit: 100, ambiente: '', estado: 'A', buscar: '' }),
        listarOcupacion(),
      ]);
      const porMesa = new Map<number, OcupacionMesa>(ocupaciones.map((ocupacion) => [ocupacion.mesaId, ocupacion]));
      const mesasActualizadas = lista.data.map((mesa) => ({ ...mesa, ocupacion: porMesa.get(mesa.id) ?? null }));
      mesasRef.current = mesasActualizadas;
      setMesas(mesasActualizadas);
      setError(null);
    } catch (e) {
      setError(describirError(e, 'No se pudo cargar el salón. Intenta actualizar el salón.').description);
    }
  }, []);

  const cargarReservasMozo = useCallback(async () => {
    try {
      setReservasMozo(await listarReservasEsperandoMozo());
      setErrorReservasMozo(null);
    } catch (e) {
      setErrorReservasMozo(describirError(e, 'No se pudieron cargar las reservas que esperan al mozo.').description);
    }
  }, []);

  useEffect(() => {
    void cargarMesas();
  }, [cargarMesas]);

  const { refrescando: _refrescandoReservasMozo } = useReservasRefresco(cargarReservasMozo, 10000);

  useEffect(() => {
    void cargarReservasMozo();
  }, [cargarReservasMozo]);

  const cargarComanda = useCallback(async (mesa: Mesa) => {
    setCargandoComanda(true);
    setTickets([]);
    try {
      const lista = await listarPedidoPorMesa(mesa.id);
      setTickets(lista.filter((p) => p.anulado === 'N'));
    } finally {
      setCargandoComanda(false);
    }
  }, []);

  const abrirComanda = useCallback(async (mesa: Mesa) => {
    setAbierta(mesa);
    try {
      await cargarComanda(mesa);
    } catch (e) {
      mostrarError(e, 'No se pudo cargar la comanda. Actualiza la mesa e inténtalo nuevamente.', async () => {
        await cargarMesas();
        await cargarComanda(mesa);
      });
    }
  }, [cargarComanda, cargarMesas, mostrarError]);

  const abrirPedidoReserva = async (solicitud: ReservaEsperandoMozo) => {
    setCargandoReservaId(solicitud.reservaId);
    try {
      await abrirPedidoReservaMozo(solicitud.reservaId);
      await Promise.all([cargarMesas(), cargarReservasMozo()]);
      const mesa = mesasRef.current.find((item) => item.id === solicitud.mesaId);
      if (mesa) {
        setAbierta(mesa);
        await cargarComanda(mesa);
      }
    } catch (e) {
      mostrarError(e, 'No se pudo iniciar el pedido de esta reserva. Actualiza la cola e inténtalo nuevamente.', async () => {
        await Promise.all([cargarMesas(), cargarReservasMozo()]);
      });
    } finally {
      setCargandoReservaId(null);
    }
  };

  const presenciales = useMemo(() => (mesas ?? []).filter(esGestionablePorMozo), [mesas]);
  const visibles = useMemo(() => {
    const q = buscar.trim().toUpperCase();
    return (mesas ?? []).filter((mesa) => {
      return !q || `${mesa.numero} ${mesa.ambiente}`.toUpperCase().includes(q);
    });
  }, [mesas, buscar]);

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHeader
        title="Atención del salón"
        sub="Consulta el estado de las mesas y sus pedidos."
      />
      <PageHero
        className="y-mozo-hero"
        ariaLabel="Resumen de atención"
        headingAs="h2"
        eyebrow="Tu siguiente prioridad"
        title={reservasMozo.length > 0 ? 'Hay reservas esperando un mozo.' : presenciales.length > 0 ? 'Hay mesas por atender.' : 'Mantén el salón en marcha.'}
        description="Toma las reservas que eligieron atención presencial o consulta el estado de las mesas."
        aside={(
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => setMostrarPlatos(true)}
          >
            <Ico n="chop" size={18} />
            Ver platos
          </button>
          </div>
        )}
      />
      {(reservasMozo.length > 0 || errorReservasMozo) && (
        <section className="card" aria-labelledby="reservas-esperando-mozo" style={{ padding: 18, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <h2 id="reservas-esperando-mozo" style={{ margin: 0, fontSize: 18 }}>Reservas esperando atención</h2>
            <button type="button" className="btn btn-ghost" onClick={() => void cargarReservasMozo()}>Actualizar</button>
          </div>
          {errorReservasMozo && <p role="alert" style={{ color: '#b42318' }}>{errorReservasMozo}</p>}
          {reservasMozo.length > 0 && (
            <div style={{ display: 'grid', gap: 10 }}>
              {reservasMozo.map((solicitud) => (
                <article key={solicitud.reservaId} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderTop: '1px solid var(--line2)', paddingTop: 10 }}>
                  <div>
                    <strong>{solicitud.cliente}</strong>
                    <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                      Reserva #{solicitud.reservaId} · Mesa {solicitud.mesa} · {solicitud.comensales} comensales · {solicitud.hora}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={cargandoReservaId !== null}
                    onClick={() => void abrirPedidoReserva(solicitud)}
                  >
                    {cargandoReservaId === solicitud.reservaId ? 'Abriendo pedido…' : 'Tomar pedido'}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      <div className="y-search" style={{ marginBottom: 14 }}>
        <Ico n="search" size={18} />
        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar mesa o ambiente"
        />
      </div>
      {error && <ErrorBox msg={error} retry={cargarMesas} />}
      {mesas === null && !error && <Loading text="Cargando salón..." />}
      {mesas?.length === 0 && !error && (
        <div className="card" style={{ padding: 32, textAlign: 'center' }}>
          <Ico n="chair" size={40} />
          <h3 style={{ margin: '8px 0 0' }}>Sin mesas registradas</h3>
          <p style={{ color: 'var(--text-muted)' }}>Cuando existan mesas activas aparecerán aquí.</p>
        </div>
      )}
      {visibles.length > 0 && !error && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 14 }}>
          {visibles.map((m) => (
            <button
              key={m.id}
              className={`ys-mesa card${tipoAtencion(m) === 'PRESENCIAL' ? ' ys-mesa--presencial' : tipoAtencion(m) === 'DIGITAL' ? ' ys-mesa--digital' : tipoAtencion(m) === 'DESCONOCIDO' ? ' ys-mesa--unknown' : ''}`}
              style={{
                ['--tone' as string]: tone(m),
                ['--channel-tone' as string]: colorAtencion(m) ?? 'transparent',
                textAlign: 'left',
                cursor: 'pointer',
              }}
              onClick={() => {
                if (m.estadoOperativo === 'LIBRE') {
                  setObservacionApertura('');
                  setAperturaMesa(m);
                  return;
                }
                void abrirComanda(m);
              }}
            >
              <div className="n">{m.numero}</div>
              <p style={{ margin: '10px 0 2px', color: tone(m), fontWeight: 700, fontSize: 12 }}>{m.estadoOperativo}</p>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>{m.ambiente}</p>
              {m.estadoOperativo === 'LIBRE' && (
                <span style={{ display: 'block', marginTop: 12, color: '#c9a45c', fontWeight: 800, fontSize: 13 }}>
                  Abrir mesa
                </span>
              )}
              {m.ocupacion && (
                <div style={{ marginTop: 10, display: 'grid', gap: 4, fontSize: 12 }}>
                  <span className={`y-mozo-channel y-mozo-channel--${m.ocupacion.canalOrigen?.toLowerCase() ?? 'unknown'}`}>
                    {m.ocupacion.canalOrigen === 'PRESENCIAL'
                      ? esGestionablePorMozo(m)
                        ? 'Presencial · Gestionable'
                        : 'Presencial · Cuenta solicitada'
                      : m.ocupacion.canalOrigen
                        ? `${m.ocupacion.canalOrigen} · Solo seguimiento`
                        : 'Canal sin identificar · Solo seguimiento'}
                  </span>
                  <strong>{m.ocupacion.pedido}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {m.ocupacion.canalOrigen === 'PRESENCIAL'
                      ? `${m.ocupacion.items} productos`
                      : `${m.ocupacion.comensales} comensales · ${m.ocupacion.items} productos`}
                  </span>
                  <span style={{ fontWeight: 700 }}>{fmtPEN(m.ocupacion.total)}</span>
                </div>
              )}
            </button>
          ))}
        </div>
      )}
      {!error && mesas !== null && mesas.length > 0 && visibles.length === 0 && (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <h3 style={{ margin: 0 }}>No encontramos mesas</h3>
          <p style={{ color: 'var(--text-muted)', margin: '8px 0 14px' }}>
            Cambia el texto de búsqueda.
          </p>
          <button
            className="btn btn-ghost"
            onClick={() => setBuscar('')}
          >
            Mostrar todas las mesas
          </button>
        </div>
      )}

      {aperturaMesa && (
        <AbrirMesaModal
          mesa={aperturaMesa}
          observacion={observacionApertura}
          onObservacion={setObservacionApertura}
          onClose={() => setAperturaMesa(null)}
          onConfirmar={async (nombresCuentas) => {
            try {
              const nuevo = await abrirPedidoMesa(
                aperturaMesa.id,
                observacionApertura,
                nombresCuentas,
              );
              await cargarMesas();
              setAperturaMesa(null);
              setTickets([nuevo]);
              await abrirComanda(mesasRef.current.find((mesa) => mesa.id === aperturaMesa.id) ?? aperturaMesa);
            } catch (e) {
              mostrarError(e, 'No se pudo abrir la mesa. Actualiza el salón e inténtalo nuevamente.', cargarMesas);
            }
          }}
        />
      )}

      {abierta && (
        <MozoDetalles
          mesa={abierta}
          tickets={tickets}
          cargando={cargandoComanda}
          onClose={() => setAbierta(null)}
          onRefrescar={() => void abrirComanda(abierta)}
          onAgregar={async (pedidoId, productoId, cantidad, nota, clienteId) => {
            const nuevo = await agregarLinea(pedidoId, productoId, cantidad, nota, clienteId);
            setTickets((prev) => prev.map((p) => (p.id === nuevo.id ? nuevo : p)));
          }}
          onAgregarCombo={async (pedidoId, comboId, cantidad, nota, clienteId) => {
            const nuevo = await agregarComboPedido(pedidoId, comboId, cantidad, nota, clienteId);
            setTickets((prev) => prev.map((p) => (p.id === nuevo.id ? nuevo : p)));
          }}
          onSolicitarApertura={() => {
            setObservacionApertura('');
            setAbierta(null);
            setAperturaMesa(abierta);
          }}
          onCerrarApertura={async (pedidoId) => {
            try {
              await cancelarAperturaMesaVacia(pedidoId);
              setAbierta(null);
              setTickets([]);
              await cargarMesas();
              setFeedback({
                kind: 'success',
                title: 'Mesa cerrada',
                description: 'La apertura fue cancelada y la mesa quedó libre.',
              });
            } catch (err) {
              mostrarError(err, 'No se pudo cerrar la mesa. Actualiza el salón e inténtalo nuevamente.', async () => {
                await cargarMesas();
                await cargarComanda(abierta);
              });
            }
          }}
          onFinalizarPedidoParticipante={async (pedidoId, clienteId) => {
            try {
              await finalizarPedidoCaja(pedidoId, clienteId);
              await cargarComanda(abierta);
              await cargarMesas();
              setFeedback({
                kind: 'success',
                title: 'Pedido cerrado',
                description: 'La persona ya no podrá agregar más platos. El cobro se realiza desde Caja.',
              });
            } catch (error) {
              mostrarError(error, 'No se pudo cerrar el pedido. Actualiza el estado e inténtalo nuevamente.', async () => {
                await cargarMesas();
                await cargarComanda(abierta);
              });
            }
          }}
          onCerrarMesaFinal={async (pedidoId) => {
            try {
              await cerrarMesaCuentasPagadas(pedidoId);
              setAbierta(null);
              setTickets([]);
              await cargarMesas();
              setFeedback({
                kind: 'success',
                title: 'Mesa cerrada',
                description: 'Todas las cuentas están pagadas y la mesa quedó libre.',
              });
            } catch (error) {
              mostrarError(error, 'No se pudo cerrar la mesa. Actualiza el estado e inténtalo nuevamente.');
            }
          }}
          onPedirCuenta={async (pedidoId) => {
            try {
              await pedirCuenta(pedidoId);
              await cargarMesas();
              setFeedback({
                kind: 'success',
                title: 'Cuenta solicitada',
                description: 'La mesa quedó pendiente de cobro. El cajero continuará con el pago desde Caja.',
              });
            } catch (e) {
              mostrarError(e, 'No se pudo solicitar la cuenta. Actualiza la mesa e inténtalo nuevamente.', async () => {
                await cargarMesas();
                await cargarComanda(abierta);
              });
            }
          }}
          onError={(err) => mostrarError(err, 'No se pudo agregar el producto o combo. Revisa la comanda e inténtalo nuevamente.', async () => {
            await cargarMesas();
            await cargarComanda(abierta);
          })}
        />
      )}
      {feedback && (
        <StaffFeedbackModal
          feedback={feedback}
          onClose={() => setFeedback(null)}
          onAction={feedback.onRefresh}
          actionLabel="Actualizar mesa"
          closeLabel={feedback.title === 'Aún no se puede cerrar la mesa' ? 'Cerrar' : undefined}
          actionErrorMessage={(error) => describirError(error, 'No se pudo actualizar. Inténtalo nuevamente.').description}
        />
      )}
      {mostrarPlatos && <MozoPlatosModal onClose={() => setMostrarPlatos(false)} />}
    </div>
  );
}

function AbrirMesaModal({
  mesa,
  observacion,
  onObservacion,
  onClose,
  onConfirmar,
}: {
  mesa: Mesa;
  observacion: string;
  onObservacion: (value: string) => void;
  onClose: () => void;
  onConfirmar: (nombresCuentas: string[]) => Promise<void>;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [cuentasSeparadas, setCuentasSeparadas] = useState(0);
  const [nombres, setNombres] = useState<string[]>([]);
  const cuentasValidas = cuentasSeparadas >= 1 && cuentasSeparadas <= mesa.capacidad;
  const nombresValidos = cuentasValidas
    && nombres.length === cuentasSeparadas
    && nombres.every((nombre) => nombre.trim().length > 0);

  const cambiarCuentasSeparadas = (cantidad: number) => {
    const nuevaCantidad = Math.max(0, Math.min(mesa.capacidad, cantidad));
    setCuentasSeparadas(nuevaCantidad);
    setNombres((actuales) =>
      Array.from({ length: nuevaCantidad }, (_, index) => actuales[index] ?? ''),
    );
  };

  return (
    <div
      className="ys-veil"
      style={{ position: 'fixed', inset: 0, zIndex: 75, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,.38)', padding: 16 }}
      onClick={onClose}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="abrir-mesa-title"
        style={{ width: 'min(520px, 96vw)', padding: 22 }}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="ys-mesa" style={{ ['--tone' as string]: tone(mesa), padding: 0 }}>
            <div className="n" style={{ width: 48, height: 48, fontSize: 18 }}>{mesa.numero}</div>
          </div>
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>{mesa.ambiente}</p>
            <h3 id="abrir-mesa-title" style={{ margin: '2px 0 0' }}>Abrir mesa {mesa.numero}</h3>
          </div>
        </div>

        <div style={{ marginTop: 20, display: 'grid', gap: 16 }}>
          <div>
            <label htmlFor="cuentas-separadas" style={{ display: 'block', marginBottom: 8, fontWeight: 700 }}>
              Número de cuentas
            </label>
            <NumericInput
              id="cuentas-separadas"
              className="input"
              min={1}
              max={mesa.capacidad}
              step={1}
              value={cuentasSeparadas}
              onChange={(event) => cambiarCuentasSeparadas(Math.trunc(Number(event.target.value) || 0))}
              style={{ width: 120 }}
            />
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
              Asigna al menos una cuenta, hasta un máximo de {mesa.capacidad} según la capacidad de la mesa, y registra su nombre.
            </p>
          </div>

          {cuentasSeparadas > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              {nombres.map((nombre, index) => (
                <label key={index} style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 }}>
                  Cuenta {index + 1}
                  <input
                    className="input"
                    value={nombre}
                    maxLength={80}
                    onChange={(event) => setNombres((actuales) =>
                      actuales.map((actual, nombreIndex) => nombreIndex === index ? event.target.value : actual),
                    )}
                    placeholder={`Nombre de la cuenta ${index + 1}`}
                  />
                </label>
              ))}
            </div>
          )}

          <div>
            <label htmlFor="observacion-mesa" style={{ display: 'block', marginBottom: 8, fontWeight: 700 }}>
              Observación <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> (opcional)</span>
            </label>
            <input
              id="observacion-mesa"
              className="input"
              value={observacion}
              maxLength={200}
              onChange={(event) => onObservacion(event.target.value)}
              placeholder="Ej.: cumpleaños, mesa cerca de la ventana"
              style={{ width: '100%' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button
            type="button"
            className="btn btn-gold"
            disabled={confirmando || !nombresValidos}
            onClick={() => {
              setConfirmando(true);
              void onConfirmar(nombres.map((nombre) => nombre.trim())).finally(() => setConfirmando(false));
            }}
          >
            {confirmando ? 'Abriendo…' : 'Abrir mesa y elegir platos'}
          </button>
        </div>
      </div>
    </div>
  );
}

function MozoDetalles({
  mesa,
  tickets,
  cargando,
  onClose,
  onRefrescar,
  onAgregar,
  onAgregarCombo,
  onSolicitarApertura,
  onCerrarApertura,
  onFinalizarPedidoParticipante,
  onCerrarMesaFinal,
  onPedirCuenta,
  onError,
}: {
  mesa: Mesa;
  tickets: Ticket[];
  cargando: boolean;
  onClose: () => void;
  onRefrescar: () => void;
  onAgregar: (pedidoId: number, productoId: number, cantidad: number, nota: string, clienteId?: number) => Promise<void>;
  onAgregarCombo: (pedidoId: number, comboId: number, cantidad: number, nota: string, clienteId?: number) => Promise<void>;
  onSolicitarApertura: () => void;
  onCerrarApertura: (pedidoId: number) => Promise<void>;
  onFinalizarPedidoParticipante: (pedidoId: number, clienteId: number) => Promise<void>;
  onCerrarMesaFinal: (pedidoId: number) => Promise<void>;
  onPedirCuenta: (pedidoId: number) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const activos = tickets.filter((t) => t.anulado === 'N' && t.facturado === 'N');
  const activo = activos[0];
  const [pickerAbierto, setPickerAbierto] = useState<'PRODUCTOS' | 'COMBOS'>('PRODUCTOS');
  const [tandaProductos, setTandaProductos] = useState<Array<{ id: number; nombre: string; cantidad: number; nota: string; clienteId?: number; precio: number }>>([]);
  const [tandaCombos, setTandaCombos] = useState<Array<{ id: number; nombre: string; cantidad: number; nota: string; clienteId?: number; precio: number }>>([]);
  const [clienteBorradorId, setClienteBorradorId] = useState<number | null>(null);
  const [enviandoTanda, setEnviandoTanda] = useState(false);
  const [confirmarCuenta, setConfirmarCuenta] = useState(false);
  const [confirmarCerrarMesa, setConfirmarCerrarMesa] = useState(false);
  const [cerrandoMesa, setCerrandoMesa] = useState(false);
  const [verEstado, setVerEstado] = useState(false);
  const [cuentas, setCuentas] = useState<CuentaMesaMozo[]>([]);
  const [cuentaDetalleId, setCuentaDetalleId] = useState<number | null>(null);
  const [cargandoCuentas, setCargandoCuentas] = useState(false);
  const [errorCuentas, setErrorCuentas] = useState<string | null>(null);
  const [errorComprobante, setErrorComprobante] = useState<string | null>(null);
  const [finalizandoPedidoClienteId, setFinalizandoPedidoClienteId] = useState<number | null>(null);
  const [pedidoPorConfirmar, setPedidoPorConfirmar] = useState<{ pedidoId: number; clienteId: number; nombre: string } | null>(null);
  const [cargandoComprobanteCuentaId, setCargandoComprobanteCuentaId] = useState<number | null>(null);
  const [comprobanteCuenta, setComprobanteCuenta] = useState<{
    ventaId: number;
    tipoDocumento: '01' | '03';
    data: ComprobanteData;
  } | null>(null);
  const pedidoDigital = activo?.canalOrigen === 'QR' || activo?.canalOrigen === 'WEB';
  const puedeAgregar = Boolean(activo && !pedidoDigital && mesa.estadoOperativo !== 'POR COBRAR');
  const tienePedidosEnCocina = Boolean(
    (activo?.detalles ?? []).some((detalle) => detalle.estadoRegistro !== 'I') ||
    (activo?.combos ?? []).length > 0,
  );
  const detallesActivos = activos.flatMap((pedido) =>
    (pedido.detalles ?? [])
      .filter((detalle) => detalle.estadoRegistro === 'A' && detalle.estadoPreparacion !== 'A')
      .map((detalle) => ({ pedido, detalle })),
  );
  const aperturaVacia = Boolean(
    activo &&
    !pedidoDigital &&
    mesa.estadoOperativo !== 'POR COBRAR' &&
    !tienePedidosEnCocina,
  );
  const participantes = activo?.participantes?.filter((participante) => participante.esComensalTemporal) ?? [];
  const participantesSinCuentaPendientes = (activo?.participantes ?? []).filter((participante) =>
    participante.pedidoFinalizado !== true &&
    !cuentas.some((cuenta) => cuenta.clienteId === participante.clienteId),
  );
  const participanteTieneConsumoSinCuenta = (clienteId: number) =>
    Number(activo?.participantes?.find((participante) => participante.clienteId === clienteId)?.consumoEstimado ?? 0) > 0 ||
    (activo?.detalles ?? []).some((detalle) =>
      detalle.estadoRegistro !== 'I' &&
      detalle.estadoPreparacion !== 'A' &&
      (detalle.clienteId === clienteId || detalle.cuentaClienteId === clienteId),
    ) ||
    (activo?.combos ?? []).some((combo) =>
      combo.clienteId === clienteId || combo.cuentaClienteId === clienteId,
    );
  const requiereAsignacion = activo?.modoPagoMesa === 'POR_CONSUMO';
  const borradorProductoSeleccionado = tandaProductos.filter((linea) =>
    clienteBorradorId === null ? linea.clienteId === undefined : linea.clienteId === clienteBorradorId,
  );
  const borradorComboSeleccionado = tandaCombos.filter((linea) =>
    clienteBorradorId === null ? linea.clienteId === undefined : linea.clienteId === clienteBorradorId,
  );
  const cuentasPagadas = cuentas.length > 0 && cuentas.every((cuenta) => cuenta.estadoCuenta === 'PAGADA');
  const hayBorrador = tandaProductos.length > 0 || tandaCombos.length > 0;
  const platosListos = detallesActivos.every(({ detalle }) => detalle.estadoPreparacion === 'L');
  const todosLosPedidosCerrados = Boolean(
    (activo?.participantes?.length ?? 0) > 0 &&
    activo?.participantes?.every((participante) => participante.pedidoFinalizado === true),
  );
  const noHayOtrosPedidosActivos = activos.length === 1;
  const puedeCerrarMesaFinal = Boolean(
    requiereAsignacion &&
    noHayOtrosPedidosActivos &&
    cuentasPagadas &&
    platosListos &&
    todosLosPedidosCerrados &&
    tandaProductos.length === 0 &&
    tandaCombos.length === 0,
  );
  const estadoMesaModal = puedeCerrarMesaFinal
    ? { clase: 'is-green', texto: 'Todo cobrado' }
    : !todosLosPedidosCerrados
      ? { clase: 'is-yellow', texto: 'Pedidos por finalizar' }
      : tienePedidosEnCocina && !platosListos
        ? { clase: 'is-yellow', texto: 'Con pedidos en cocina' }
        : tienePedidosEnCocina
          ? { clase: 'is-blue', texto: 'Platos listos' }
          : { clase: 'is-blue', texto: 'Apertura sin pedidos' };
  const nombreParticipante = (clienteId?: number) =>
    participantes.find((participante) => participante.clienteId === clienteId)?.nombre ?? '';
  const antiguedadPedido = activo ? timeAgo(activo.fecha) : '';
  const cuentaDetalle = cuentas.find((cuenta) => cuenta.idCuenta === cuentaDetalleId) ?? null;
  const abrirComprobanteCuenta = async (cuenta: CuentaMesaMozo) => {
    if (!activo || cuenta.idVenta === null) return;
    setCargandoComprobanteCuentaId(cuenta.idCuenta);
    setErrorComprobante(null);
    try {
      const comprobante = await verComprobanteCuentaMozo(activo.id, cuenta.idCuenta);
      const tipoDocumento = comprobante.venta?.['tipodocumento'];
      if (tipoDocumento !== '01' && tipoDocumento !== '03') {
        throw new Error('TIPO_COMPROBANTE_NO_DISPONIBLE');
      }
      setComprobanteCuenta({ ventaId: cuenta.idVenta, tipoDocumento, data: comprobante });
      setVerEstado(false);
    } catch (error) {
      setErrorComprobante(
        error instanceof Error && error.message !== 'TIPO_COMPROBANTE_NO_DISPONIBLE'
          ? error.message
          : 'No se pudo identificar el tipo de comprobante. Inténtalo nuevamente.',
      );
    } finally {
      setCargandoComprobanteCuentaId(null);
    }
  };

  useEffect(() => {
    if (requiereAsignacion) {
      if (!participantes.some((participante) => participante.clienteId === clienteBorradorId)) {
        setClienteBorradorId(participantes[0]?.clienteId ?? null);
      }
    } else if (
      clienteBorradorId !== null &&
      !participantes.some((participante) => participante.clienteId === clienteBorradorId)
    ) {
      setClienteBorradorId(null);
    }
  }, [activo?.id, clienteBorradorId, participantes, requiereAsignacion]);

  const cargarCuentas = useCallback(async (silencioso = false) => {
    if (!activo || !requiereAsignacion) return;
    if (!silencioso) {
      setCargandoCuentas(true);
      setErrorCuentas(null);
    }
    try {
      setCuentas(await listarCuentasMesaMozo(activo.id));
      setErrorCuentas(null);
    } catch (error) {
      setErrorCuentas(describirError(error, 'No se pudo cargar el estado de las cuentas.').description);
    } finally {
      if (!silencioso) setCargandoCuentas(false);
    }
  }, [activo?.id, requiereAsignacion]);

  useEffect(() => {
    if (!verEstado || !requiereAsignacion) return;
    void cargarCuentas();
    const intervalId = window.setInterval(() => void cargarCuentas(true), 5000);
    return () => window.clearInterval(intervalId);
  }, [verEstado, requiereAsignacion, cargarCuentas]);

  const enviarTanda = async () => {
    if (!activo || tandaProductos.length === 0 && tandaCombos.length === 0) return;
    setEnviandoTanda(true);
    try {
      for (const linea of tandaProductos) {
        await onAgregar(activo.id, linea.id, linea.cantidad, linea.nota, linea.clienteId);
        setTandaProductos((prev) => prev.filter((item) => item !== linea));
      }
      for (const linea of tandaCombos) {
        await onAgregarCombo(activo.id, linea.id, linea.cantidad, linea.nota, linea.clienteId);
        setTandaCombos((prev) => prev.filter((item) => item !== linea));
      }
      onRefrescar();
    } catch (error) {
      onError(error);
    } finally {
      setEnviandoTanda(false);
    }
  };

  const actualizarCantidad = (tipo: 'PRODUCTO' | 'COMBO', index: number, cantidad: number) => {
    if (tipo === 'PRODUCTO') {
      setTandaProductos((prev) => prev.map((linea, i) => i === index ? { ...linea, cantidad } : linea));
    } else {
      setTandaCombos((prev) => prev.map((linea, i) => i === index ? { ...linea, cantidad } : linea));
    }
  };

  useRealtimePedido(activo?.id ?? null, () => {
    void onRefrescar();
    void cargarCuentas(true);
  });

  return (
    <div className="ys-veil" style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }} onClick={onClose}>
      <div className="card mozo-order-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="mozo-mesa-title">
        <header className="mozo-order-header">
          <div className="ys-mesa" style={{ ['--tone' as string]: tone(mesa), padding: 0 }}>
            <div className="n" style={{ width: 44, height: 44, fontSize: 18 }}>{mesa.numero}</div>
          </div>
          <div style={{ flex: 1 }}>
            <h3 id="mozo-mesa-title" style={{ margin: 0 }}>Mesa {mesa.numero}</h3>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>{mesa.ambiente} · {mesa.capacidad} pax</p>
          </div>
          {activo && <span className="ys-status">{activo.numero} · {activo.modoPagoMesa === 'POR_CONSUMO' ? 'Cuentas individuales' : 'Cuenta única'}</span>}
          <button className="btn btn-ghost" onClick={onClose}>Cerrar</button>
        </header>

        {cargando && <Loading text="Cargando comanda..." compact />}
        {!cargando && activos.length === 0 && mesa.estadoOperativo === 'LIBRE' && (
          <div style={{ marginTop: 18 }}>
            <button className="btn btn-gold" onClick={onSolicitarApertura}>Abrir mesa</button>
          </div>
        )}

        {!cargando && activo && (
          <>
            <div className="mozo-order-summary">
              <span className={`y-mozo-channel y-mozo-channel--${pedidoDigital ? activo.canalOrigen.toLowerCase() : 'presencial'}`}>
                {pedidoDigital ? `Pedido ${activo.canalOrigen}` : 'Atención presencial'}
              </span>
              {antiguedadPedido !== 'ahora mismo' && <span>{antiguedadPedido}</span>}
              <strong>Total actual {fmtPEN(activo.total)}</strong>
            </div>

            {puedeAgregar ? (
              <div className="mozo-order-grid">
                <section className="mozo-catalog-panel">
                  <div className="mozo-catalog-tabs" role="tablist" aria-label="Tipo de carta">
                    <button type="button" className={`btn ${pickerAbierto === 'PRODUCTOS' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setPickerAbierto('PRODUCTOS')}>Platos</button>
                    <button type="button" className={`btn ${pickerAbierto === 'COMBOS' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setPickerAbierto('COMBOS')}>Combos</button>
                  </div>
                  {pickerAbierto === 'PRODUCTOS' ? (
                    <ProductosPicker
                      participantes={participantes}
                      requiereAsignacion={requiereAsignacion}
                      clienteId={clienteBorradorId ?? undefined}
                      onAgregarTanda={(id, nombre, cantidad, nota, clienteId, precio) =>
                        setTandaProductos((prev) => [...prev, { id, nombre, cantidad, nota, clienteId, precio }])
                      }
                    />
                  ) : (
                    <CombosPicker
                      participantes={participantes}
                      requiereAsignacion={requiereAsignacion}
                      clienteId={clienteBorradorId ?? undefined}
                      onAgregarTanda={(id, nombre, cantidad, nota, clienteId, precio) =>
                        setTandaCombos((prev) => [...prev, { id, nombre, cantidad, nota, clienteId, precio }])
                      }
                    />
                  )}
                </section>

                <section className="mozo-draft-panel" aria-label="Comanda por enviar">
                  {participantes.length > 0 && (
                    <div className="mozo-draft-clients" aria-label="Cliente del borrador">
                      {!requiereAsignacion && (
                        <button
                          type="button"
                          className={`mozo-draft-client mozo-draft-client--color-5 ${clienteBorradorId === null ? 'is-active' : ''}`}
                          disabled={enviandoTanda}
                          onClick={() => setClienteBorradorId(null)}
                        >
                          Compartido
                        </button>
                      )}
                      {participantes.map((participante, index) => (
                        <button
                          type="button"
                          key={participante.clienteId}
                          className={`mozo-draft-client mozo-draft-client--color-${index % 6} ${clienteBorradorId === participante.clienteId ? 'is-active' : ''}`}
                          disabled={enviandoTanda}
                          onClick={() => setClienteBorradorId(participante.clienteId)}
                        >
                          {participante.nombre}
                          <span>
                            {tandaProductos.filter((linea) => linea.clienteId === participante.clienteId).length +
                              tandaCombos.filter((linea) => linea.clienteId === participante.clienteId).length}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mozo-draft-heading">
                    <div>
                      <h4 style={{ margin: 0 }}>
                        Comanda{clienteBorradorId !== null ? ` · ${nombreParticipante(clienteBorradorId)}` : ''}
                      </h4>
                      <small>{borradorProductoSeleccionado.length + borradorComboSeleccionado.length} línea(s) por enviar</small>
                    </div>
                  </div>
                  <div className="mozo-draft-lines">
                    {borradorProductoSeleccionado.length === 0 && borradorComboSeleccionado.length === 0 && (
                      <p className="mozo-empty-draft">Selecciona platos o combos de la carta para agregarlos.</p>
                    )}
                    {borradorProductoSeleccionado.map((linea) => {
                      const index = tandaProductos.indexOf(linea);
                      return <div className="mozo-draft-line" key={`p-${linea.id}-${index}`}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong>{linea.nombre}</strong>
                          {linea.clienteId && <small>{nombreParticipante(linea.clienteId)}</small>}
                        </div>
                        <div className="mozo-quantity-control">
                          <button type="button" disabled={enviandoTanda} aria-label={`Reducir ${linea.nombre}`} onClick={() => actualizarCantidad('PRODUCTO', index, Math.max(1, linea.cantidad - 1))}>−</button>
                          <span>{linea.cantidad}</span>
                          <button type="button" disabled={enviandoTanda} aria-label={`Aumentar ${linea.nombre}`} onClick={() => actualizarCantidad('PRODUCTO', index, linea.cantidad + 1)}>+</button>
                        </div>
                        <strong>{fmtPEN(linea.precio * linea.cantidad)}</strong>
                        <button type="button" className="btn btn-ghost" disabled={enviandoTanda} aria-label={`Quitar ${linea.nombre}`} onClick={() => setTandaProductos((prev) => prev.filter((_, i) => i !== index))}>×</button>
                      </div>;
                    })}
                    {borradorComboSeleccionado.map((linea) => {
                      const index = tandaCombos.indexOf(linea);
                      return <div className="mozo-draft-line" key={`c-${linea.id}-${index}`}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong>{linea.nombre} <small>Combo</small></strong>
                          {linea.clienteId && <small>{nombreParticipante(linea.clienteId)}</small>}
                        </div>
                        <div className="mozo-quantity-control">
                          <button type="button" disabled={enviandoTanda} aria-label={`Reducir ${linea.nombre}`} onClick={() => actualizarCantidad('COMBO', index, Math.max(1, linea.cantidad - 1))}>−</button>
                          <span>{linea.cantidad}</span>
                          <button type="button" disabled={enviandoTanda} aria-label={`Aumentar ${linea.nombre}`} onClick={() => actualizarCantidad('COMBO', index, linea.cantidad + 1)}>+</button>
                        </div>
                        <strong>{fmtPEN(linea.precio * linea.cantidad)}</strong>
                        <button type="button" className="btn btn-ghost" disabled={enviandoTanda} aria-label={`Quitar ${linea.nombre}`} onClick={() => setTandaCombos((prev) => prev.filter((_, i) => i !== index))}>×</button>
                      </div>;
                    })}
                  </div>
                  <div className="mozo-draft-total">
                    <span>Subtotal de {clienteBorradorId !== null ? nombreParticipante(clienteBorradorId) : 'esta tanda'}</span>
                    <strong>{fmtPEN(
                      [...borradorProductoSeleccionado, ...borradorComboSeleccionado]
                        .reduce((total, linea) => total + linea.precio * linea.cantidad, 0),
                    )}</strong>
                  </div>
                </section>
              </div>
            ) : (
              <section className="mozo-status-summary">
                <h4>Pedido registrado</h4>
                {activo.detalles?.map((detalle) => (
                  <div className="y-line" key={detalle.id} style={{ padding: '8px 0' }}>
                    <span style={{ flex: 1 }}>{detalle.cantidad}× {detalle.producto}</span>
                    <EstadoBadge estado={detalle.estadoPreparacion} size="md" />
                  </div>
                ))}
                {mesa.estadoOperativo === 'POR COBRAR' && <p>Cuenta única solicitada; Caja continuará con el cobro.</p>}
              </section>
            )}

            <footer className="mozo-order-actions">
              {puedeAgregar && (tandaProductos.length > 0 || tandaCombos.length > 0) && <button className="btn btn-gold" disabled={enviandoTanda} onClick={() => void enviarTanda()}>
                {enviandoTanda ? 'Enviando…' : 'Enviar a cocina'}
              </button>}
              {!pedidoDigital && <button className="btn btn-ghost" onClick={() => {
                setVerEstado(true);
              }}>Cuenta y mesa</button>}
            </footer>
          </>
        )}

        {confirmarCuenta && activo && (
          <div className="mozo-confirm-panel" role="dialog" aria-modal="true" aria-labelledby="confirmar-cuenta-title">
            <h4 id="confirmar-cuenta-title">¿Solicitar la cuenta única?</h4>
            <p>La mesa quedará pendiente de cobro en Caja.</p>
            <div>
              <button className="btn btn-ghost" onClick={() => setConfirmarCuenta(false)}>Volver</button>
              <button className="btn btn-gold" onClick={() => {
                setConfirmarCuenta(false);
                void onPedirCuenta(activo.id);
              }}>Confirmar solicitud</button>
            </div>
          </div>
        )}

      </div>

      {verEstado && activo && (
        <div className="mozo-status-veil" onClick={() => setVerEstado(false)}>
          <section className="card mozo-status-modal" role="dialog" aria-modal="true" aria-labelledby="mozo-status-title" onClick={(event) => event.stopPropagation()}>
            <header className="mozo-status-header">
              <div className="mozo-status-heading">
                <h3 id="mozo-status-title" style={{ margin: 0 }}>Cuenta y mesa · Mesa {mesa.numero}</h3>
                <div className="mozo-status-subtopics">
                  <span><strong>Consumo:</strong> {requiereAsignacion ? 'Cuentas individuales' : 'Cuenta única'}</span>
                  <span><strong>Mesa:</strong> <b className={`mozo-mesa-state ${estadoMesaModal.clase}`}>{estadoMesaModal.texto}</b></span>
                </div>
              </div>
              <button
                type="button"
                className="mozo-status-close"
                aria-label="Cerrar cuenta y mesa"
                onClick={() => setVerEstado(false)}
              >
                ×
              </button>
            </header>
            {requiereAsignacion ? (
              <>
                {cargandoCuentas && <Loading text="Cargando cuentas…" compact />}
                {errorCuentas && <ErrorBox msg={errorCuentas} />}
                {errorComprobante && <ErrorBox msg={errorComprobante} />}
                {!cargandoCuentas && !errorCuentas && cuentas.length === 0 && (
                  <p>No hay cuentas creadas todavía. Se abrirán al agregar el primer plato o combo de cada persona.</p>
                )}
                <div className="mozo-account-list">
                  <div className="mozo-account-row mozo-account-row--heading">
                    <strong>Cliente</strong>
                    <strong>Acción</strong>
                  </div>
                  {cuentas.map((cuenta) => {
                    const platosActivos = cuenta.items.filter((item) => item.estadoPreparacion !== 'A');
                    const participante = activo.participantes?.find((item) => item.clienteId === cuenta.clienteId);
                    const pedidoNoFinalizado = participante?.pedidoFinalizado !== true;
                    const cuentaListaParaCerrar = platosActivos.length === 0 ||
                      platosActivos.every((item) => item.estadoPreparacion === 'L');
                    const botonCerrarPedido = pedidoNoFinalizado && (
                      <button
                        type="button"
                        className={`btn mozo-account-action ${cuenta.saldoPendiente > 0 ? 'mozo-account-action--request' : 'mozo-account-action--blocked'}`}
                        disabled={finalizandoPedidoClienteId === cuenta.clienteId ||
                          !cuentaListaParaCerrar ||
                          (cuenta.saldoPendiente <= 0 && platosActivos.length > 0)}
                        aria-disabled={!cuentaListaParaCerrar ||
                          (cuenta.saldoPendiente <= 0 && platosActivos.length > 0)}
                        title={!cuentaListaParaCerrar
                          ? 'Todos los platos de esta cuenta deben estar listos.'
                          : cuenta.saldoPendiente <= 0 && platosActivos.length > 0
                            ? 'Esta cuenta no tiene saldo pendiente.'
                            : undefined}
                        onClick={() => setPedidoPorConfirmar({
                          pedidoId: activo.id,
                          clienteId: cuenta.clienteId,
                          nombre: cuenta.nombre,
                        })}
                      >
                        {finalizandoPedidoClienteId === cuenta.clienteId ? 'Cerrando…' : 'Cerrar pedido'}
                      </button>
                    );
                    return (
                    <div className="mozo-account-row" key={cuenta.idCuenta}>
                      <strong>{cuenta.nombre}</strong>
                      <div className="mozo-account-row-actions">
                        <button type="button" className="btn btn-ghost" onClick={() => setCuentaDetalleId(cuenta.idCuenta)}>
                          Ver detalle
                        </button>
                        {cuenta.estadoCuenta === 'PAGADA' && cuenta.idVenta !== null ? (
                          <>
                            <button
                              type="button"
                              className="btn mozo-account-action mozo-account-action--receipt"
                              disabled={cargandoComprobanteCuentaId === cuenta.idCuenta}
                              onClick={() => void abrirComprobanteCuenta(cuenta)}
                            >
                              {cargandoComprobanteCuentaId === cuenta.idCuenta
                                ? 'Cargando…'
                                : `Ver ${cuenta.serieComprobante?.startsWith('F') ? 'factura' : 'boleta'}`}
                            </button>
                            {botonCerrarPedido}
                          </>
                        ) : cuenta.solicitudCuenta ? (
                          <span className="mozo-account-status is-requested">Esperando cobro en Caja</span>
                        ) : !pedidoNoFinalizado ? (
                          <span className="mozo-account-status">Pedido cerrado · pendiente de pago</span>
                        ) : (
                          botonCerrarPedido
                        )}
                      </div>
                    </div>
                    );
                  })}
                  {participantesSinCuentaPendientes.map((participante) => {
                    const tieneConsumo = participanteTieneConsumoSinCuenta(participante.clienteId);
                    return (
                      <div className="mozo-account-row" key={`participant-${participante.clienteId}`}>
                        <strong>{participante.nombre || `Cliente ${participante.clienteId}`}</strong>
                        <div className="mozo-account-row-actions">
                          {tieneConsumo ? (
                            <span className="mozo-account-status is-requested">
                              Consumo sin cuenta; revisar en Caja
                            </span>
                          ) : (
                            <>
                              <span className="mozo-account-status">Sin consumo registrado</span>
                              <button
                                type="button"
                                className="btn mozo-account-action mozo-account-action--blocked"
                                disabled={finalizandoPedidoClienteId === participante.clienteId}
                                onClick={() => setPedidoPorConfirmar({
                                  pedidoId: activo.id,
                                  clienteId: participante.clienteId,
                                  nombre: participante.nombre || `Cliente ${participante.clienteId}`,
                                })}
                              >
                                {finalizandoPedidoClienteId === participante.clienteId ? 'Cerrando…' : 'Cerrar pedido'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {cuentasPagadas && !platosListos && (
                  <p className="mozo-close-hint">Todas las cuentas están pagadas, pero aún hay platos pendientes en cocina.</p>
                )}
                <div className={`mozo-table-management-option${aperturaVacia ? ' mozo-table-management-option--cancel' : ''}`}>
                  {aperturaVacia ? (
                    <div>
                      <span className="mozo-cancel-opening-badge">Apertura sin pedidos</span>
                      <strong>Cancelar apertura</strong>
                      <p>Todavía no se agregaron platos ni combos; la mesa quedará libre.</p>
                    </div>
                  ) : (
                    <div>
                      <strong>Cerrar mesa</strong>
                      <p>{puedeCerrarMesaFinal
                        ? 'Todas las cuentas están pagadas y los platos están listos; la mesa quedará libre.'
                        : hayBorrador
                          ? 'Envía o descarta los productos pendientes antes de cerrar la mesa.'
                          : !noHayOtrosPedidosActivos
                            ? 'Cierra los otros pedidos activos antes de liberar la mesa.'
                          : !todosLosPedidosCerrados
                            ? 'Cierra cada pedido cuando todos los platos de su cuenta estén listos.'
                            : !cuentasPagadas
                              ? 'Todas las cuentas deben estar pagadas desde Caja.'
                              : 'Espera a que todos los platos estén listos.'}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    className={aperturaVacia ? 'btn mozo-cancel-opening-button' : 'btn btn-gold'}
                    aria-disabled={!aperturaVacia && !puedeCerrarMesaFinal}
                    title={!aperturaVacia && !puedeCerrarMesaFinal
                      ? 'Cierra todos los pedidos, paga las cuentas y espera a que todos los platos estén listos.'
                      : undefined}
                    onClick={() => {
                      if (!aperturaVacia && !puedeCerrarMesaFinal) {
                        onError(new Error('CIERRE_MESA_NO_DISPONIBLE'));
                        return;
                      }
                      setVerEstado(false);
                      setConfirmarCerrarMesa(true);
                    }}
                  >
                    {!aperturaVacia && <Ico n={puedeCerrarMesaFinal ? 'ok' : 'lock'} />}
                    {aperturaVacia ? 'Cancelar apertura' : 'Cerrar mesa'}
                  </button>
                </div>
              </>
            ) : (
              <div className="mozo-table-management">
                {mesa.estadoOperativo === 'POR COBRAR' ? (
                  <p>La cuenta fue solicitada. Caja continuará con el cobro.</p>
                ) : (activo.detalles?.length ?? 0) > 0 ? (
                  <div className="mozo-table-management-option">
                    <div>
                      <strong>Solicitar cuenta</strong>
                      <p>El cajero recibirá la cuenta para continuar con el cobro.</p>
                    </div>
                    <button type="button" className="btn btn-gold" onClick={() => {
                      setVerEstado(false);
                      setConfirmarCuenta(true);
                    }}>Pedir cuenta</button>
                  </div>
                ) : null}
                {aperturaVacia && (
                  <div className="mozo-table-management-option mozo-table-management-option--cancel">
                    <div>
                      <span className="mozo-cancel-opening-badge">Apertura sin pedidos</span>
                      <strong>Cancelar apertura</strong>
                      <p>Todavía no se agregaron platos ni combos; la mesa quedará libre.</p>
                    </div>
                    <button type="button" className="btn mozo-cancel-opening-button" onClick={() => {
                      setVerEstado(false);
                      setConfirmarCerrarMesa(true);
                    }}>Cancelar apertura</button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {confirmarCerrarMesa && activo && (
        <div className="mozo-close-confirm-veil" role="presentation" onClick={() => {
          if (!cerrandoMesa) setConfirmarCerrarMesa(false);
        }}>
          <section
            className="card mozo-close-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirmar-cerrar-mesa-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="mozo-status-close"
              aria-label="Volver"
              disabled={cerrandoMesa}
              onClick={() => setConfirmarCerrarMesa(false)}
            >
              ×
            </button>
            <span className={`mozo-close-confirm-icon ${aperturaVacia ? 'is-open' : ''}`}>
              {aperturaVacia ? '!' : '✓'}
            </span>
            <h3 id="confirmar-cerrar-mesa-title">
              {aperturaVacia ? '¿Cancelar la apertura?' : '¿Cerrar y liberar la mesa?'}
            </h3>
            <p>
              {aperturaVacia
                ? 'No hay pedidos enviados a cocina. La mesa quedará libre.'
                : 'Todas las cuentas deben estar pagadas y todos los platos listos antes de cerrar.'}
            </p>
            <footer>
              <button type="button" className="btn btn-ghost" disabled={cerrandoMesa} onClick={() => setConfirmarCerrarMesa(false)}>
                Volver
              </button>
              <button type="button" className="btn btn-gold" disabled={cerrandoMesa} onClick={() => {
                setCerrandoMesa(true);
                const cerrar = aperturaVacia ? onCerrarApertura(activo.id) : onCerrarMesaFinal(activo.id);
                void cerrar
                  .finally(() => setCerrandoMesa(false))
                  .finally(() => setConfirmarCerrarMesa(false));
              }}>
                {cerrandoMesa ? 'Cerrando…' : aperturaVacia ? 'Sí, cancelar apertura' : 'Confirmar cierre'}
              </button>
            </footer>
          </section>
        </div>
      )}
      {pedidoPorConfirmar && (
        <div
          className="mozo-close-confirm-veil"
          role="presentation"
          onClick={() => setPedidoPorConfirmar(null)}
        >
          <section
            className="card mozo-close-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirmar-cerrar-pedido-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="confirmar-cerrar-pedido-title">¿Confirmas que terminó de pedir?</h3>
            <p>{pedidoPorConfirmar.nombre} ya no podrá agregar más platos.</p>
            <footer>
              <button type="button" className="btn btn-ghost" onClick={() => setPedidoPorConfirmar(null)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-gold" onClick={() => {
                const { pedidoId, clienteId } = pedidoPorConfirmar;
                setPedidoPorConfirmar(null);
                setFinalizandoPedidoClienteId(clienteId);
                void onFinalizarPedidoParticipante(pedidoId, clienteId)
                  .finally(() => setFinalizandoPedidoClienteId(null));
              }}>
                Aceptar
              </button>
            </footer>
          </section>
        </div>
      )}
      {verEstado && cuentaDetalle && (
        <div className="mozo-account-detail-veil" onClick={() => setCuentaDetalleId(null)}>
          <section className="card mozo-account-detail" role="dialog" aria-modal="true" aria-labelledby="mozo-account-detail-title" onClick={(event) => event.stopPropagation()}>
            <header>
              <div>
                <h3 id="mozo-account-detail-title" style={{ margin: 0 }}>{cuentaDetalle.nombre}</h3>
                <div className="mozo-account-detail-summary">
                  <span className={`mozo-account-detail-state ${cuentaDetalle.estadoCuenta === 'PAGADA' ? 'is-paid' : cuentaDetalle.solicitudCuenta ? 'is-requested' : 'is-open'}`}>
                    {cuentaDetalle.estadoCuenta === 'PAGADA' ? 'Pagada' : cuentaDetalle.solicitudCuenta ? 'Solicitada a Caja' : 'Abierta'}
                  </span>
                  <strong>{fmtPEN(cuentaDetalle.estadoCuenta === 'PAGADA' ? cuentaDetalle.montoPagado : cuentaDetalle.saldoPendiente)}</strong>
                </div>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setCuentaDetalleId(null)}>Volver</button>
            </header>
            {cuentaDetalle.items.length > 0 ? (
              <div className="mozo-account-detail-table-wrap">
                <table className="mozo-account-detail-table">
                  <thead>
                    <tr>
                      <th scope="col">Cantidad</th>
                      <th scope="col">Producto</th>
                      <th scope="col">Precio</th>
                      <th scope="col">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuentaDetalle.items.flatMap((item) => {
                      const estado = item.estadoPreparacion === 'L' ? 'L' : item.estadoPreparacion === 'A' ? 'A' : 'P';
                      if (!item.combo) {
                        return [(
                          <tr key={`${cuentaDetalle.idCuenta}-p-${item.id}`}>
                            <td>{item.cantidad}</td>
                            <td>{item.nombre}</td>
                            <td>{fmtPEN(item.subtotal)}</td>
                            <td><EstadoBadge estado={estado} size="sm" /></td>
                          </tr>
                        )];
                      }

                      const unidades = Math.max(1, Math.floor(item.cantidad));
                      return Array.from({ length: unidades }, (_, index) => (
                        <tr className="mozo-account-detail-table__combo" key={`${cuentaDetalle.idCuenta}-c-${item.id}-${index + 1}`}>
                          <td>1</td>
                          <td>
                            <strong>{item.nombre}</strong>
                            {unidades > 1 && <small>Unidad {index + 1} de {unidades}</small>}
                          </td>
                          <td>{fmtPEN(item.subtotal / unidades)}</td>
                          <td><EstadoBadge estado={estado} size="sm" /></td>
                        </tr>
                      ));
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="mozo-account-empty">Aún no tiene consumos.</p>}
          </section>
        </div>
      )}
      {comprobanteCuenta && (comprobanteCuenta.tipoDocumento === '01'
        ? <ComprobanteFactura ventaId={comprobanteCuenta.ventaId} data={comprobanteCuenta.data} onClose={() => {
            setComprobanteCuenta(null);
            setVerEstado(true);
          }} />
        : <ComprobanteTicket ventaId={comprobanteCuenta.ventaId} data={comprobanteCuenta.data} onClose={() => {
            setComprobanteCuenta(null);
            setVerEstado(true);
          }} />)}
    </div>
  );
}

function ProductosPicker({
  participantes,
  requiereAsignacion,
  clienteId,
  onAgregarTanda,
}: {
  participantes: NonNullable<Ticket['participantes']>;
  requiereAsignacion: boolean | undefined;
  clienteId: number | undefined;
  onAgregarTanda: (productoId: number, nombre: string, cantidad: number, nota: string, clienteId: number | undefined, precio: number) => void;
}) {
  const [productos, setProductos] = useState<Producto[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [categoriaActiva, setCategoriaActiva] = useState('Todas');
  const [cantidad, setCantidad] = useState(1);
  const [nota, setNota] = useState('');
  const [seleccion, setSeleccion] = useState<Producto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listarProductos({ page: 1, limit: 100, nombre: '', categoria: '', clasificacion: '', estado: '', disponible: '', tipo: '', carta: true })
      .then((r) => setProductos(r.data))
      .catch((e) => {
        setError(describirError(e, 'No se pudieron cargar los productos.').description);
      });
  }, []);

  const categorias = useMemo(
    () => Array.from(new Set((productos ?? []).map((producto) => producto.categoria?.trim() || 'Otros')))
      .sort((a, b) => a.localeCompare(b)),
    [productos],
  );
  const visibles = useMemo(() => {
    const q = buscar.trim().toUpperCase();
    return (productos ?? []).filter((producto) =>
      producto.nombre.toUpperCase().includes(q) &&
      (categoriaActiva === 'Todas' || (producto.categoria?.trim() || 'Otros') === categoriaActiva),
    );
  }, [productos, buscar, categoriaActiva]);

  return (
    <div className="mozo-picker">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <h4 style={{ margin: 0, flex: 1 }}>Productos</h4>
      </div>
      <div className="y-search" style={{ marginBottom: 10 }}>
        <Ico n="search" size={18} />
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar producto" />
      </div>
      {categorias.length > 1 && (
        <label className="mozo-category-filter">
          Categoría
          <select className="input" value={categoriaActiva} onChange={(event) => setCategoriaActiva(event.target.value)}>
            <option value="Todas">Todas</option>
            {categorias.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
          </select>
        </label>
      )}
      {error && <ErrorBox msg={error} />}
      {!productos && !error && <Loading text="Cargando productos..." compact />}
      {productos?.length === 0 && <p style={{ color: 'var(--text-muted)' }}>Sin productos activos.</p>}
      {productos && productos.length > 0 && visibles.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>No hay productos que coincidan con el filtro.</p>
      )}
      {visibles.length > 0 && (
        <div className="mozo-catalog-grid">
          {visibles.map((p) => (
            <button
              type="button"
              key={p.id}
              className="mozo-product-card"
              onClick={() => setSeleccion(p)}
            >
              <span className="mozo-product-card-content">
                <span className="mozo-product-card-heading">
                  <strong>{p.nombre}</strong>
                  <b>{fmtPEN(p.precio)}</b>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {seleccion && (
        <div className="mozo-config-veil" onClick={() => setSeleccion(null)}>
          <section className="card mozo-config-modal" role="dialog" aria-modal="true" aria-labelledby="mozo-product-config-title" onClick={(event) => event.stopPropagation()}>
            <header className="mozo-config-heading">
              <div>
                <h3 id="mozo-product-config-title">{seleccion.nombre}</h3>
                <strong>{fmtPEN(seleccion.precio)}</strong>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setSeleccion(null)}>Cerrar</button>
            </header>
            <label className="mozo-config-field">
              Cantidad
              <NumericInput
                className="input"
                min={1}
                step={1}
                value={cantidad}
                onChange={(e) => setCantidad(Math.max(1, Math.trunc(Number(e.target.value))))}
              />
            </label>
            <label className="mozo-config-field">
              Nota para cocina
              <input className="input" placeholder="Opcional" value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
            {(requiereAsignacion || clienteId !== undefined) && <p className="mozo-config-assignment">
              Se agregará a la cuenta de {participantes.find((participante) => participante.clienteId === clienteId)?.nombre ?? 'la persona seleccionada'}.
            </p>}
            <footer className="mozo-config-actions">
              <button
                type="button"
                className="btn btn-gold"
                disabled={Boolean(requiereAsignacion && clienteId === undefined)}
                onClick={() => {
                  onAgregarTanda(seleccion.id, seleccion.nombre, cantidad, nota, clienteId, seleccion.precio);
                  setSeleccion(null);
                  setCantidad(1);
                  setNota('');
                }}
              >
                Agregar a la comanda
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSeleccion(null)}>Cancelar</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

function CombosPicker({
  participantes,
  requiereAsignacion,
  clienteId,
  onAgregarTanda,
}: {
  participantes: NonNullable<Ticket['participantes']>;
  requiereAsignacion: boolean | undefined;
  clienteId: number | undefined;
  onAgregarTanda: (comboId: number, nombre: string, cantidad: number, nota: string, clienteId: number | undefined, precio: number) => void;
}) {
  const [combos, setCombos] = useState<ComboMozo[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [cantidad, setCantidad] = useState(1);
  const [nota, setNota] = useState('');
  const [seleccion, setSeleccion] = useState<ComboMozo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listarCombosMozo()
      .then(setCombos)
      .catch((e) => {
        setError(describirError(e, 'No se pudieron cargar los combos.').description);
      });
  }, []);

  const visibles = useMemo(() => {
    const q = buscar.trim().toUpperCase();
    return (combos ?? []).filter((combo) =>
      `${combo.nombre} ${combo.descripcion ?? ''} ${combo.componentes.map((item) => item.producto).join(' ')}`
        .toUpperCase()
        .includes(q),
    );
  }, [combos, buscar]);

  return (
    <div className="mozo-picker">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <h4 style={{ margin: 0, flex: 1 }}>Combos activos</h4>
      </div>
      <div className="y-search" style={{ marginBottom: 10 }}>
        <Ico n="search" size={18} />
        <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar combo o componente" />
      </div>
      {error && <ErrorBox msg={error} />}
      {!combos && !error && <Loading text="Cargando combos..." compact />}
      {combos?.length === 0 && <p style={{ color: 'var(--text-muted)' }}>No hay combos activos.</p>}
      {combos && combos.length > 0 && visibles.length === 0 && (
        <p style={{ color: 'var(--text-muted)' }}>No hay combos que coincidan con la búsqueda.</p>
      )}
      {visibles.length > 0 && (
        <div className="mozo-catalog-grid">
          {visibles.map((combo) => (
            <button
              type="button"
              key={combo.id}
              className="mozo-product-card"
              onClick={() => setSeleccion(combo)}
            >
              <span className="mozo-product-card-content">
                <span className="mozo-product-card-heading">
                  <strong>{combo.nombre}</strong>
                  <b>{fmtPEN(combo.precio)}</b>
                </span>
                {combo.componentes.length > 0 && (
                  <small className="mozo-combo-content">
                    {combo.componentes.map((item) => `${item.cantidad}× ${item.producto}`).join(' · ')}
                  </small>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      {seleccion && (
        <div className="mozo-config-veil" onClick={() => setSeleccion(null)}>
          <section className="card mozo-config-modal" role="dialog" aria-modal="true" aria-labelledby="mozo-combo-config-title" onClick={(event) => event.stopPropagation()}>
            <header className="mozo-config-heading">
              <div>
                <h3 id="mozo-combo-config-title">{seleccion.nombre}</h3>
                <strong>{fmtPEN(seleccion.precio)}</strong>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setSeleccion(null)}>Cerrar</button>
            </header>
            <label className="mozo-config-field">
              Cantidad
              <NumericInput
                className="input"
                min={1}
                step={1}
                value={cantidad}
                onChange={(e) => setCantidad(Math.max(1, Math.trunc(Number(e.target.value))))}
              />
            </label>
            <label className="mozo-config-field">
              Nota para cocina
              <input className="input" placeholder="Opcional" value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
            {(requiereAsignacion || clienteId !== undefined) && <p className="mozo-config-assignment">
              Se agregará a la cuenta de {participantes.find((participante) => participante.clienteId === clienteId)?.nombre ?? 'la persona seleccionada'}.
            </p>}
            <footer className="mozo-config-actions">
              <button
                type="button"
                className="btn btn-gold"
                disabled={Boolean(requiereAsignacion && clienteId === undefined)}
                onClick={() => {
                  onAgregarTanda(seleccion.id, seleccion.nombre, cantidad, nota, clienteId, seleccion.precio);
                  setSeleccion(null);
                  setCantidad(1);
                  setNota('');
                }}
              >
                Agregar a la comanda
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSeleccion(null)}>Cancelar</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
