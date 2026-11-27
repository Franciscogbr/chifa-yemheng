import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bike, CalendarClock, Check, Clock3, History, MapPin, PackageCheck, ShoppingBag, WalletCards, X } from 'lucide-react';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { DeliveryWizard } from './components/DeliveryWizard';
import { DeliveryTracking } from './components/DeliveryTracking';
import { api } from '@/shared/services/api-client';
import type { DeliveryShared } from '@/shared/types/delivery';

const HISTORIAL_POR_PAGINA = 5;

interface DeliveryNavigationState {
  desdeComanda?: boolean;
}

function estadoDelivery(delivery: DeliveryShared): { label: string; className: string } {
  if (delivery.estadoSolicitud === 'R') return { label: 'Rechazado', className: 'y-chip bad' };
  if (delivery.estado === 'C') return { label: 'Cancelado', className: 'y-chip bad' };
  if (delivery.estado === 'E') return { label: 'Entregado', className: 'y-chip ok' };
  if (delivery.estado === 'R') return { label: 'En ruta', className: 'y-chip warn' };
  if (delivery.estadoSolicitud === 'P') return { label: 'Esperando confirmación', className: 'y-chip warn' };
  if (delivery.repartidorId) return { label: 'Repartidor asignado', className: 'y-chip warn' };
  return { label: 'En cocina', className: 'y-chip warn' };
}

