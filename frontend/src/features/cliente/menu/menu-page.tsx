import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, ScanLine, ClipboardCheck, Minus, Plus, ShoppingCart } from 'lucide-react';
import { Loading } from '../../../components/ui';
import { useCart } from '../../../contexts/CartContext';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { useModoCliente } from '../auth/cliente-mode';
import { obtenerUbicacionPedidoQr, prepararEscaneoPedidoQr } from '../mesa/qr-order-location';
import {
  guardarPedidoMesa,
  guardarVisitaSesion,
  leerQrMesa,
  leerVisitaSesion,
} from '../consumo/visita-session';

import { API_URL } from '../../../lib/api-url';
import { mensajeError } from '../../../shared/errors';

interface ProductoApi {
  id: number;
  nombre: string;
  precio: number;
  disponible: boolean;
  categoria: string;
  imagen: string | null;
  detalle: string | null;
  estado: string;
}

interface ComboApi {
  id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  imagenUrl: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  unidadesDisponibles?: number | null;
  componentes: Array<{ idProducto: number; producto: string; cantidad: number; nota: string | null }>;
}

function CardQuantityControl({
  name,
  quantity,
  disabled,
  maxQuantity,
  onDecrease,
  onIncrease,
}: {
  name: string;
  quantity: number;
  disabled: boolean;
  maxQuantity?: number;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <div className="y-card-quantity" role="group" aria-label={`Cantidad de ${name}`}>
      <button type="button" aria-label={`Quitar uno de ${name}`} disabled={disabled} onClick={onDecrease}>
        <Minus size={16} aria-hidden="true" />
      </button>
      <span aria-live="polite">{quantity}</span>
      <button
        type="button"
        aria-label={`Agregar uno de ${name}`}
        disabled={disabled || (maxQuantity !== undefined && quantity >= maxQuantity)}
        onClick={onIncrease}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ClienteMenuPage() {
  const { add, addCombo, actualizarImagenCombo, items, comboItems, setQty, setComboQty, mesaId, reservaId, count } = useCart();
  const { cliente, token } = useClienteAuth();
  const modo = useModoCliente();
  const navigate = useNavigate();
  const requierePresencia = modo === 'local' && Boolean(mesaId) &&
    cliente?.id != null && Boolean(token);
  const clavePresenciaMesa = `${cliente?.id ?? ''}:${mesaId}`;
  const [productos, setProductos] = useState<ProductoApi[]>([]);
  const [combos, setCombos] = useState<ComboApi[]>([]);
  const [comboError, setComboError] = useState(false);
  const [cargandoCombos, setCargandoCombos] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cat, setCat] = useState<string>('');
  const [q, setQ] = useState('');
  const [seccionCarta, setSeccionCarta] = useState<'general' | 'combos'>('general');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [ultimoAgregado, setUltimoAgregado] = useState('');
  const [loginPromptVisible, setLoginPromptVisible] = useState(false);
  const [loginPromptKey, setLoginPromptKey] = useState(0);
  const [horaActual, setHoraActual] = useState(Date.now());
  const [mesaPresenciaConfirmada, setMesaPresenciaConfirmada] = useState<string | null>(null);
  const [errorPresencia, setErrorPresencia] = useState<string | null>(null);
  const [reintentarUbicacion, setReintentarUbicacion] = useState(0);
  const presenciaPreparada = !requierePresencia || mesaPresenciaConfirmada === clavePresenciaMesa;
  const loginPromptTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setHoraActual(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!requierePresencia || cliente?.id == null || !token) {
      setErrorPresencia(null);
      return;
    }

    const clienteId = cliente.id;
    const mesaActual = mesaId;
    const visitaExistente = leerVisitaSesion(clienteId);
    if (visitaExistente?.mesaId === mesaActual && visitaExistente.estado === 'PAGADA') {
      setErrorPresencia('Esta cuenta ya fue pagada. Escanea otra mesa para iniciar una nueva visita.');
      return;
    }

    const controller = new AbortController();
    setErrorPresencia(null);
    void (async () => {
      try {
        const ubicacion = await obtenerUbicacionPedidoQr();
        if (controller.signal.aborted) return;
        const response = await fetch(`${API_URL}/cliente/pedidos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            tipo: 1,
            mesa: Number(mesaActual),
            ...(reservaId == null ? {} : { reservaId }),
            comensales: 1,
            ubicacion,
          }),
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null) as { id?: number; error?: string } | null;
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setErrorPresencia('Inicia sesión nuevamente para registrar tu presencia en la mesa.');
          return;
        }
        if (
          !response.ok ||
          !body ||
          typeof body.id !== 'number' ||
          !Number.isSafeInteger(body.id) ||
          body.id <= 0
        ) {
          const mensaje = body?.error === 'PARTICIPANTE_RETIRADO'
            ? 'Tu sesión en esta mesa ya terminó. Escanea otra mesa para iniciar una nueva visita.'
            : body?.error === 'MESA_POR_COBRAR'
              ? 'Esta mesa está esperando el cobro. Escanea otra mesa disponible.'
              : body?.error
                ? mensajeError(body.error)
                : 'No se pudo registrar tu presencia en la mesa.';
          setErrorPresencia(mensaje);
          return;
        }

        const visitaActual = leerVisitaSesion(clienteId);
        const visitaDeEstaMesa = visitaActual?.mesaId === mesaActual ? visitaActual : null;
        guardarPedidoMesa(clienteId, mesaActual, body.id);
        guardarVisitaSesion({
          clienteId,
          mesaId: mesaActual,
          pedidoId: body.id,
          ventaId: null,
          montoPagado: 0,
          estado: 'ACTIVA',
          cuentaSolicitada: visitaDeEstaMesa?.cuentaSolicitada ?? false,
          pedidoFinalizado: visitaDeEstaMesa?.pedidoFinalizado ?? false,
          mesaQr: leerQrMesa(clienteId, mesaActual) ?? undefined,
        });
        setMesaPresenciaConfirmada(`${clienteId}:${mesaActual}`);
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        const codigo = error instanceof Error ? error.message : '';
        setErrorPresencia(
          codigo.startsWith('UBICACION_')
            ? mensajeError(codigo)
            : 'No se pudo confirmar tu presencia en la mesa. Revisa tu conexión e inténtalo nuevamente.',
        );
      }
    })();

    return () => controller.abort();
  }, [cliente?.id, mesaId, modo, reintentarUbicacion, requierePresencia, reservaId, token]);

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    setError(null);
    fetch(`${API_URL}/productos?limit=100&carta=S`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (res) => {
        if (!res.ok) throw new Error('NETWORK_ERROR');
        return res.json();
      })
      .then((body: { data?: ProductoApi[] } | ProductoApi[]) => {
        if (cancelado) return;
        const list = Array.isArray(body) ? body : (body.data ?? []);
        setProductos(list);
      })
      .catch(() => {
        if (!cancelado) setError('No se pudo cargar la carta.');
      })
      .finally(() => {
        if (!cancelado) setLoading(false);
      });
    return () => { cancelado = true; };
  }, []);

  useEffect(() => {
    let cancelado = false;
    let controlador: AbortController | null = null;
    const cargarCombos = () => {
      controlador?.abort();
      const actual = new AbortController();
      controlador = actual;
      fetch(`${API_URL}/combos/activos`, { signal: actual.signal })
        .then((res) => res.ok ? res.json() : Promise.reject(new Error('COMBOS_LIST_FAIL')))
        .then((data: ComboApi[]) => {
          if (cancelado) return;
          setCombos(data);
          setComboError(false);
          setCargandoCombos(false);
          data.forEach((combo) => actualizarImagenCombo(combo.id, combo.imagenUrl));
        })
        .catch(() => {
          if (!cancelado && !actual.signal.aborted) {
            setComboError(true);
            setCargandoCombos(false);
          }
        });
    };
    cargarCombos();
    const timer = window.setInterval(cargarCombos, 15_000);
    return () => {
      cancelado = true;
      window.clearInterval(timer);
      controlador?.abort();
    };
  }, [actualizarImagenCombo]);

  useEffect(() => () => {
    if (loginPromptTimer.current) clearTimeout(loginPromptTimer.current);
  }, []);

  const disponibles = productos.filter((p) => p.disponible !== false && p.estado === 'A');
  const combosVigentes = combos.filter((combo) =>
    (!combo.fechaInicio || new Date(combo.fechaInicio).getTime() <= horaActual) &&
    (!combo.fechaFin || new Date(combo.fechaFin).getTime() >= horaActual),
  );
  const combosFiltrados = combosVigentes.filter((combo) =>
    !q || `${combo.nombre} ${combo.descripcion ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );
  const cantidadesProducto = new Map(items.map(({ producto, cantidad }) => [producto.id_producto, cantidad]));
  const cantidadesCombo = new Map(comboItems.map(({ id, cantidad }) => [id, cantidad]));
  const localSinMesa = modo === 'local' && !mesaId;
  const verComandaAbajo = cliente != null && modo === 'local' && Boolean(mesaId);
  const revisarDeliveryAbajo = cliente != null && modo === 'casa' && count > 0;
  const mostrarAccesoAbajo = verComandaAbajo || revisarDeliveryAbajo;
  const categorias = Array.from(new Set(disponibles.map((p) => p.categoria).filter(Boolean))) as string[];
  const filtrados = disponibles.filter((p) => {
    if (cat && p.categoria !== cat) return false;
    if (q && !p.nombre.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });
  const platosPorCategoria = filtrados.reduce((grupos, plato) => {
    const categoria = plato.categoria?.trim() || 'Sin categoría';
    const platosCategoria = grupos.get(categoria) ?? [];
    platosCategoria.push(plato);
    grupos.set(categoria, platosCategoria);
    return grupos;
  }, new Map<string, ProductoApi[]>());

  function agregarProducto(p: ProductoApi) {
    add({ id_producto: p.id, n_producto: p.nombre, precio: p.precio, disponible: p.disponible ? 'S' : 'N', categoria: p.categoria, imagen: p.imagen, estado: p.estado } as any, 1);
    setUltimoAgregado(p.nombre);
  }

  function solicitarInicioSesion() {
    setLoginPromptKey((key) => key + 1);
    setLoginPromptVisible(true);
    window.dispatchEvent(new Event('cliente:login-required'));
    if (loginPromptTimer.current) clearTimeout(loginPromptTimer.current);
    loginPromptTimer.current = setTimeout(() => setLoginPromptVisible(false), 2800);
  }

  return (
    <div className="y-shell">
      <main className={`y-cliente-page${mostrarAccesoAbajo ? ' y-cliente-page--cart-cta' : ''}`}>
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="cliente-menu-title">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Carta</span>
            <h1 id="cliente-menu-title" className="y-flow-hero__title">Elige lo que te provoca.</h1>
            <p className="y-flow-hero__description">
              {localSinMesa
                ? 'Para pedir en el local, primero escanea el QR de una mesa.'
                : 'Consulta los productos y precios vigentes publicados en la carta.'}
            </p>
            {!loading && !error && (
              <div className="y-cliente-hero__details">
                <span className="y-cliente-hero__detail">
                  {disponibles.length} {disponibles.length === 1 ? 'producto disponible' : 'productos disponibles'}
                </span>
                {modo === 'local' && mesaId && <span className="y-cliente-hero__detail">Mesa {mesaId}</span>}
                {cliente && modo === 'casa' && count > 0 && (
                  <span className="y-cliente-hero__detail">
                    {count} {count === 1 ? 'plato en tu pedido' : 'platos en tu pedido'}
                  </span>
                )}
              </div>
            )}
            {cliente && localSinMesa && (
              <div className="y-flow-hero__actions y-client-actions">
                <button className="y-btn y-btn-hero y-client-action-primary" onClick={() => setScannerOpen(true)}>
                  <ScanLine size={17} aria-hidden="true" />
                  Escanear QR para pedir
                </button>
              </div>
            )}
          </div>
        </section>
      <div id="carta-productos" style={{ marginBottom: 16, scrollMarginTop: 96 }}>
        <div role="group" aria-label="Secciones de la carta" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={`y-btn ${seccionCarta === 'general' ? 'gold' : 'line'}`}
            aria-pressed={seccionCarta === 'general'}
            onClick={() => {
              setSeccionCarta('general');
              setQ('');
            }}
          >
            General
          </button>
          <button
            type="button"
            className={`y-btn ${seccionCarta === 'combos' ? 'primary' : 'line'}`}
            aria-pressed={seccionCarta === 'combos'}
            onClick={() => {
              setSeccionCarta('combos');
              setQ('');
            }}
          >
            Combos
          </button>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={seccionCarta === 'combos' ? 'Buscar combo…' : 'Buscar producto…'}
            aria-label={seccionCarta === 'combos' ? 'Buscar combo' : 'Buscar producto'}
            className="y-search"
            style={{ flex: 1, minWidth: 200 }}
          />
          {seccionCarta === 'general' && (
            <select
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              className="y-search"
              style={{ minWidth: 160 }}
              aria-label="Filtrar por categoría"
            >
              <option value="">Todas las categorías</option>
              {categorias.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <p className="y-menu-feedback" role="status" aria-live="polite">
        {ultimoAgregado ? `${ultimoAgregado} agregado a tu pedido.` : ''}
      </p>
      {comboError && (
        <p className="y-menu-feedback" role="alert">
          No se pudo actualizar la disponibilidad de los combos. No se pueden agregar temporalmente.
        </p>
      )}
      {requierePresencia && !presenciaPreparada && !errorPresencia && (
        <p className="y-menu-feedback" role="status" aria-live="polite">
          Permite el acceso a tu ubicación para confirmar que estás en el local y habilitar los pedidos por QR.
        </p>
      )}
      {errorPresencia && (
        <div className="y-banner" role="alert" style={{ marginBottom: 16 }}>
          <p style={{ margin: '0 0 8px' }}>{errorPresencia}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="y-btn line" onClick={() => setReintentarUbicacion((value) => value + 1)}>
              Reintentar ubicación
            </button>
            <button type="button" className="y-btn line" onClick={() => setScannerOpen(true)}>
              Escanear otra mesa
            </button>
          </div>
        </div>
      )}
      {loginPromptVisible && (
        <div key={loginPromptKey} className="y-login-toast" role="status" aria-live="polite">
          Inicia sesión para pedir tu plato
        </div>
      )}

      {seccionCarta === 'combos' && combosFiltrados.length > 0 && (
        <section className="mb-5" aria-label="Combos disponibles">
          <h2 className="mb-3 text-xl font-semibold text-[#7F1518]">Combos</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
            {combosFiltrados.map((combo) => {
              const cantidad = cantidadesCombo.get(combo.id) ?? 0;
              const unidadesDisponibles = combo.unidadesDisponibles;
              const sinStock = unidadesDisponibles === 0;
              return (
                <article key={combo.id} className="y-dish y-panel">
                  {combo.imagenUrl ? (
                    <img src={combo.imagenUrl} alt={combo.nombre} loading="lazy" decoding="async" />
                  ) : (
                    <div className="y-ph" role="img" aria-label={`Imagen no disponible para ${combo.nombre}`} />
                  )}
                  <div className="b">
                    <b style={{ fontSize: 14 }}>{combo.nombre}</b>
                    {combo.descripcion && <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0' }}>{combo.descripcion}</p>}
                    <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
                      {combo.componentes.map((item) => `${item.cantidad}× ${item.producto}`).join(' · ')}
                    </p>
                    {sinStock && (
                      <p role="status" style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0' }}>
                        No disponible: faltan insumos o una receta
                      </p>
                    )}
                    <div className="row">
                      <span className="y-price">S/ {Number(combo.precio).toFixed(2)}</span>
                      {cliente && cantidad > 0 ? (
                        <CardQuantityControl
                          name={combo.nombre}
                          quantity={cantidad}
                          disabled={localSinMesa || !presenciaPreparada}
                          maxQuantity={comboError ? cantidad : unidadesDisponibles ?? undefined}
                          onDecrease={() => setComboQty(combo.id, cantidad - 1)}
                          onIncrease={() => setComboQty(combo.id, cantidad + 1)}
                        />
                      ) : (
                        <button
                          className="y-plus"
                          type="button"
                          disabled={localSinMesa || !presenciaPreparada || sinStock || comboError}
                          aria-label={cliente
                            ? `Agregar ${combo.nombre} a tu pedido`
                            : `Inicia sesión para agregar ${combo.nombre}`}
                          title={cliente ? undefined : 'Inicia sesión para pedir'}
                          onClick={() => {
                            if (!cliente) {
                              solicitarInicioSesion();
                              return;
                            }
                            addCombo({
                              id: combo.id,
                              nombre: combo.nombre,
                              precio: Number(combo.precio),
                              imagenUrl: combo.imagenUrl,
                              descripcion: combo.descripcion,
                              componentes: combo.componentes,
                            });
                            setUltimoAgregado(`${combo.nombre} agregado`);
                          }}
                        >
                          +
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {seccionCarta === 'general' ? (loading ? (
        <Loading text="Cargando carta…" />
      ) : error ? (
        <div className="y-panel y-cliente-empty" role="alert">
          <b>No pudimos cargar la carta</b>
          <p>{error}</p>
        </div>
      ) : filtrados.length === 0 ? (
        <div className="y-panel y-cliente-empty" role="status">
          <b>{q || cat ? 'No encontramos coincidencias' : 'No hay productos disponibles'}</b>
          <p>
            {q || cat
              ? 'Prueba con otro término de búsqueda o selecciona otra categoría.'
              : 'La carta no tiene productos disponibles en este momento.'}
          </p>
        </div>
      ) : (
        <div>
          {Array.from(platosPorCategoria, ([categoria, platos]) => (
            <section key={categoria} className="mb-5" aria-label={`Categoría ${categoria}`}>
              <h2 className="mb-3 text-xl font-semibold text-[#7F1518]">{categoria}</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
                {platos.map((p) => {
                  const cantidad = cantidadesProducto.get(p.id) ?? 0;
                  return (
                    <div key={p.id} className="y-dish y-panel">
                      {p.imagen ? (
                        <img src={p.imagen} alt={p.nombre} loading="lazy" decoding="async" />
                      ) : (
                        <div className="y-ph" role="img" aria-label={`Imagen no disponible para ${p.nombre}`} />
                      )}
                      <div className="b">
                        <b style={{ fontSize: 14 }}>{p.nombre}</b>
                        <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.4 }}>{p.detalle}</p>
                        <div className="row">
                          <span className="y-price">S/ {Number(p.precio).toFixed(2)}</span>
                          {cliente && cantidad > 0 ? (
                            <CardQuantityControl
                              name={p.nombre}
                              quantity={cantidad}
                              disabled={localSinMesa || !presenciaPreparada}
                              onDecrease={() => setQty(p.id, cantidad - 1)}
                              onIncrease={() => agregarProducto(p)}
                            />
                          ) : (
                            <button
                              className="y-plus"
                              type="button"
                              disabled={localSinMesa || !presenciaPreparada}
                              onClick={() => {
                                if (!cliente) {
                                  solicitarInicioSesion();
                                  return;
                                }
                                agregarProducto(p);
                              }}
                              aria-label={
                                localSinMesa
                                  ? `Escanea el QR de una mesa para pedir ${p.nombre}`
                                  : cliente
                                    ? `Agregar ${p.nombre} a tu pedido`
                                    : `Inicia sesión para agregar ${p.nombre}`
                              }
                              title={
                                localSinMesa
                                  ? 'Escanea el QR de una mesa para pedir'
                                  : cliente
                                    ? `Agregar ${p.nombre}`
                                    : 'Inicia sesión para pedir'
                              }
                            >
                              +
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )) : cargandoCombos ? (
        <Loading text="Cargando combos…" />
      ) : !comboError && combosFiltrados.length === 0 ? (
        <div className="y-panel y-cliente-empty" role="status">
          <b>{q ? 'No encontramos combos' : 'No hay combos disponibles'}</b>
          <p>{q ? 'Prueba con otro nombre de combo.' : 'No hay combos vigentes en este momento.'}</p>
        </div>
      ) : null}

      {!cliente && (
        <section className="y-guest-content y-menu-guest-guide" aria-label="Cómo pedir desde la carta">
          <div className="y-guest-section-heading">
            <span className="y-cliente-kicker">Tu pedido, a tu ritmo</span>
            <h2>De la carta a tu mesa</h2>
            <p>Explora primero; cuando quieras pedir, estos son los pasos.</p>
          </div>
          <div className="y-guest-steps">
            <article className="y-panel y-guest-step">
              <span className="y-guest-step__icon"><BookOpen size={23} /></span>
              <span className="y-guest-step__number">01</span>
              <h2>Explora la carta</h2>
              <p>Busca platos, revisa sus descripciones y consulta los precios publicados.</p>
            </article>
            <article className="y-panel y-guest-step">
              <span className="y-guest-step__icon"><ScanLine size={23} /></span>
              <span className="y-guest-step__number">02</span>
              <h2>Vincula tu mesa</h2>
              <p>Para pedir en el local, inicia sesión y escanea el QR de tu mesa.</p>
            </article>
            <article className="y-panel y-guest-step">
              <span className="y-guest-step__icon"><ClipboardCheck size={23} /></span>
              <span className="y-guest-step__number">03</span>
              <h2>Confirma tu selección</h2>
              <p>Revisa tu carrito antes de enviar los platos a cocina.</p>
            </article>
          </div>
          <div className="y-guest-explore-links">
            <Link to="/cliente/reservas">¿Planeas visitarnos? Conoce las reservas <span aria-hidden="true">→</span></Link>
            <Link to="/cliente/delivery">¿Prefieres pedir a casa? Conoce el delivery <span aria-hidden="true">→</span></Link>
          </div>
        </section>
      )}

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        beforeOpen={() => prepararEscaneoPedidoQr(token)}
        onScan={(_mesaId, _ambiente, codigoQr) => {
          setScannerOpen(false);
          navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
        }}
      />
      {verComandaAbajo && presenciaPreparada ? (
        <Link className="y-cliente-cart-next" to="/cliente/comanda">
          <ShoppingCart size={19} aria-hidden="true" />
          <span>Ver mi comanda</span>
          <ArrowRight size={20} aria-hidden="true" />
        </Link>
      ) : revisarDeliveryAbajo ? (
        <Link className="y-cliente-cart-next" to="/cliente/comanda">
          <span>Revisar pedido</span>
          <ArrowRight size={20} aria-hidden="true" />
        </Link>
      ) : null}
      </main>
    </div>
  );
}