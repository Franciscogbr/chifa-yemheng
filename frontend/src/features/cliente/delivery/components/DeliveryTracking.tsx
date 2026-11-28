import { useEffect, useState } from 'react';
import { ArrowLeft, Bike, Check, Clock3, MapPin, PackageCheck, Phone, ReceiptText, UserRound, X } from 'lucide-react';
import { Loading } from '../../../../components/ui';
import { MapLeaflet } from '@/shared/ui/MapLeaflet';
import { useDeliveryUbicacion } from '@/shared/hooks/useDeliveryUbicacion';
import { api } from '@/shared/services/api-client';
import { ComprobanteFactura } from '../../../staff/caja/ComprobanteFactura';
import { ComprobanteTicket } from '../../../staff/caja/ComprobanteTicket';
import type { ComprobanteData } from '@/shared/types/comprobante';

const ESTADO_LABEL: Record<DeliverySituacion, string> = {
  P: 'Pendiente',
  R: 'En ruta',
  E: 'Entregado',
  C: 'Cancelado',
};

const PASOS = [
  { label: 'Solicitud enviada', icon: PackageCheck },
  { label: 'Aceptada por el local', icon: Check },
  { label: 'En preparación', icon: Clock3 },
  { label: 'Platos listos', icon: Check },
  { label: 'Repartidor asignado', icon: UserRound },
  { label: 'En ruta', icon: Bike },
  { label: 'Entregado', icon: Check },
];

type DeliverySituacion = 'P' | 'R' | 'E' | 'C';

function hora(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
}

function DeliveryComprobanteCompartido({ data, onClose }: { data: ComprobanteData; onClose: () => void }) {
  return data.venta?.['tipodocumento'] === '01'
    ? <ComprobanteFactura data={data} onClose={onClose} />
    : <ComprobanteTicket data={data} onClose={onClose} />;
}

