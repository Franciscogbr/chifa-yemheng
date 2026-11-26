import { useCallback, useEffect, useMemo, useState } from 'react';
import { NumericInput } from '../../../components/numeric-input';
import { ErrorBox, Loading } from '../../../components/ui';
import { Ico } from '../../../components/Icon';
import { PageHero } from '../../../components/PageHero';
import { fmtPEN } from '../../../lib/format';
import { API_URL } from '../../../lib/api-url';
import { useToast } from '../../../shared/ui/use-toast';
import { leerPermisos, leerToken } from '../../auth/login/auth-service';
import { StaffFeedbackModal, type StaffFeedback } from '../staff-feedback-modal';
import { CajaArqueo } from './CajaArqueo';
import { ComprobanteFactura } from './ComprobanteFactura';
import { ComprobanteTicket } from './ComprobanteTicket';


import {
  aperturarCaja,
  listarCajaMaestros,
  listarCajaPendientes,
  registrarCobro,
  registrarCobroParticipante,
  registrarMovimientoCaja,
  type CajaInfo,
  type CajaMaestros,
  type ConceptoCajaInfo,
  type MetodoPagoInfo,
  type Ticket,
  type TicketCombo,
} from '../staff-service';

function mensajeCaja(codigo: string): string {
  const mensajes: Record<string, string> = {
    EFECTIVO_INSUFICIENTE: 'El efectivo recibido no cubre el importe asignado a efectivo.',
    REFERENCIA_REQUERIDA: 'Ingresa el número de operación para este método de pago.',
    PEDIDO_NO_POR_COBRAR: 'La cuenta todavía no fue solicitada por la mesa.',
    PEDIDO_FACTURADO: 'Este pedido ya fue cobrado.',
    PEDIDO_NO_COBRABLE: 'Este pedido ya fue cobrado o anulado. Actualiza la caja y verifica los comprobantes antes de intentar nuevamente.',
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
    PAGOS_NO_CUBREN_TOTAL: 'La suma de los medios de pago debe cubrir exactamente la cuenta.',
    BANCO_REQUERIDO: 'Selecciona o ingresa el banco de la transferencia.',
    PAGADOR_REQUERIDO: 'Asigna cada pago al integrante que lo realiza.',
    APORTE_NO_COINCIDE_CON_CONSUMO: 'El total pagado por cada integrante debe coincidir con su consumo asignado.',
    PAGO_INCOMPLETO: 'Completa el importe, efectivo recibido, referencia o banco requerido en cada pago.',
    MIGRACION_CAJA_PAGOS_MIXTOS_PENDIENTE: 'Falta aplicar en Supabase la migración de pagos mixtos y reportes antes de cobrar.',
    MIGRACION_APERTURA_OBSERVACION_PENDIENTE: 'Falta aplicar la migración de observación de apertura en Supabase.'
  };
  if (mensajes[codigo]) return mensajes[codigo];
  if (codigo.startsWith('DB_') || /failed to fetch|networkerror|network_error/i.test(codigo)) {
    return 'No se pudo conectar con el servicio. Revisa la conexión e inténtalo nuevamente.';
  }
  return 'No se pudo completar la operación. Revisa los datos e inténtalo nuevamente.';
}