function fechaDelivery(fecha: string): string {
  const parsed = new Date(fecha);
  return Number.isNaN(parsed.getTime())
    ? 'Fecha no disponible'
    : parsed.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

export function ClienteDeliveryPage() {
  const { cliente } = useClienteAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const desdeComanda = (location.state as DeliveryNavigationState | null)?.desdeComanda === true;
  const [deliveryActivo, setDeliveryActivo] = useState<DeliveryShared | null>(null);
  const [historial, setHistorial] = useState<DeliveryShared[]>([]);
  const [loadingDelivery, setLoadingDelivery] = useState(Boolean(cliente));
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [vista, setVista] = useState<'inicio' | 'nuevo' | 'seguimiento'>(() =>
    desdeComanda ? 'nuevo' : 'inicio',
  );
  const [deliverySeguimientoId, setDeliverySeguimientoId] = useState<number | null>(null);
  const [seguimientoDesdeHistorial, setSeguimientoDesdeHistorial] = useState(false);
  const [historialAbierto, setHistorialAbierto] = useState(false);
  const [paginaHistorial, setPaginaHistorial] = useState(1);
  const actualizarDeliveries = useCallback(() => setRetryKey((key) => key + 1), []);
  const volverDeSeguimiento = useCallback(() => {
    setVista('inicio');
    setDeliverySeguimientoId(null);
    if (seguimientoDesdeHistorial) setHistorialAbierto(true);
    setSeguimientoDesdeHistorial(false);
    actualizarDeliveries();
  }, [actualizarDeliveries, seguimientoDesdeHistorial]);

  useEffect(() => {
    if (!cliente) {
      setDeliveryActivo(null);
      setHistorial([]);
      setLoadingDelivery(false);
      return;
    }

    let cancelled = false;
    setLoadingDelivery(true);
    setDeliveryError(null);
    api.getMisDeliveriesCliente()
      .then(({ activo, historial: entregas }) => {
        if (cancelled) return;
        setDeliveryActivo(activo);
        setHistorial(entregas);
      })
      .catch((error: unknown) => {
        console.error('Error consultando deliveries del cliente:', error);
        if (!cancelled) {
          setDeliveryError('No pudimos consultar tu delivery activo ni el historial. Intenta nuevamente antes de crear otro pedido.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDelivery(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cliente?.id, retryKey]);

  useEffect(() => {
    if (!historialAbierto) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistorialAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [historialAbierto]);

  if (!cliente) {
    return (
      <div className="y-shell">
        <main className="y-cliente-page">
          <div className="y-head">
            <Link to="/cliente/inicio" className="y-icon-btn" aria-label="Volver"><ArrowLeft size={18} /></Link>
            <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Delivery</h2>
          </div>
          <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="delivery-guest-title">
            <div className="y-flow-hero__content">
              <span className="y-flow-hero__eyebrow">Pedido a domicilio</span>
              <h1 id="delivery-guest-title" className="y-flow-hero__title">Prepara tu pedido desde aquí.</h1>
              <p className="y-flow-hero__description">
                Explora la carta y conoce cómo preparar un pedido para recibirlo en casa.
              </p>
            </div>
          </section>
          <section className="y-guest-content" aria-label="Cómo funciona el delivery">
            <div className="y-guest-section-heading">
              <span className="y-cliente-kicker">El sabor llega a casa</span>
              <h2>Un pedido sencillo y claro</h2>
              <p>Revisa cada paso y el costo de envío antes de confirmar.</p>
            </div>
            <div className="y-guest-steps">
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><ShoppingBag size={23} /></span>
                <span className="y-guest-step__number">01</span>
                <h2>Elige tus platos</h2>
                <p>Revisa la carta y agrega al pedido lo que te gustaría disfrutar.</p>
              </article>
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><MapPin size={23} /></span>
                <span className="y-guest-step__number">02</span>
                <h2>Indica dónde recibirlo</h2>
                <p>Ingresa tu dirección y distrito para comprobar la cobertura.</p>
              </article>
              <article className="y-panel y-guest-step">
                <span className="y-guest-step__icon"><WalletCards size={23} /></span>
                <span className="y-guest-step__number">03</span>
                <h2>Revisa antes de confirmar</h2>
                <p>Verás el costo de envío y el resumen antes de enviar el pedido.</p>
              </article>
            </div>
            <div className="y-guest-explore-links">
              <Link to="/cliente/menu">Explora los platos disponibles <span aria-hidden="true">→</span></Link>
              <Link to="/cliente/reservas">¿Vienes al local? Conoce las reservas <span aria-hidden="true">→</span></Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (loadingDelivery) {
    return (
      <div className="y-shell y-responsive-page">
        <div className="y-panel" style={{ padding: 22 }}>Consultando tu delivery activo e historial…</div>
      </div>
    );
  }

  if (deliveryError) {
    return (
      <div className="y-shell y-responsive-page">
        <div className="y-head">
          <Link to="/cliente/inicio" className="y-icon-btn" aria-label="Volver"><ArrowLeft size={18} /></Link>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Delivery</h2>
        </div>
        <div className="y-panel" role="alert" style={{ padding: 22 }}>
          <p>{deliveryError}</p>
          <button className="y-btn red" onClick={() => setRetryKey((key) => key + 1)}>Volver a intentar</button>
        </div>
      </div>
    );
  }

  const totalPaginasHistorial = Math.max(1, Math.ceil(historial.length / HISTORIAL_POR_PAGINA));
  const paginaHistorialSegura = Math.min(paginaHistorial, totalPaginasHistorial);
  const historialVisible = historial.slice(
    (paginaHistorialSegura - 1) * HISTORIAL_POR_PAGINA,
    paginaHistorialSegura * HISTORIAL_POR_PAGINA,
  );

  const abrirHistorial = () => {
    setPaginaHistorial(1);
    setHistorialAbierto(true);
  };

  const crearPedido = () => setVista('nuevo');
  const volverDelNuevoPedido = () => {
    if (desdeComanda) {
      navigate('/cliente/comanda', { replace: true });
      return;
    }
    setVista('inicio');
  };

  return (
    <div className="y-shell">
      <div className="y-head">
        <Link to="/cliente/inicio" className="y-icon-btn" aria-label="Volver"><ArrowLeft size={18} /></Link>
        <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Delivery</h2>
      </div>

      <main className="y-cliente-page y-delivery-home">
        {vista === 'seguimiento' && deliverySeguimientoId !== null ? (
          <section className="y-delivery-view" aria-label="Seguimiento del delivery">
            {!seguimientoDesdeHistorial && (
              <button type="button" className="y-btn line sm y-delivery-back" onClick={volverDeSeguimiento}>
                <ArrowLeft size={16} aria-hidden="true" /> Volver a mis pedidos
              </button>
            )}
            <DeliveryTracking
              deliveryId={deliverySeguimientoId}
              esDeliveryActual={deliveryActivo?.id === deliverySeguimientoId}
              esSeguimientoHistorial={seguimientoDesdeHistorial}
              onVolver={volverDeSeguimiento}
            />
          </section>
        ) : vista === 'nuevo' && !deliveryActivo ? (
          <section className="y-delivery-view" aria-labelledby="delivery-new-title">
            <button type="button" className="y-btn line sm y-delivery-back" onClick={volverDelNuevoPedido}>
              <ArrowLeft size={16} aria-hidden="true" /> Volver
            </button>
            <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="delivery-new-title">
              <div className="y-flow-hero__content">
                <span className="y-flow-hero__eyebrow"><MapPin size={15} aria-hidden="true" /> Nuevo pedido</span>
                <h1 id="delivery-new-title" className="y-flow-hero__title">¿Dónde lo llevamos?</h1>
                <p className="y-flow-hero__description">
                  Indica dónde recibir tu pedido y revisa los detalles antes de enviarlo.
                </p>
              </div>
            </section>
            <section className="y-panel y-delivery-form-panel">
              <DeliveryWizard
                onBack={() => {
                  if (desdeComanda) {
                    navigate('/cliente/comanda', { replace: true });
                  } else {
                    navigate('/cliente/menu', { replace: true });
                  }
                }}
                onCreated={() => {
                  setVista('inicio');
                  setRetryKey((key) => key + 1);
                }}
                onActiveExists={() => setRetryKey((key) => key + 1)}
              />
            </section>
          </section>
        ) : (
          <section className="y-delivery-view" aria-labelledby="delivery-title">
            <section className="y-flow-hero y-cliente-flow-hero y-delivery-home__hero">
              <div className="y-flow-hero__content">
                <span className="y-flow-hero__eyebrow"><Bike size={15} aria-hidden="true" /> Servicio a domicilio</span>
                <h1 id="delivery-title" className="y-flow-hero__title">
                  {deliveryActivo ? 'Tu pedido, en seguimiento.' : 'Disfruta Yemheng en casa.'}
                </h1>
                <p className="y-flow-hero__description">
                  {deliveryActivo
                    ? 'Consulta el avance de tu pedido y vuelve a su seguimiento cuando quieras.'
                    : 'Arma tu pedido, indica dónde entregarlo y revisa todo antes de confirmar.'}
                </p>
              </div>
            </section>

            {deliveryActivo ? (
              <article className="y-panel y-delivery-active-card">
                <div className="y-delivery-active-card__icon" aria-hidden="true"><PackageCheck size={24} /></div>
                <div className="y-delivery-active-card__body">
                  <div className="y-delivery-active-card__heading">
                    <div>
                      <span className="y-cliente-kicker">Pedido activo</span>
                      <h2>Pedido #{deliveryActivo.pedidoId}</h2>
                    </div>
                    <span className={estadoDelivery(deliveryActivo).className}>{estadoDelivery(deliveryActivo).label}</span>
                  </div>
                  <p className="y-delivery-active-card__address">
                    <MapPin size={17} aria-hidden="true" />
                    <span>{deliveryActivo.direccion}{deliveryActivo.distrito ? `, ${deliveryActivo.distrito}` : ''}</span>
                  </p>
                  <div className="y-delivery-active-card__meta">
                    <span><CalendarClock size={15} aria-hidden="true" /> {fechaDelivery(deliveryActivo.fechaCreacion)}</span>
                    <span><WalletCards size={15} aria-hidden="true" /> Envío: S/ {deliveryActivo.costo.toFixed(2)}</span>
                  </div>
                  <div className="y-delivery-active-card__actions">
                    <button
                      type="button"
                      className="y-btn red"
                      onClick={() => {
                        setDeliverySeguimientoId(deliveryActivo.id);
                        setSeguimientoDesdeHistorial(false);
                        setVista('seguimiento');
                      }}
                    >
                      Ver estado <ArrowRight size={17} aria-hidden="true" />
                    </button>
                    <button type="button" className="y-btn line" onClick={abrirHistorial}>
                      <History size={17} aria-hidden="true" /> Ver historial
                    </button>
                  </div>
                </div>
              </article>
            ) : (
              <section className="y-panel y-delivery-start-card" aria-label="Comienza un pedido">
                <span className="y-delivery-start-card__icon" aria-hidden="true"><ShoppingBag size={25} /></span>
                <div className="y-delivery-start-card__copy">
                  <span className="y-cliente-kicker">Tu próximo antojo</span>
                  <h2>¿Qué te gustaría disfrutar?</h2>
                  <p>Al comenzar, podrás revisar tu selección y completar los datos de entrega.</p>
                </div>
                <div className="y-delivery-start-card__actions">
                  <button type="button" className="y-btn red" onClick={crearPedido}>
                    Hacer pedido <ArrowRight size={17} aria-hidden="true" />
                  </button>
                  <button type="button" className="y-btn line" onClick={abrirHistorial}>
                    <History size={17} aria-hidden="true" /> Ver historial
                    {historial.length > 0 && <span className="y-delivery-count">{historial.length}</span>}
                  </button>
                </div>
              </section>
            )}

            <section className="y-delivery-how" aria-label="Cómo funciona el delivery">
              <div className="y-delivery-how__heading">
                <span className="y-cliente-kicker">Simple y transparente</span>
                <h2>Tu pedido, paso a paso</h2>
              </div>
              <div className="y-delivery-how__steps">
                <article>
                  <span><ShoppingBag size={18} aria-hidden="true" /></span>
                  <div><strong>Elige tus platos</strong><p>Arma tu selección desde la carta.</p></div>
                </article>
                <article>
                  <span><MapPin size={18} aria-hidden="true" /></span>
                  <div><strong>Indica la entrega</strong><p>Completa dirección y distrito.</p></div>
                </article>
                <article>
                  <span><Check size={18} aria-hidden="true" /></span>
                  <div><strong>Confirma tu pedido</strong><p>Revisa los datos antes de enviarlo.</p></div>
                </article>
              </div>
            </section>
          </section>
        )}
      </main>

      {historialAbierto && (
        <div
          className="y-delivery-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistorialAbierto(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-history-title"
            className="y-panel y-delivery-history-modal"
          >
            <header className="y-delivery-history-modal__header">
              <div>
                <span className="y-cliente-kicker">Tus pedidos anteriores</span>
                <h2 id="delivery-history-title"><History size={20} aria-hidden="true" /> Historial de deliveries</h2>
                <p>Consulta los pedidos finalizados, cancelados o rechazados.</p>
              </div>
              <button
                type="button"
                className="y-icon-btn"
                aria-label="Cerrar historial"
                onClick={() => setHistorialAbierto(false)}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </header>

            {historial.length === 0 ? (
              <div className="y-delivery-history-empty">
                <span><Clock3 size={22} aria-hidden="true" /></span>
                <strong>Aún no tienes pedidos anteriores</strong>
                <p>Cuando completes o canceles un delivery, aparecerá aquí.</p>
              </div>
            ) : (
              <>
                <div className="y-delivery-history-list">
                  {historialVisible.map((delivery) => {
                    const estado = estadoDelivery(delivery);
                    return (
                      <article key={delivery.id} className="y-delivery-history-item">
                        <div className="y-delivery-history-item__heading">
                          <div>
                            <strong>Pedido #{delivery.pedidoId}</strong>
                            <span><CalendarClock size={14} aria-hidden="true" /> {fechaDelivery(delivery.fechaCreacion)}</span>
                          </div>
                          <span className={estado.className}>{estado.label}</span>
                        </div>
                        <p className="y-delivery-history-item__address">
                          <MapPin size={15} aria-hidden="true" />
                          <span>{delivery.direccion}{delivery.distrito ? `, ${delivery.distrito}` : ''}</span>
                        </p>
                        <div className="y-delivery-history-item__total">
                          <span><PackageCheck size={14} aria-hidden="true" /> Delivery #{delivery.id}</span>
                          {delivery.totalPedido !== undefined && (
                            <strong>S/ {(delivery.totalPedido + delivery.costo).toFixed(2)}</strong>
                          )}
                        </div>
                        <button
                          type="button"
                          className="y-btn line sm"
                          onClick={() => {
                            setHistorialAbierto(false);
                            setDeliverySeguimientoId(delivery.id);
                            setSeguimientoDesdeHistorial(true);
                            setVista('seguimiento');
                          }}
                        >
                          Ver <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      </article>
                    );
                  })}
                </div>
                {totalPaginasHistorial > 1 && (
                  <footer className="y-delivery-history-modal__footer">
                    <span>{historial.length} pedidos · Página {paginaHistorialSegura} de {totalPaginasHistorial}</span>
                    <div>
                      <button
                        type="button"
                        className="y-btn line sm"
                        disabled={paginaHistorialSegura <= 1}
                        onClick={() => setPaginaHistorial((page) => Math.max(1, page - 1))}
                      >
                        Anterior
                      </button>
                      <button
                        type="button"
                        className="y-btn line sm"
                        disabled={paginaHistorialSegura >= totalPaginasHistorial}
                        onClick={() => setPaginaHistorial((page) => Math.min(totalPaginasHistorial, page + 1))}
                      >
                        Siguiente
                      </button>
                    </div>
                  </footer>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
