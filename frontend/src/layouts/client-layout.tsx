import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { House, BookOpen, CalendarDays, User, LogOut, Ellipsis, Truck, ReceiptText, DoorOpen, ScanLine } from 'lucide-react';
import { useClienteAuth } from '../features/cliente/auth/cliente-auth-context';
import { limpiarModoCliente, limpiarQrValidado, useModoCliente } from '../features/cliente/auth/cliente-mode';
import { useCart } from '../contexts/CartContext';
import Logo from '../components/Logo';
import { API_URL } from '../lib/api-url';
import {
  limpiarVisitaSesion,
  leerVisitaSesion,
  VISITA_PAGADA_EVENT,
  type VisitaSesion,
} from '../features/cliente/consumo/visita-session';

const cls = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : '');

export default function ClientLayout() {
  const { cliente, token, logoutCliente } = useClienteAuth();
  const { mesaId, setMesaId, clear } = useCart();
  const modo = useModoCliente();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [saliendoDeMesa, setSaliendoDeMesa] = useState(false);
  const [visita, setVisita] = useState<VisitaSesion | null>(
    () => cliente?.id == null ? null : leerVisitaSesion(cliente.id),
  );
  const isLoginPage = pathname === '/cliente/login';
  const retirarVisitaSinConsumo = async (): Promise<boolean> => {
    if (modo !== 'local' || !mesaId || !token) return true;
    setSaliendoDeMesa(true);
    setPresenceError(null);
    try {
      const response = await fetch(`${API_URL}/cliente/pedidos/retirarse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mesaId: Number(mesaId) }),
      });
      if (response.ok) return true;
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (body.error === 'TIENE_CONSUMO') {
        setPresenceError('Tu cuenta tiene consumo y debe permanecer activa hasta que pagues en caja.');
        return false;
      }
      if (
        body.error === 'NO_COMANDA_ACTIVA' ||
        body.error === 'NO_PARTICIPANTE' ||
        body.error === 'PARTICIPANTE_RETIRADO'
      ) {
        return true;
      }
      setPresenceError(body.error ?? 'No se pudo registrar tu salida de la mesa. Inténtalo nuevamente.');
      return false;
    } catch (error) {
      setPresenceError(
        error instanceof Error
          ? error.message
          : 'No se pudo registrar tu salida de la mesa. Inténtalo nuevamente.',
      );
      return false;
    } finally {
      setSaliendoDeMesa(false);
    }
  };
  const out = async () => {
    if (!(await retirarVisitaSinConsumo())) return;
    await logoutCliente();
    setMesaId('');
    limpiarModoCliente();
    nav('/');
  };
  const cambiarModoCliente = async () => {
    if (!(await retirarVisitaSinConsumo())) return;
    if (cliente?.id != null) limpiarVisitaSesion(cliente.id);
    setVisita(null);
    clear();
    setMesaId('');
    limpiarQrValidado();
    limpiarModoCliente();
    nav('/cliente/inicio', { replace: true });
  };
  const irAlInicio = cliente ? '/cliente/inicio' : '/';
  const selectorInicial = Boolean(cliente && pathname === '/cliente/inicio' && !modo);
  const moreActive = ['/cliente/delivery', '/cliente/perfil', '/cliente/compras'].includes(pathname);
  const seguimientoMesaActivo = modo === 'local' && pathname.startsWith('/cliente/pedido/');
  const boletaActiva = Boolean(
    cliente &&
    visita?.clienteId === cliente.id &&
    Number.isSafeInteger(visita.ventaId) &&
    Number(visita.ventaId) > 0,
  );
  const visitaEnCurso = Boolean(
    cliente &&
    visita?.clienteId === cliente.id &&
    visita.estado === 'ACTIVA' &&
    (visita.cuentaSolicitada || visita.pedidoFinalizado),
  );
  const visitaPagada = Boolean(
    cliente &&
    visita?.clienteId === cliente.id &&
    visita.estado === 'PAGADA',
  );
  const visitaRestringida = visitaEnCurso || visitaPagada;
  const rutaBoleta = boletaActiva && visita?.ventaId != null
    ? `/cliente/comprobante/${visita.ventaId}`
    : '/cliente/mi-consumo';
  const rutaPermitidaDuranteVisita = pathname === '/cliente/mi-consumo' ||
    pathname === '/cliente/perfil' ||
    pathname === '/cliente/compras' ||
    pathname.startsWith('/cliente/comprobante/') ||
    (visitaPagada && pathname.startsWith('/cliente/mesa/'));

  useEffect(() => {
    setMoreOpen(false);
    setAccountMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const actualizarVisita = () => {
      setVisita(cliente?.id == null ? null : leerVisitaSesion(cliente.id));
    };
    const alCambiarStorage = (event: StorageEvent) => {
      if (event.key?.startsWith('chifa.cliente.visita-pagada.')) actualizarVisita();
    };
    actualizarVisita();
    window.addEventListener(VISITA_PAGADA_EVENT, actualizarVisita);
    window.addEventListener('storage', alCambiarStorage);
    return () => {
      window.removeEventListener(VISITA_PAGADA_EVENT, actualizarVisita);
      window.removeEventListener('storage', alCambiarStorage);
    };
  }, [cliente?.id]);

  useEffect(() => {
    const mesaNumero = Number(mesaId);
    if (
      !cliente?.id ||
      !token ||
      modo !== 'local' ||
      !Number.isSafeInteger(mesaNumero) ||
      mesaNumero <= 0 ||
      visita?.estado === 'PAGADA'
    ) {
      setPresenceError(null);
      return;
    }

    const clienteId = cliente.id;
    let cancelado = false;
    let terminado = false;
    let enCurso = false;
    const finalizarEnMiConsumo = () => {
      if (terminado || cancelado) return;
      terminado = true;
      setPresenceError(null);
      nav('/cliente/mi-consumo', { replace: true });
    };

    const revisarPresencia = async () => {
      if (cancelado || terminado || enCurso) return;
      enCurso = true;
      try {
        const visitaGuardada = leerVisitaSesion(clienteId);
        const pedidoIdVisita = visitaGuardada?.mesaId === mesaId
          ? visitaGuardada.pedidoId
          : null;
        const pedidoIdQuery = pedidoIdVisita == null ? '' : `&pedidoId=${pedidoIdVisita}`;
        const response = await fetch(
          `${API_URL}/cliente/pedidos/comanda?mesaId=${mesaNumero}${pedidoIdQuery}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        let body = await response.json() as {
          error?: string;
          id?: number;
          participantes?: { clienteId: number; presente?: boolean }[];
        };
        let responseActual = response;
        if (response.ok && pedidoIdVisita != null && body.id == null) {
          responseActual = await fetch(
            `${API_URL}/cliente/pedidos/comanda?mesaId=${mesaNumero}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          body = await responseActual.json() as typeof body;
        }
        if (cancelado) return;
        if (responseActual.status === 401) {
          void logoutCliente();
          return;
        }
        if (!responseActual.ok) {
          if (body.error === 'PARTICIPANTE_RETIRADO') {
            finalizarEnMiConsumo();
            return;
          }
          throw new Error(body.error ?? 'No se pudo confirmar la presencia en la mesa.');
        }

        const yo = body.participantes?.find((participante) => participante.clienteId === clienteId);
        if (yo?.presente === false) {
          finalizarEnMiConsumo();
          return;
        }

        setPresenceError(null);
      } catch {
        if (!cancelado) {
          setPresenceError('No se pudo confirmar tu presencia en la mesa. Revisa tu conexión.');
        }
      } finally {
        enCurso = false;
      }
    };

    void revisarPresencia();
    const timer = window.setInterval(() => void revisarPresencia(), 30_000);
    const reportarSalidaDePagina = () => {
      void fetch(`${API_URL}/cliente/pedidos/retirarse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mesaId: mesaNumero }),
        keepalive: true,
      }).catch((error: unknown) => {
        console.error('No se pudo notificar la salida de la mesa.', error);
      });
    };
    window.addEventListener('pagehide', reportarSalidaDePagina);
    return () => {
      cancelado = true;
      window.clearInterval(timer);
      window.removeEventListener('pagehide', reportarSalidaDePagina);
    };
  }, [cliente?.id, logoutCliente, mesaId, modo, nav, token, visita?.estado]);

  return (
    <div className="y-shell y-client-shell">
      {!isLoginPage && (
        <>
          <a href="#contenido" className="skip">Saltar al contenido</a>
          <header className="y-header">
            <div className="in">
              <Link to={visitaRestringida ? '/cliente/mi-consumo' : irAlInicio}><Logo /></Link>
              {!visitaRestringida && !selectorInicial && (
                <nav className="y-nav y-nav--client" aria-label="Navegación principal">
                  <NavLink to={irAlInicio} end className={cls}>Inicio</NavLink>
                  {!cliente && <NavLink to="/cliente/qr" className={cls}>QR</NavLink>}
                  <NavLink to="/cliente/menu" className={cls}>Carta</NavLink>
                  {cliente && modo === 'local' && mesaId && (
                    <NavLink
                      to="/cliente/mi-mesa"
                      className={({ isActive }) => isActive || seguimientoMesaActivo ? 'active' : ''}
                    >
                      Mi mesa
                    </NavLink>
                  )}
                  <NavLink to="/cliente/reservas" className={cls}>Reservas</NavLink>
                  <NavLink to="/cliente/delivery" className={cls}>Delivery</NavLink>
                </nav>
              )}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {modo && !visitaRestringida && (
                  <button
                    type="button"
                    className="y-client-mode-switch"
                    onClick={() => void cambiarModoCliente()}
                    disabled={saliendoDeMesa}
                  >
                    <DoorOpen size={19} aria-hidden="true" />
                    <span>{saliendoDeMesa ? 'Saliendo…' : 'Cambiar de modo'}</span>
                  </button>
                )}
                {!cliente && (
                  <Link
                    className="y-btn gold sm"
                    to="/cliente/login"
                  >
                    Iniciar sesión
                  </Link>
                )}
                {cliente && (
                  <div className="y-client-account">
                    <button
                      type="button"
                      className="y-client-account__trigger"
                      aria-label="Opciones de cuenta"
                      aria-haspopup="menu"
                      aria-expanded={accountMenuOpen}
                      aria-controls="cliente-account-menu"
                      onClick={() => setAccountMenuOpen((open) => !open)}
                    >
                      <User size={20} aria-hidden="true" />
                    </button>
                    {accountMenuOpen && (
                      <div className="y-client-account__menu" id="cliente-account-menu" role="menu">
                        <NavLink
                          to="/cliente/perfil"
                          state={{ returnTo: pathname }}
                          role="menuitem"
                          onClick={() => setAccountMenuOpen(false)}
                        >
                          Perfil
                        </NavLink>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={saliendoDeMesa}
                          onClick={() => void out()}
                        >
                          <LogOut size={16} aria-hidden="true" />
                          Cerrar sesión
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>
        </>
      )}
      <motion.main
        id="contenido"
        tabIndex={-1}
        key={pathname}
        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
      >
        {presenceError && (
          <div className="y-banner" role="alert" style={{ margin: '12px 16px' }}>
            {presenceError}
          </div>
        )}
        {visitaRestringida && !rutaPermitidaDuranteVisita
          ? <Navigate to="/cliente/mi-consumo" replace />
          : <Outlet />}
      </motion.main>
      {!isLoginPage && boletaActiva && (
        <nav className="y-bnav" aria-label="Navegación de la boleta">
          <NavLink
            to={rutaBoleta}
            state={{ returnTo: '/cliente/mi-consumo' }}
            className={cls}
          >
            <ReceiptText size={20} />
            <span>Mi boleta</span>
          </NavLink>
        </nav>
      )}
      {!isLoginPage && !visitaRestringida && !selectorInicial && (
        <nav className="y-bnav">
        <NavLink to={irAlInicio} end className={cls}><House size={20} /><span>Inicio</span></NavLink>
        {!cliente && <NavLink to="/cliente/qr" className={cls}><ScanLine size={20} /><span>QR</span></NavLink>}
        <NavLink to="/cliente/menu" className={cls}><BookOpen size={20} /><span>Carta</span></NavLink>
        {cliente && modo === 'local' && mesaId && (
          <NavLink
            to="/cliente/mi-mesa"
            className={({ isActive }) => isActive || seguimientoMesaActivo ? 'active' : ''}
          >
            <ReceiptText size={20} /><span>Mi mesa</span>
          </NavLink>
        )}
        {(!cliente || modo === 'casa') && <NavLink to="/cliente/reservas" className={cls}><CalendarDays size={20} /><span>Reservas</span></NavLink>}
        {(!cliente || modo === 'casa') && <NavLink to="/cliente/delivery" className={cls}><Truck size={20} /><span>Delivery</span></NavLink>}
        {cliente && (
          <div className="y-bnav-more">
          <button
            type="button"
            className={`y-bnav-more-button${moreActive ? ' active' : ''}`}
            aria-label="Más opciones"
            aria-expanded={moreOpen}
            aria-controls="cliente-more-menu"
            onClick={() => setMoreOpen((open) => !open)}
          >
            <Ellipsis size={21} />
            <span>Más</span>
          </button>
          {moreOpen && (
            <div className="y-bnav-more-menu" id="cliente-more-menu" aria-label="Más secciones">
              {modo === 'casa' && <NavLink to="/cliente/delivery" className={cls} onClick={() => setMoreOpen(false)}><Truck size={18} /><span>Delivery</span></NavLink>}
              {modo && <NavLink to="/cliente/perfil" state={{ returnTo: pathname }} className={cls} onClick={() => setMoreOpen(false)}><User size={18} /><span>Perfil</span></NavLink>}
            </div>
          )}
          </div>
        )}
        </nav>
      )}
    </div>
  );
}