export function StaffCajaPage() {
  const [pendientes, setPendientes] = useState<Ticket[] | null>(null);
  const [maestros, setMaestros] = useState<CajaMaestros | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Ticket | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<StaffFeedback | null>(null);
  const [cajaTurno, setCajaTurno] = useState<number>(0);
  const [montoInicial, setMontoInicial] = useState('');
  const [observacionApertura, setObservacionApertura] = useState('');
  const [aperturando, setAperturando] = useState(false);
  const [aperturaAbierta, setAperturaAbierta] = useState(false);
  const [movimientoAbierto, setMovimientoAbierto] = useState(false);
  const [arqueoAbierto, setArqueoAbierto] = useState(false);
  const [comprobanteAbierto, setComprobanteAbierto] = useState<{ idVenta: number; tipoDocumento: string } | null>(null);
  const { toast } = useToast();
  const permisos = leerPermisos();
  const puedeCerrar = permisos.includes('CAJ_CERRAR');

  const cargar = useCallback(async () => {
    try {
      const [pend, mast] = await Promise.all([
        listarCajaPendientes(),
        listarCajaMaestros(),
      ]);
      setPendientes(pend.filter((p) => p.anulado === 'N' && p.facturado === 'N'));
      setMaestros(mast);
      setCajaTurno(
        (prev) =>
          prev ||
          mast.cajas.find((caja) => caja.aperturada === 'S' && !caja.cierrePendiente)?.id ||
          mast.cajas[0]?.id ||
          0,
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? mensajeCaja(e.message) : 'No se pudo cargar la caja. Intenta actualizar.');
    }
  }, []);

  useEffect(() => {
    void cargar();
    const timer = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(timer);
  }, [cargar]);

  const cajaSel = maestros?.cajas.find((c) => c.id === cajaTurno) ?? null;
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

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHero
        titleId="caja-hero-title"
        eyebrow="Operación y control de efectivo"
        title="Caja, clara y bajo control."
        description="Administra tu turno, cobra las cuentas solicitadas y entrega el arqueo para validación."
        actions={<button className="y-btn line" onClick={() => void cargar()}>Actualizar información</button>}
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
                        {c.nombre} · {c.cierrePendiente ? 'CIERRE PENDIENTE' : c.aperturada === 'S' ? 'ABIERTA' : 'CERRADA'}
                      </option>
                    ))}
                  </select>
                </div>
                {!cajaSel ? (
                  <span className="caja-muted">No hay cajas activas configuradas.</span>
                ) : cajaSel.cierrePendiente ? (
                  <span className="ys-status" style={{ color: '#92400e', background: '#fef3c7', padding: '8px 12px', borderRadius: 8 }}>
                    <i /> Cierre pendiente de validación
                  </span>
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
                          Arqueo y solicitar cierre
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {cajaSel && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 14 }}>
                <article className="card" style={{ padding: 16, border: '1px solid var(--border)' }}>
                  <span className="y-section-eyebrow">Saldo teórico</span>
                  <strong style={{ display: 'block', marginTop: 6, fontSize: 24 }}>{fmtPEN(cajaSel.montoSistema ?? cajaSel.montoBase)}</strong>
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Importe que el sistema espera en esta caja</span>
                </article>
                <article className="card" style={{ padding: 16, border: '1px solid var(--border)' }}>
                  <span className="y-section-eyebrow">Pendientes de cobro</span>
                  <strong style={{ display: 'block', marginTop: 6, fontSize: 24 }}>{pendientes.length}</strong>
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{fmtPEN(totalPendienteCobro)} por cobrar</span>
                </article>
                <article className="card" style={{ padding: 16, border: '1px solid var(--border)' }}>
                  <span className="y-section-eyebrow">Saldo por medio de pago</span>
                  {cajaSel.netoPorMedio.length ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {cajaSel.netoPorMedio.map((saldo) => (
                        <span key={saldo.medio} style={{ padding: '4px 8px', background: 'var(--surface-subtle, #f5f5f5)', borderRadius: 6, fontSize: 12 }}>
                          {saldo.medio}: <b>{fmtPEN(saldo.total)}</b>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span style={{ display: 'block', marginTop: 6, color: 'var(--text-muted)', fontSize: 12 }}>Sin movimientos por medio todavía</span>
                  )}
                </article>
              </div>
            )}
          </section>
          <section className="y-section" aria-label="Pedidos pendientes de cobro">
            <div className="y-section-header">
              <span className="y-section-eyebrow">Cobros</span>
              <h2 className="y-section-title">Pedidos pendientes</h2>
            </div>
            {pendientes.length === 0 ? (
              <div className="card" style={{ padding: 40, textAlign: 'center', border: '1px solid var(--border)' }}>
                <Ico n="ok" size={44} />
                <h3 style={{ margin: '10px 0 6px', color: 'var(--text)' }}>Todo en orden</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: 0 }}>No hay pedidos pendientes de cobro.</p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
                {pendientes.map((t) => (
                  <div key={t.id} className="ys-ticket card" style={{ border: '1px solid var(--border)', padding: 16, borderRadius: 10, background: '#fff', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Ico n="receipt" size={16} />
                        <b style={{ fontSize: 15 }}>{t.numero}</b>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {t.mesaId ? `Mesa ${t.mesaId}` : 'Delivery'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
                      <span>{t.detalles.length} {t.detalles.length === 1 ? 'ítem' : 'ítems'}</span>
                      <b>S/ {(t.total ?? 0).toFixed(2)}</b>
                    </div>
                    <button
                      className="btn btn-gold"
                      disabled={!cajaSel || cajaSel.aperturada !== 'S' || cajaSel.cierrePendiente}
                      onClick={() => setSeleccion(t)}
                      style={{ width: '100%', padding: 10, fontWeight: 600, fontSize: 14 }}
                    >
                      Cobrar
                    </button>
                  </div>
                ))}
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
              <h2 id="movimiento-modal-title" style={{ margin: 0 }}>Movimiento · {cajaSel.nombre}</h2>
              <button className="btn btn-ghost" onClick={() => setMovimientoAbierto(false)}>Cerrar</button>
            </div>
            <CajaMovimientoForm
              cajaId={cajaSel.id}
              conceptos={maestros?.conceptos ?? []}
              metodos={maestros?.metodosPago ?? []}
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
              saldoTeorico={cajaSel.montoSistema ?? cajaSel.montoBase}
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
      {seleccion && maestros && (
        <CobroModal
          ticket={seleccion}
          cajas={maestros.cajas.filter((c) => c.turnoId !== null && !c.cierrePendiente)}
          metodos={maestros.metodosPago}
          onClose={() => {
            setSeleccion(null);
            setMensaje(null);
          }}
          onCobrar={async (payload) => {
            const hayCajaAbierta = maestros.cajas.some(
              (caja) => caja.turnoId !== null && !caja.cierrePendiente,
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

            const participantesIndividuales = (seleccion.participantes ?? [])
              .filter((participante) => participante.consumoEstimado > 0);
            const cobroSeparado = seleccion.modoPagoMesa === 'POR_CONSUMO' &&
              participantesIndividuales.length > 0;

            if (cobroSeparado) {
              const comprobantes: Array<{ idVenta: number; serie: string; numero: string }> = [];
              for (const participante of participantesIndividuales) {
                const pagos = payload.pagos
                  .filter((pago) => pago.clienteId === participante.clienteId)
                  .map((pago) => ({
                    metodoPagoId: pago.metodoPagoId,
                    monto: pago.monto,
                    montoRecibido: pago.montoRecibido,
                    referencia: pago.referencia,
                    banco: pago.banco,
                  }));
                try {
                  const resultado = await registrarCobroParticipante({
                    pedidoId: seleccion.id,
                    clienteId: participante.clienteId,
                    cajaId: payload.cajaId,
                    tipoDocumento: '03',
                    participanteNombre: participante.nombre,
                    pagos,
                  });
                  comprobantes.push(resultado);
                } catch (error) {
                  const detalleError = error instanceof Error ? mensajeCaja(error.message) : 'Error desconocido';
                  setSeleccion(null);
                  setFeedback({
                    kind: comprobantes.length > 0 ? 'warning' : 'error',
                    title: comprobantes.length > 0 ? 'Cobro parcial' : 'No se pudo registrar el cobro',
                    description: comprobantes.length > 0
                      ? `Se emitieron ${comprobantes.length} boleta(s). Las demás cuentas siguen pendientes; actualiza Caja antes de continuar. ${detalleError}`
                      : `${participante.nombre}: ${detalleError}`,
                  });
                  await cargar();
                  return;
                }
              }

              const ultimoComprobante = comprobantes[comprobantes.length - 1];
              if (!ultimoComprobante) {
                throw new Error('No hay cuentas individuales pendientes de cobro');
              }
              const comprobantesEmitidos = comprobantes
                .map((comprobante) => `${comprobante.serie}-${comprobante.numero}`)
                .join(', ');
              setMensaje(`Boletas emitidas: ${comprobantesEmitidos}`);
              toast({
                title: 'Cobros registrados',
                description: `Se emitieron ${comprobantes.length} boletas independientes.`,
                variant: 'success',
              });
              setSeleccion(null);
              setComprobanteAbierto({ idVenta: ultimoComprobante.idVenta, tipoDocumento: '03' });
              await cargar();
              return;
            }

            const res = await registrarCobro(payload);
            setMensaje(`Comprobante ${res.serie}-${res.numero} emitido`);
            toast({ title: 'Pago registrado', description: `Comprobante ${res.serie}-${res.numero} emitido por S/ ${payload.pagos.reduce((s, p) => s + p.monto, 0).toFixed(2)}`, variant: 'success' });
            setSeleccion(null);
            setComprobanteAbierto({ idVenta: res.idVenta, tipoDocumento: payload.tipoDocumento });
            await cargar();
          }}
        />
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
  ticket,
  cajas,
  metodos,
  onClose,
  onCobrar,
}: {
  ticket: Ticket;
  cajas: CajaInfo[];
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
  type Draft = {
    key: number;
    metodoPagoId: number;
    monto: string;
    recibido: string;
    referencia: string;
    banco: string;
    clienteId: number | null;
  };
  const crearLinea = (clienteId: number | null, monto: number): Draft => ({
    key: nextPagoDraftKey++,
    metodoPagoId: metodos[0]?.id ?? 0,
    monto: monto.toFixed(2),
    recibido: monto.toFixed(2),
    referencia: '',
    banco: '',
    clienteId,
  });
  const [cajaId, setCaja] = useState<number>(cajas[0]?.id ?? 0);
  const [tipoDocumento, setTipoDocumento] = useState('03');
  const [rucEmpresa, setRucEmpresa] = useState('');
  const [factilizaLoading, setFactilizaLoading] = useState(false);
  const [factilizaError, setFactilizaError] = useState<string | null>(null);
  const [datosRuc, setDatosRuc] = useState<{ razonSocial: string; direccion: string | null; ruc: string } | null>(null);
  const [pagos, setPagos] = useState<Draft[]>(() => {
    const participantes = (ticket.participantes ?? []).filter((p) => p.consumoEstimado > 0);
    if (ticket.modoPagoMesa === 'POR_CONSUMO' && participantes.length > 0) {
      return participantes.map((p) => crearLinea(p.clienteId, p.consumoEstimado));
    }
    return [crearLinea(null, ticket.total)];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cajaCerrada = (cajas.find((c) => c.id === cajaId)?.aperturada ?? 'N') === 'N';
  const participantes = (ticket.participantes ?? []).filter((p) => p.consumoEstimado > 0);
  const pagoPorConsumo = ticket.modoPagoMesa === 'POR_CONSUMO';
  const clienteIdsCuenta = new Set(participantes.map((participante) => participante.clienteId));
  const soloBoletasIndividuales = pagoPorConsumo &&
    participantes.length > 0;
  const detallesSinCombo = ticket.detalles.filter((detalle) =>
    !detalle.pedidoComboId &&
    (!pagoPorConsumo || (detalle.clienteId != null && clienteIdsCuenta.has(detalle.clienteId))),
  );
  const combos = (ticket.combos ?? []).filter((combo) =>
    !pagoPorConsumo || (combo.clienteId != null && clienteIdsCuenta.has(combo.clienteId)),
  );
  const cantidadItems = detallesSinCombo.length + combos.length;
  const cents = (value: string | number) => Math.round(Number(value) * 100);
  const pagosCalculados: (Draft & { montoAplicado: number })[] = [];
  for (const pago of pagos) {
    const metodo = metodos.find((item) => item.id === pago.metodoPagoId);
    let montoAplicado = Number(pago.monto);
    if (metodo?.afectaEfectivo) {
      const limite = pagoPorConsumo
        ? participantes.find((participante) => participante.clienteId === pago.clienteId)?.consumoEstimado ?? 0
        : ticket.total;
      const asignado = pagosCalculados.reduce((sum, anterior) => {
        if (pagoPorConsumo && anterior.clienteId !== pago.clienteId) return sum;
        return sum + (Number.isFinite(anterior.montoAplicado) ? cents(anterior.montoAplicado) : 0);
      }, 0);
      const recibido = Number(pago.recibido);
      const recibidoCentimos = Number.isFinite(recibido) ? Math.max(0, cents(recibido)) : 0;
      montoAplicado = Math.max(0, Math.min(recibidoCentimos, cents(limite) - asignado)) / 100;
    }
    pagosCalculados.push({ ...pago, montoAplicado });
  }
  const totalPagos = pagosCalculados.reduce(
    (sum, pago) => sum + (Number.isFinite(pago.montoAplicado) ? cents(pago.montoAplicado) : 0),
    0,
  );
  const pagosCubrenTotal = totalPagos === cents(ticket.total);
  const faltanAportes = pagoPorConsumo && (
    participantes.length === 0 ||
    participantes.some((participante) => pagosCalculados
      .filter((pago) => pago.clienteId === participante.clienteId)
      .reduce((sum, pago) => sum + (Number.isFinite(pago.montoAplicado) ? cents(pago.montoAplicado) : 0), 0)
      !== cents(participante.consumoEstimado))
  );
  const lineaInvalida = pagosCalculados.some((pago) => {
    const metodo = metodos.find((item) => item.id === pago.metodoPagoId);
    const monto = pago.montoAplicado;
    if (!metodo || !Number.isFinite(monto) || monto <= 0) return true;
    if (metodo.afectaEfectivo && (!Number.isFinite(Number(pago.recibido)) || cents(pago.recibido) < cents(monto))) return true;
    if (metodo.requiereReferencia && !pago.referencia.trim()) return true;
    return metodo.nombre.toUpperCase().includes('TRANSF') && !pago.banco.trim();
  });

  const actualizarPago = (key: number, patch: Partial<Draft>) => {
    setPagos((actuales) => actuales.map((pago) => pago.key === key ? { ...pago, ...patch } : pago));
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
      if (soloBoletasIndividuales && tipoDocumento !== '03') {
        throw new Error('Las cuentas individuales de mozo solo admiten boletas');
      }
      if (tipoDocumento === '01' && (datosRuc?.direccion?.length ?? 0) > 150) {
        throw new Error('DIRECCION_EMPRESA_INVALIDA');
      }
      if (!pagosCubrenTotal) throw new Error('PAGOS_NO_CUBREN_TOTAL');
      if (lineaInvalida) throw new Error('PAGO_INCOMPLETO');
      if (faltanAportes) throw new Error('APORTES_PENDIENTES');
      await onCobrar({
        pedidoId: ticket.id,
        cajaId,
        tipoDocumento,
        clienteId: null,
        empresa: tipoDocumento === '01' && datosRuc ? {
          razonSocial: datosRuc.razonSocial,
          direccion: datosRuc.direccion ?? '',
          ruc: datosRuc.ruc,
        } : undefined,
        pagos: pagosCalculados.map((pago) => {
          const metodo = metodos.find((item) => item.id === pago.metodoPagoId);
          return {
            metodoPagoId: pago.metodoPagoId,
            monto: pago.montoAplicado,
            montoRecibido: metodo?.afectaEfectivo ? Number(pago.recibido) : null,
            referencia: pago.referencia.trim(),
            banco: pago.banco.trim(),
            clienteId: pago.clienteId,
          };
        }),
        ...(pagoPorConsumo
          ? {
              aportes: participantes.map((participante) => ({
                clienteId: participante.clienteId,
                monto: Number((pagosCalculados
                  .filter((pago) => pago.clienteId === participante.clienteId)
                  .reduce((sum, pago) => sum + pago.montoAplicado, 0)).toFixed(2)),
                referencia: pagosCalculados.find((pago) => pago.clienteId === participante.clienteId)?.referencia ?? '',
              })),
            }
          : {}),
      });
    } catch (e) {
      setError(e instanceof Error ? mensajeCaja(e.message) : 'No se pudo registrar el cobro');
    } finally {
      setBusy(false);
    }
  }, [onCobrar, ticket, cajaId, tipoDocumento, rucEmpresa, datosRuc, pagosCalculados, metodos, pagosCubrenTotal, lineaInvalida, pagoPorConsumo, soloBoletasIndividuales, participantes, faltanAportes]);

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
              {soloBoletasIndividuales && <span>{participantes.length} cuentas</span>}
            </div>
          </div>
          <div className="caja-cobro-header-total">
            <span>Total a cobrar</span>
            <strong>{fmtPEN(ticket.total)}</strong>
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
                  <span className={`caja-cobro-item-state ${detalle.estadoPreparacion === 'L' ? 'is-ready' : detalle.estadoPreparacion === 'P' ? 'is-pending' : 'is-cancelled'}`}>
                    {detalle.estadoPreparacion === 'P' ? 'Pendiente' :
                      detalle.estadoPreparacion === 'L' ? 'Listo' : 'Anulado'}
                  </span>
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
                <strong>{fmtPEN(ticket.total)}</strong>
              </div>
            </section>

            <div className="caja-cobro-overview-side">
              <section className="caja-cobro-section caja-cobro-cashbox">
                <label htmlFor="caja-cobro-select">Caja de cobro</label>
                <select id="caja-cobro-select" className="select" value={cajaId} onChange={(e) => setCaja(Number(e.target.value))}>
                  {cajas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </section>

              {pagoPorConsumo && (
                <section className="caja-cobro-section caja-cobro-participants">
                  <div className="caja-cobro-section-heading">
                    <strong>Cuentas independientes</strong>
                    <span>Boletas separadas</span>
                  </div>
                  <div className="caja-cobro-participant-list">
                    {participantes.map((participante) => {
                      const asignado = pagosCalculados
                        .filter((pago) => pago.clienteId === participante.clienteId)
                        .reduce((sum, pago) => sum + (Number.isFinite(pago.montoAplicado) ? cents(pago.montoAplicado) : 0), 0);
                      return <div key={participante.clienteId} className="caja-cobro-participant">
                        <strong>{participante.nombre}{participante.esOrganizador ? ' · Organizador' : ''}</strong>
                        <span>Consumo {fmtPEN(participante.consumoEstimado)}</span>
                        <small>Asignado {fmtPEN(asignado / 100)}</small>
                      </div>;
                    })}
                  </div>
                </section>
              )}
            </div>
          </div>

          <section className="caja-cobro-section caja-cobro-payments">
            <div className="caja-cobro-section-heading">
              <div>
                <strong>Medios de pago</strong>
                <span>Distribuye el importe entre uno o varios medios.</span>
              </div>
            </div>
            {pagosCalculados.map((pago) => {
              const metodo = metodos.find((item) => item.id === pago.metodoPagoId);
              const efectivo = metodo?.afectaEfectivo ?? false;
              const transferencia = metodo?.nombre.toUpperCase().includes('TRANSF') ?? false;
              return               <article key={pago.key} className="caja-cobro-payment-line">
                <div className={`caja-cobro-method-row ${efectivo ? 'is-cash' : ''}`}>
                  <select
                    className="select"
                    value={pago.metodoPagoId}
                    onChange={(event) => {
                      const metodoNuevoId = Number(event.target.value);
                      const metodoNuevo = metodos.find((item) => item.id === metodoNuevoId);
                      const cambio: Partial<Draft> = { metodoPagoId: metodoNuevoId };
                      if (efectivo && !metodoNuevo?.afectaEfectivo) {
                        cambio.monto = pago.montoAplicado.toFixed(2);
                      } else if (!efectivo && metodoNuevo?.afectaEfectivo) {
                        const montoActual = Number(pago.monto);
                        cambio.recibido = Number.isFinite(montoActual) ? Math.max(0, montoActual).toFixed(2) : '';
                      }
                      actualizarPago(pago.key, cambio);
                    }}
                  >
                    {metodos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                  {!efectivo && (
                    <input
                      className="input"
                      aria-label="Importe de este medio de pago"
                      inputMode="decimal"
                      value={pago.monto}
                      onChange={(event) => actualizarPago(pago.key, { monto: event.target.value })}
                    />
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost caja-cobro-remove-payment"
                    aria-label="Eliminar medio de pago"
                    disabled={pagos.length === 1}
                    onClick={() => setPagos((actuales) => actuales.filter((item) => item.key !== pago.key))}
                  >
                    Quitar
                  </button>
                </div>
                {pagoPorConsumo && (
                  <select
                    className="select"
                    aria-label="Integrante que realiza el pago"
                    value={pago.clienteId ?? ''}
                    onChange={(event) => actualizarPago(pago.key, { clienteId: event.target.value ? Number(event.target.value) : null })}
                  >
                    <option value="">Selecciona quién paga</option>
                    {participantes.map((person) => <option key={person.clienteId} value={person.clienteId}>{person.nombre}</option>)}
                  </select>
                )}
                {efectivo && (
                  <>
                    <span className="caja-cobro-applied">
                      Aplicado a la cuenta <b>{fmtPEN(pago.montoAplicado)}</b>
                    </span>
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
                  </>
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
                <span>{soloBoletasIndividuales ? 'Cada cuenta genera su propia boleta.' : 'Elige el documento que solicita el cliente.'}</span>
              </div>
              {!soloBoletasIndividuales && (
                <select className="select" value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)}>
                  <option value="03">Boleta</option>
                  <option value="01">Factura</option>
                </select>
              )}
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

        <footer className="caja-cobro-footer">
          {error && <p className="caja-cobro-error" role="alert">{error}</p>}
          {cajaCerrada && !error && (
            <p className="caja-cobro-warning" role="status">
              La caja seleccionada está cerrada: apertura el turno primero.
            </p>
          )}
          <div className="caja-cobro-footer-actions">
            <p>
              {soloBoletasIndividuales
                ? 'Se emitirá una boleta independiente por cada cuenta.'
                : 'Se emitirá una venta y un comprobante.'} Los medios se registran individualmente y solo el efectivo aumenta el arqueo físico.
            </p>
            <div>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
              <button
                type="button"
                className="btn btn-gold"
                disabled={busy || cajaCerrada || lineaInvalida || !pagosCubrenTotal || faltanAportes || pagos.length === 0}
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
      <div className="caja-cobro-item-name">
        <strong>{combo.cantidad} × {combo.nombre}</strong>
        <div>
          Precio promocional: {fmtPEN(combo.precioUnitario)} c/u
        </div>
      </div>
      <strong>{fmtPEN(combo.subTotal)}</strong>
    </div>
  );
}

function CajaMovimientoForm({
  cajaId,
  conceptos,
  metodos,
  onRegistrado,
}: {
  cajaId: number;
  conceptos: ConceptoCajaInfo[];
  metodos: MetodoPagoInfo[];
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
  const metodo = metodos.find((item) => item.id === metodoPagoId);
  const requiereBanco = metodo?.nombre.toUpperCase().includes('TRANSF') ?? false;

  const registrar = async () => {
    setEnviando(true);
    setFeedback(null);
    try {
      await registrarMovimientoCaja({
        cajaId,
        conceptoId,
        metodoPagoId,
        monto: Number(monto),
        descripcion,
        referencia,
        banco,
      });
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
        <select className="select" value={conceptoId} onChange={(event) => setConceptoId(Number(event.target.value))} aria-label="Concepto">
          {conceptos.map((item) => <option key={item.id} value={item.id}>{item.tipoMovimiento} · {item.nombre}</option>)}
        </select>
        <select className="select" value={metodoPagoId} onChange={(event) => setMetodoPagoId(Number(event.target.value))} aria-label="Medio del movimiento">
          {metodos.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
        </select>
        <NumericInput className="input" min="0.01" step="0.01" placeholder="Monto" value={monto} onChange={(event) => setMonto(event.target.value)} />
        <input className="input" maxLength={200} placeholder="Descripción" value={descripcion} onChange={(event) => setDescripcion(event.target.value)} />
        {metodo?.requiereReferencia && (
          <input className="input" maxLength={30} placeholder="Operación / referencia" value={referencia} onChange={(event) => setReferencia(event.target.value)} />
        )}
        {requiereBanco && (
          <input className="input" maxLength={60} placeholder="Banco" value={banco} onChange={(event) => setBanco(event.target.value)} />
        )}
        <button
          type="button"
          className="btn btn-gold"
          disabled={enviando || !Number.isFinite(Number(monto)) || Number(monto) <= 0 || descripcion.trim().length < 3 || (metodo?.requiereReferencia && !referencia.trim()) || (requiereBanco && !banco.trim())}
          onClick={() => void registrar()}
        >
          {enviando ? 'Registrando…' : 'Registrar'}
        </button>
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: 12, marginBottom: 0 }}>
        Ingresos, egresos, devoluciones y ajustes quedan asociados al turno activo. Los medios digitales no alteran el efectivo esperado.
      </p>
      {feedback && (
        <StaffFeedbackModal feedback={feedback} onClose={() => setFeedback(null)} />
      )}
    </section>
  );
}