function DeliveryComprobantePreparacionModal({
  cargando,
  error,
  onReintentar,
  onCerrar,
}: {
  cargando: boolean;
  error: boolean;
  onReintentar: () => void;
  onCerrar: () => void;
}) {
  return (
    <div
      className="y-delivery-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCerrar();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="delivery-receipt-preparing-title"
        className="y-panel"
        style={{ width: 'min(100%, 480px)', padding: 24 }}
      >
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            <span className="y-cliente-kicker">Comprobante de pago</span>
            <h2 id="delivery-receipt-preparing-title" className="font-d mt-1 text-xl">Tu comprobante</h2>
          </div>
          <button type="button" className="y-icon-btn" aria-label="Cerrar comprobante" onClick={onCerrar}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center" role="status">
          <ReceiptText size={28} className="mx-auto mb-2 text-amber-700" aria-hidden="true" />
          <p className="mb-1 font-semibold text-amber-900">
            {cargando ? 'Buscando comprobante…' : 'Comprobante en preparación'}
          </p>
          {!cargando && (
            <>
              <p className="mb-4 text-sm text-amber-800">
                {error
                  ? 'No pudimos cargar el comprobante. Inténtalo nuevamente en unos momentos.'
                  : 'El comprobante todavía no está disponible. Puedes volver a consultar en unos momentos.'}
              </p>
              <button type="button" className="y-btn line" onClick={onReintentar}>
                Volver a consultar
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export function DeliveryTracking({
  deliveryId,
  esDeliveryActual = false,
  esSeguimientoHistorial = false,
  onVolver,
}: {
  deliveryId: number;
  esDeliveryActual?: boolean;
  esSeguimientoHistorial?: boolean;
  onVolver: () => void;
}) {
  const { ubicacion, loading, error, refresh } = useDeliveryUbicacion(deliveryId);
  const [comprobante, setComprobante] = useState<ComprobanteData | null>(null);
  const [modal, setModal] = useState<'courier' | 'map' | 'receipt' | null>(null);
  const [cargandoComprobante, setCargandoComprobante] = useState(false);
  const [errorComprobante, setErrorComprobante] = useState(false);

  useEffect(() => {
    if (!modal && !esSeguimientoHistorial) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modal === 'receipt') setModal(null);
      else if (esSeguimientoHistorial) onVolver();
      else setModal(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [modal, esSeguimientoHistorial, onVolver]);

  const cargarComprobante = async () => {
    if (!deliveryId) return;
    setCargandoComprobante(true);
    setErrorComprobante(false);
    try {
      const referencia = await api.getDeliveryComprobante(deliveryId);
      const data = await api.getClienteComprobante(referencia.id_venta);
      setComprobante(data);
    } catch (e) {
      console.error('Error cargando comprobante:', e);
      setErrorComprobante(true);
    } finally {
      setCargandoComprobante(false);
    }
  };

  if (loading && !ubicacion) {
    if (esSeguimientoHistorial) {
      return (
        <div className="y-delivery-modal-backdrop">
          <section role="dialog" aria-modal="true" aria-label="Cargando pedido del historial" className="y-panel" style={{ width: 'min(100%, 620px)', padding: 24 }}>
            <Loading text="Cargando pedido…" compact />
          </section>
        </div>
      );
    }
    return (
      <div className="y-shell y-responsive-page">
        <Loading text="Cargando seguimiento…" compact />
      </div>
    );
  }

  if (!ubicacion) {
    if (esSeguimientoHistorial) {
      return (
        <div className="y-delivery-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) onVolver();
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="delivery-history-error-title" className="y-panel" style={{ width: 'min(100%, 620px)', padding: 24 }}>
            <header className="mb-4 flex items-start justify-between gap-4">
              <h2 id="delivery-history-error-title" className="font-d m-0 text-xl">No se pudo cargar el pedido</h2>
              <button type="button" className="y-icon-btn" aria-label="Cerrar" onClick={onVolver}><X size={18} /></button>
            </header>
            <p role="alert">
              {error === 'not-found'
                ? 'No encontramos información de este delivery.'
                : 'No se pudo cargar el detalle del pedido.'}
            </p>
            <button type="button" className="y-btn red" onClick={() => void refresh()}>Volver a intentar</button>
          </section>
        </div>
      );
    }
    return (
      <div className="y-shell y-responsive-page">
        <div className="y-head">
          <button type="button" className="y-icon-btn" aria-label="Volver a mis pedidos" onClick={onVolver}><ArrowLeft size={18} /></button>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Seguimiento delivery</h2>
        </div>
        <div className="y-panel" role="alert" style={{ padding: 22 }}>
          <p>
            {error === 'not-found'
              ? 'No encontramos información de este delivery.'
              : 'No se pudo cargar el seguimiento del delivery.'}
          </p>
          <button type="button" className="y-btn red" onClick={() => void refresh()}>
            Volver a intentar
          </button>
        </div>
      </div>
    );
  }

  const lineasPedido = [
    ...(ubicacion.items ?? []).map((item) => ({
      id: `producto-${item.idProducto}`,
      nombre: item.nombre,
      cantidad: item.cantidad,
      subTotal: item.subTotal,
      nota: item.nota,
    })),
    ...(ubicacion.combos ?? []).map((combo) => ({
      id: `combo-${combo.idPedidoCombo}`,
      nombre: combo.nombre,
      cantidad: combo.cantidad,
      subTotal: combo.subTotal,
      nota: null,
    })),
  ];
  const envio = ubicacion.costo_envio ?? 0;
  const subtotal = lineasPedido.reduce((sum, item) => sum + item.subTotal, 0);
  const total = (ubicacion.totalPedido ?? subtotal) + envio;
  const yaPagado = ubicacion.montoPagado ?? 0;
  const montoPorCobrar = Math.max(0, total - yaPagado);
  const pasoActual = ubicacion.estado_solicitud === 'P'
    ? 0
    : ubicacion.situacion === 'R'
      ? 5
      : ubicacion.situacion === 'E'
        ? 6
        : ubicacion.id_repartidor
          ? 4
          : ubicacion.platos_listos
            ? 3
            : 2;

  const pins = [
    ubicacion.lat_cliente !== null && ubicacion.lng_cliente !== null
      ? { lat: ubicacion.lat_cliente, lng: ubicacion.lng_cliente, label: 'Dirección de entrega', color: 'blue' as const }
      : null,
    ubicacion.lat_repartidor !== null && ubicacion.lng_repartidor !== null
      ? { lat: ubicacion.lat_repartidor, lng: ubicacion.lng_repartidor, label: 'Repartidor', color: 'red' as const }
      : null,
  ].filter((p): p is NonNullable<typeof p> => p !== null);
  const center: [number, number] | undefined = pins.length === 0
    ? undefined
    : pins.length === 1
      ? [pins[0].lat, pins[0].lng]
      : [(pins[0].lat + pins[1].lat) / 2, (pins[0].lng + pins[1].lng) / 2];

  const estadoEntregado = ubicacion.situacion === 'E' && yaPagado > 0 && montoPorCobrar <= 0;
  const boletaPendienteLabel = estadoEntregado
    ? 'Comprobante en preparación'
    : ubicacion.situacion === 'E'
      ? 'Comprobante disponible al confirmar el pago'
      : 'Comprobante disponible al completar la entrega y el pago';
  const estadoLabel = ubicacion.estado_solicitud === 'R'
    ? 'Rechazado'
    : ubicacion.estado_solicitud === 'P'
      ? 'Esperando confirmación'
      : ubicacion.situacion === 'P' && ubicacion.id_repartidor
        ? 'Repartidor asignado'
        : ubicacion.situacion === 'P'
          ? ubicacion.platos_listos
            ? 'Platos listos; esperando repartidor'
            : 'En preparación'
          : ESTADO_LABEL[ubicacion.situacion];

  if (esSeguimientoHistorial) {
    if (modal === 'receipt') {
      return comprobante ? (
        <DeliveryComprobanteCompartido data={comprobante} onClose={() => setModal(null)} />
      ) : (
        <DeliveryComprobantePreparacionModal
          cargando={cargandoComprobante}
          error={errorComprobante}
          onReintentar={() => void cargarComprobante()}
          onCerrar={() => setModal(null)}
        />
      );
    }

    return (
      <div
        className="y-delivery-modal-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onVolver();
        }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="delivery-history-detail-title"
          className="y-panel"
          style={{ width: 'min(100%, 620px)', maxHeight: 'min(88vh, 780px)', overflowY: 'auto', padding: 'clamp(20px, 4vw, 28px)' }}
        >
          <header className="y-delivery-detail-card__header">
            <div>
              <span className="y-cliente-kicker">Resumen del pedido</span>
              <h2 id="delivery-history-detail-title" className="font-d">Pedido #{ubicacion.id_pedido}</h2>
            </div>
            <span className={`y-delivery-detail-card__status y-delivery-detail-card__status--${ubicacion.situacion.toLowerCase()}`}>
              {estadoLabel}
            </span>
            <button type="button" className="y-icon-btn" aria-label="Cerrar detalle" onClick={onVolver}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <section className="y-delivery-detail-card__section y-delivery-detail-card__address mt-4" aria-label="Dirección de entrega">
                <span className="y-delivery-detail-card__icon"><MapPin size={18} aria-hidden="true" /></span>
                <div>
                  <span className="y-delivery-detail-card__label">Dirección de entrega</span>
                  <p>{ubicacion.direccion_entrega || '—'}{ubicacion.distrito ? `, ${ubicacion.distrito}` : ''}</p>
                </div>
                {ubicacion.referencia && (
                  <div className="y-delivery-detail-card__address-extra">
                    <span className="y-delivery-detail-card__label">Referencia</span>
                    <p>{ubicacion.referencia}</p>
                  </div>
                )}
                {ubicacion.telefono && (
                  <div className="y-delivery-detail-card__address-extra y-delivery-detail-card__address-phone">
                    <span className="y-delivery-detail-card__icon"><Phone size={15} aria-hidden="true" /></span>
                    <div><span className="y-delivery-detail-card__label">Teléfono</span><p>{ubicacion.telefono}</p></div>
                  </div>
                )}
              </section>

              <section className="y-delivery-detail-card__section mt-3" aria-label="Productos del pedido">
                <div className="y-delivery-detail-card__section-title">
                  <div><ReceiptText size={17} aria-hidden="true" /><h4>Productos del pedido</h4></div>
                  <span>{lineasPedido.length} ítem(es)</span>
                </div>
                {lineasPedido.length > 0 ? (
                  <div className="y-delivery-detail-card__items">
                    {lineasPedido.map((item) => (
                      <div key={item.id} className="y-delivery-detail-card__item">
                        <p><b>{item.cantidad}×</b> {item.nombre}</p>
                        {item.nota && <small>Nota: {item.nota}</small>}
                        <strong>S/ {item.subTotal.toFixed(2)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="y-delivery-detail-card__empty">El detalle de platos no está disponible.</p>
                )}
              </section>

              <section className="y-delivery-detail-card__totals mt-3" aria-label="Resumen de pago">
                <div><span>Subtotal</span><strong>S/ {subtotal.toFixed(2)}</strong></div>
                <div><span>Envío</span><strong>S/ {envio.toFixed(2)}</strong></div>
                <div className="y-delivery-detail-card__grand-total"><span>Total a pagar</span><strong>S/ {total.toFixed(2)}</strong></div>
              </section>

              <section className="y-delivery-detail-card__payment mt-3" aria-label="Estado de pago">
                <div className="y-delivery-detail-card__payment-row">
                  <span>Método de pago</span><strong>{ubicacion.metodoPago || 'Por definir'}</strong>
                </div>
                <div className="y-delivery-detail-card__payment-row">
                  <span>Ya pagado</span><strong>S/ {yaPagado.toFixed(2)}</strong>
                </div>
                <div className={`y-delivery-detail-card__balance ${montoPorCobrar > 0 ? 'is-pending' : 'is-paid'}`}>
                  {montoPorCobrar > 0 ? `Por cobrar: S/ ${montoPorCobrar.toFixed(2)}` : 'Pagado en su totalidad'}
                </div>
              </section>

              {ubicacion.situacion === 'E' && ubicacion.f_entrega && (
                <section className="y-delivery-detail-card__section y-delivery-history-delivery-time mt-3" aria-label="Hora de entrega">
                  <span className="y-delivery-detail-card__icon"><Check size={16} aria-hidden="true" /></span>
                  <div>
                    <span className="y-delivery-detail-card__label">Entregado a las</span>
                    <p>{new Date(ubicacion.f_entrega).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true })}</p>
                  </div>
                </section>
              )}

              {estadoEntregado && (
                <div className="mt-4">
                  <button
                    type="button"
                    className="y-btn red inline-flex w-full items-center justify-center gap-2"
                    onClick={() => {
                      setModal('receipt');
                      if (!comprobante && !cargandoComprobante) void cargarComprobante();
                    }}
                    disabled={cargandoComprobante}
                  >
                    {cargandoComprobante ? (
                      <span className="y-delivery-state__spinner" aria-hidden="true" />
                    ) : (
                      <ReceiptText size={18} aria-hidden="true" />
                    )}
                    {cargandoComprobante
                      ? 'Cargando comprobante…'
                      : 'Ver mi comprobante'}
                  </button>
                  {errorComprobante && (
                    <div className="mt-2 text-center" role="status">
                      <p className="mb-2 text-sm text-amber-800">Comprobante en preparación. Inténtalo nuevamente.</p>
                      <button type="button" className="y-btn line sm" onClick={() => void cargarComprobante()} disabled={cargandoComprobante}>
                        Volver a consultar
                      </button>
                    </div>
                  )}
                </div>
              )}
        </section>
      </div>
    );
  }

  /* ---------- Estado: Entregado + pagado ---------- */
  if (estadoEntregado && esDeliveryActual) {
    if (modal === 'receipt') {
      return comprobante ? (
        <DeliveryComprobanteCompartido data={comprobante} onClose={() => setModal(null)} />
      ) : (
        <DeliveryComprobantePreparacionModal
          cargando={cargandoComprobante}
          error={errorComprobante}
          onReintentar={() => void cargarComprobante()}
          onCerrar={() => setModal(null)}
        />
      );
    }

    return (
      <div
        className="y-delivery-modal-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onVolver();
        }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="delivery-paid-title"
          className="y-panel"
          style={{ width: 'min(100%, 620px)', maxHeight: 'min(88vh, 780px)', overflowY: 'auto', padding: 'clamp(20px, 4vw, 32px)' }}
        >
          <div className="max-w-lg mx-auto">
            <header className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100">
                  <Check size={25} className="text-green-600" aria-hidden="true" />
                </div>
                <div>
                  <span className="y-cliente-kicker">Pedido completado</span>
                  <h1 id="delivery-paid-title" className="font-d mt-1 text-xl text-gray-900">¡Gracias por tu compra!</h1>
                </div>
              </div>
              <button
                type="button"
                className="y-icon-btn shrink-0"
                aria-label="Cerrar confirmación"
                onClick={onVolver}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="flex flex-col items-center justify-center gap-4">
              <p className="mb-0 text-center text-gray-600">Tu pedido fue entregado y el pago está confirmado.</p>

              <div className="y-delivery-paid-info">
                {ubicacion.f_entrega && (
                  <div>
                    <span className="y-delivery-paid-info__label">Entregado</span>
                    <strong>{new Date(ubicacion.f_entrega).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })}</strong>
                  </div>
                )}
                <div>
                  <span className="y-delivery-paid-info__label">Repartidor</span>
                  <strong>{ubicacion.repartidor || '—'}</strong>
                </div>
                <div>
                  <span className="y-delivery-paid-info__label">Método de pago</span>
                  <strong>{ubicacion.metodoPago || '—'}</strong>
                </div>
                <div className="y-delivery-paid-info__address">
                  <MapPin size={17} aria-hidden="true" />
                  <div>
                    <span className="y-delivery-paid-info__label">Dirección de entrega</span>
                    <strong>{ubicacion.direccion_entrega}{ubicacion.distrito ? `, ${ubicacion.distrito}` : ''}</strong>
                  </div>
                </div>
              </div>

              <section className="y-delivery-detail-card__section w-full text-left" aria-label="Productos del pedido">
                <div className="y-delivery-detail-card__section-title">
                  <div><ReceiptText size={17} aria-hidden="true" /><h4>Productos del pedido</h4></div>
                  <span>{lineasPedido.length} ítem(es)</span>
                </div>
                {lineasPedido.length > 0 ? (
                  <div className="y-delivery-detail-card__items">
                    {lineasPedido.map((item) => (
                      <div key={item.id} className="y-delivery-detail-card__item">
                        <p><b>{item.cantidad}×</b> {item.nombre}</p>
                        {item.nota && <small>Nota: {item.nota}</small>}
                        <strong>S/ {item.subTotal.toFixed(2)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-600">El detalle de platos no está disponible.</p>
                )}
              </section>

              <section className="y-delivery-detail-card__payment mt-3 text-left" aria-label="Resumen final del pago">
                <div className="y-delivery-detail-card__payment-row">
                  <span>Subtotal</span>
                  <strong>S/ {subtotal.toFixed(2)}</strong>
                </div>
                <div className="y-delivery-detail-card__payment-row">
                  <span>Envío confirmado</span>
                  <strong>S/ {envio.toFixed(2)}</strong>
                </div>
                <div className="y-delivery-detail-card__balance is-paid">
                  Total pagado: S/ {yaPagado.toFixed(2)}
                </div>
              </section>

              <div className="w-full">
                <button
                  type="button"
                  className="y-btn red inline-flex w-full items-center justify-center gap-2"
                  onClick={() => {
                    setModal('receipt');
                    if (!comprobante && !cargandoComprobante) {
                      void cargarComprobante();
                    }
                  }}
                  disabled={cargandoComprobante}
                >
                  <ReceiptText size={18} aria-hidden="true" />
                  {cargandoComprobante ? 'Buscando comprobante…' : 'Ver mi comprobante'}
                </button>
                {!comprobante && (
                  <p className="mb-0 mt-2 text-center text-sm text-gray-500" role="status">
                    {errorComprobante ? 'Comprobante en preparación. Puedes volver a consultar.' : boletaPendienteLabel}
                  </p>
                )}
              </div>
            </div>
              <div className="mt-3 flex w-full justify-center">
                <button type="button" className="y-btn line inline-flex items-center gap-2" onClick={onVolver}>
                  Volver a mis pedidos
                </button>
              </div>

          </div>
        </section>
      </div>
    );
  }

  /* ---------- Estado: Cancelado ---------- */
  if (ubicacion.situacion === 'C') {
    return (
      <div className="y-shell y-responsive-page">
        <div className="y-head">
          <button type="button" className="y-icon-btn" aria-label="Volver a mis pedidos" onClick={onVolver}><ArrowLeft size={18} /></button>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Delivery cancelado</h2>
        </div>
        <div className="y-panel" style={{ padding: 22 }}>
          <div className="max-w-md mx-auto text-center">
            <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
              <span style={{ fontSize: 32 }}>❌</span>
            </div>
            <h1 className="font-bold text-gray-900 mb-2">Delivery cancelado</h1>
            <p className="text-gray-600 mb-6">
              Tu delivery fue cancelado. Si crees que es un error, contacta al restaurante para más información.
            </p>
            <div className="mt-8 flex justify-center">
              <button type="button" className="y-btn red inline-flex items-center gap-2" onClick={onVolver}>
                Volver a mis pedidos
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Seguimiento normal (P / R / E sin pagar) ---------- */
  return (
    <div className="y-shell y-responsive-page">
      <div className="y-head">
        <button type="button" className="y-icon-btn" aria-label="Volver a mis pedidos" onClick={onVolver}><ArrowLeft size={18} /></button>
        <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Seguimiento delivery</h2>
      </div>
      {error && (
        <div className="y-panel" role="alert" style={{ padding: 16 }}>
          <p>
            {error === 'not-found'
              ? 'No encontramos información actualizada de este delivery.'
              : 'No se pudo actualizar el seguimiento del delivery.'}
          </p>
          <button type="button" className="y-btn red" onClick={() => void refresh()}>
            Volver a intentar
          </button>
        </div>
      )}
      <div className="y-panel" style={{ padding: 22 }}>
        <>
            {ubicacion.estado_solicitud !== 'R' && (
              <div className="y-track">
                {PASOS.map((p, i) => {
                  const done = i < pasoActual;
                  const now = i === pasoActual;
                  return (
                    <div key={p.label} className={`y-tstep ${done ? 'done' : ''} ${now ? 'now' : ''}`}>
                      <div className="dot"><p.icon size={16} /></div>
                      <div>
                        <b>{p.label}</b>
                        <small>{done ? 'Completado' : now ? 'En curso' : 'Pendiente'}</small>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="y-delivery-detail-card">
              <header className="y-delivery-detail-card__header">
                <div>
                  <span className="y-cliente-kicker">Resumen del pedido</span>
                  <h3>Pedido #{ubicacion.id_pedido}</h3>
                </div>
                <span className={`y-delivery-detail-card__status y-delivery-detail-card__status--${ubicacion.situacion.toLowerCase()}`}>
                  {estadoLabel}
                </span>
              </header>
              {ubicacion.estado_solicitud !== 'A' && (
                <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${
                  ubicacion.estado_solicitud === 'R'
                    ? 'bg-red-50 text-red-700'
                    : 'bg-amber-50 text-amber-800'
                }`} role="status">
                  {ubicacion.estado_solicitud === 'R'
                    ? 'El local rechazó esta solicitud. Comunícate con el local para más información.'
                    : 'Tu solicitud fue enviada y está pendiente de confirmación por el local.'}
                </p>
              )}

              <section className="y-delivery-detail-card__section y-delivery-detail-card__address" aria-label="Dirección de entrega">
                <span className="y-delivery-detail-card__icon"><MapPin size={18} aria-hidden="true" /></span>
                <div>
                  <span className="y-delivery-detail-card__label">Dirección de entrega</span>
                  <p>{ubicacion.direccion_entrega || '—'}{ubicacion.distrito ? `, ${ubicacion.distrito}` : ''}</p>
                </div>
                {ubicacion.referencia && (
                  <div className="y-delivery-detail-card__address-extra">
                    <span className="y-delivery-detail-card__label">Referencia</span>
                    <p>{ubicacion.referencia}</p>
                  </div>
                )}
                {ubicacion.telefono && (
                  <div className="y-delivery-detail-card__address-extra y-delivery-detail-card__address-phone">
                    <span className="y-delivery-detail-card__icon"><Phone size={15} aria-hidden="true" /></span>
                    <div>
                      <span className="y-delivery-detail-card__label">Teléfono</span>
                      <p>{ubicacion.telefono}</p>
                    </div>
                  </div>
                )}
              </section>

              {lineasPedido.length > 0 ? (
                <section className="y-delivery-detail-card__section" aria-label="Productos del pedido">
                  <div className="y-delivery-detail-card__section-title">
                    <div><ReceiptText size={17} aria-hidden="true" /><h4>Productos del pedido</h4></div>
                    <span>{lineasPedido.length} ítem(es)</span>
                  </div>
                  <div className="y-delivery-detail-card__items">
                    {lineasPedido.map((item) => (
                      <div key={item.id} className="y-delivery-detail-card__item">
                        <div>
                          <p><b>{item.cantidad}×</b> {item.nombre}</p>
                          {item.nota && <small>Nota: {item.nota}</small>}
                        </div>
                        <strong>S/ {item.subTotal.toFixed(2)}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <section className="y-delivery-detail-card__section y-delivery-detail-card__empty" aria-label="Productos del pedido">
                  <span>El detalle de platos estará disponible cuando el pedido sea registrado por caja.</span>
                </section>
              )}

              <section className="y-delivery-detail-card__totals" aria-label="Resumen de pago">
                <div><span>Subtotal</span><strong>S/ {subtotal.toFixed(2)}</strong></div>
                <div>
                  <span>Envío{ubicacion.costo_envio_confirmado === false ? ' estimado' : ''}</span>
                  <strong>S/ {envio.toFixed(2)}</strong>
                </div>
                <div className="y-delivery-detail-card__grand-total"><span>Total a pagar</span><strong>S/ {total.toFixed(2)}</strong></div>
              </section>

              <section className="y-delivery-detail-card__payment" aria-label="Estado de pago">
                <div className="y-delivery-detail-card__payment-row">
                  <span>Método de pago</span>
                  <strong>{ubicacion.metodoPago || 'Por definir'}</strong>
                </div>
                <div className="y-delivery-detail-card__payment-row">
                  <span>Ya pagado</span>
                  <strong>S/ {yaPagado.toFixed(2)}</strong>
                </div>
                <div className={`y-delivery-detail-card__balance ${montoPorCobrar > 0 ? 'is-pending' : 'is-paid'}`}>
                  {montoPorCobrar > 0 ? `Por cobrar: S/ ${montoPorCobrar.toFixed(2)}` : 'Pagado en su totalidad'}
                </div>
                {ubicacion.costo_envio_confirmado === false && (
                  <p className="y-delivery-detail-card__notice">
                    El costo de envío aún no ha sido confirmado por el local. El total puede variar.
                  </p>
                )}
              </section>

              <section className="y-delivery-detail-card__timeline" aria-label="Datos de entrega">
                {ubicacion.situacion === 'R' && ubicacion.f_salida && (
                  <div>
                    <span className="y-delivery-detail-card__icon"><Bike size={16} aria-hidden="true" /></span>
                    <div><span className="y-delivery-detail-card__label">Salida</span><p>{hora(ubicacion.f_salida)}</p></div>
                  </div>
                )}
                {ubicacion.situacion === 'E' && ubicacion.f_entrega && (
                  <div>
                    <span className="y-delivery-detail-card__icon"><Check size={16} aria-hidden="true" /></span>
                    <div><span className="y-delivery-detail-card__label">Entregado a las</span><p>{hora(ubicacion.f_entrega)}</p></div>
                  </div>
                )}
              </section>

              {((ubicacion.situacion === 'P' && ubicacion.id_repartidor !== null) || ubicacion.situacion === 'R') && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {ubicacion.situacion === 'P' && ubicacion.id_repartidor !== null && (
                    <button type="button" className="y-btn line" onClick={() => setModal('courier')}>
                      <UserRound size={17} aria-hidden="true" /> Datos del repartidor
                    </button>
                  )}
                  {ubicacion.situacion === 'R' && (
                    <button type="button" className="y-btn red" onClick={() => setModal('map')}>
                      <MapPin size={17} aria-hidden="true" /> Ver ubicación del repartidor
                    </button>
                  )}
                </div>
              )}
            </div>
            {estadoEntregado ? (
              <button
                type="button"
                className="y-btn red mt-5 inline-flex items-center gap-2"
                onClick={() => {
                  setModal('receipt');
                  if (!comprobante && !cargandoComprobante) void cargarComprobante();
                }}
                disabled={cargandoComprobante}
              >
                <ReceiptText size={18} aria-hidden="true" /> {cargandoComprobante ? 'Buscando comprobante…' : 'Ver mi comprobante'}
              </button>
            ) : (
              <button type="button" className="y-btn line mt-5" disabled aria-disabled="true">
                <ReceiptText size={18} aria-hidden="true" /> {boletaPendienteLabel}
              </button>
            )}
          </>
      </div>
      {modal && !(modal === 'receipt' && comprobante) && (
        <div
          className="y-delivery-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModal(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-tracking-modal-title"
            className="y-panel"
            style={{ width: 'min(100%, 760px)', maxHeight: '88vh', overflowY: 'auto', padding: 22 }}
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <span className="y-cliente-kicker">
                  {modal === 'courier' ? 'Tu entrega' : modal === 'map' ? 'Seguimiento en ruta' : 'Comprobante de pago'}
                </span>
                <h2 id="delivery-tracking-modal-title" className="font-d mt-1 text-xl">
                {modal === 'courier' ? 'Datos del repartidor' : modal === 'map' ? 'Ubicación del repartidor' : 'Tu comprobante'}
                </h2>
              </div>
              <button type="button" className="y-icon-btn" aria-label="Cerrar" onClick={() => setModal(null)}>
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            {modal === 'receipt' ? (
              comprobante ? (
                <p className="mt-5 text-center text-sm text-gray-600" role="status">
                  Preparando el visor PDF del comprobante…
                </p>
              ) : (
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-center" role="status">
                  <ReceiptText size={28} className="mx-auto mb-2 text-amber-700" aria-hidden="true" />
                  <p className="mb-1 font-semibold text-amber-900">Comprobante en preparación</p>
                  <p className="mb-4 text-sm text-amber-800">
                    {errorComprobante
                      ? 'No pudimos cargar el comprobante. Inténtalo nuevamente en unos momentos.'
                      : 'El comprobante todavía no está disponible. Puedes volver a consultar en unos momentos.'}
                  </p>
                  <button
                    type="button"
                    className="y-btn line"
                    onClick={() => void cargarComprobante()}
                    disabled={cargandoComprobante}
                  >
                    {cargandoComprobante ? 'Consultando…' : 'Volver a consultar'}
                  </button>
                </div>
              )
            ) : modal === 'courier' ? (
              <div className="mt-5 grid gap-3">
                <div className="y-delivery-detail-card__section">
                  <span className="y-delivery-detail-card__label">Repartidor asignado</span>
                  <p className="mt-1 font-semibold">{ubicacion.repartidor || 'El nombre aún no está disponible.'}</p>
                </div>
                <div className="y-delivery-detail-card__section">
                  <span className="y-delivery-detail-card__label">Dirección de entrega</span>
                  <p className="mt-1">{ubicacion.direccion_entrega}{ubicacion.distrito ? `, ${ubicacion.distrito}` : ''}</p>
                </div>
              </div>
            ) : (
              <div className="mt-5">
                {pins.length > 0 ? (
                  <MapLeaflet pins={pins} readonly center={center} zoom={14} height="min(55vh, 440px)" />
                ) : (
                  <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
                    Aún no hay coordenadas disponibles para mostrar en el mapa.
                  </p>
                )}
                <p className="mt-3 text-sm text-gray-600" role="status">
                  {ubicacion.f_ubicacion
                    ? `Última ubicación recibida: ${hora(ubicacion.f_ubicacion)}`
                    : 'Todavía no se ha recibido una ubicación del repartidor.'}
                </p>
              </div>
            )}
          </section>
        </div>
      )}
      {modal === 'receipt' && comprobante && (
        <DeliveryComprobanteCompartido data={comprobante} onClose={() => setModal(null)} />
      )}
    </div>
  );
}
