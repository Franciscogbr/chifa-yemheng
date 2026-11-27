import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { House, BookOpen, CalendarDays, User, ScanLine, LogOut, Ellipsis, Truck, ReceiptText, DoorOpen } from 'lucide-react';
import { useClienteAuth } from '../features/cliente/auth/cliente-auth-context';
import { limpiarModoCliente, limpiarQrValidado, useModoCliente } from '../features/cliente/auth/cliente-mode';
import { useCart } from '../contexts/CartContext';
import { QrScannerModal } from '../components/QrScannerModal';
import Logo from '../components/Logo';
import {
  limpiarVisitaSesion,
  leerVisitaSesion,
  VISITA_PAGADA_EVENT,
  type VisitaSesion,
} from '../features/cliente/consumo/visita-session';

const cls = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : '');

export default function ClientLayout() {
  const { cliente, logoutCliente } = useClienteAuth();
  const { mesaId, setMesaId, clear } = useCart();
  const modo = useModoCliente();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [visita, setVisita] = useState<VisitaSesion | null>(
    () => cliente?.id == null ? null : leerVisitaSesion(cliente.id),
  );
  const isLoginPage = pathname === '/cliente/login';
  const out = async () => {
    await logoutCliente();
    setMesaId('');
    limpiarModoCliente();
    nav('/');
  };
  const cambiarModoCliente = () => {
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
    visita.estado === 'ACTIVA',
  );
  const rutaBoleta = boletaActiva && visita?.ventaId != null
    ? `/cliente/comprobante/${visita.ventaId}`
    : '/cliente/mi-consumo';
  const rutaPermitidaDuranteVisita = pathname === '/cliente/mi-consumo' ||
    pathname === '/cliente/perfil' ||
    pathname === '/cliente/compras' ||
    pathname.startsWith('/cliente/comprobante/') ||
    pathname.startsWith('/cliente/mesa/');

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

  return (
    <div className="y-shell y-client-shell">
      {!isLoginPage && (
        <>
          <a href="#contenido" className="skip">Saltar al contenido</a>
          <header className="y-header">
            <div className="in">
              <Link to={visitaEnCurso ? '/cliente/mi-consumo' : irAlInicio}><Logo /></Link>
              {!visitaEnCurso && !selectorInicial && (
                <nav className="y-nav y-nav--client" aria-label="Navegación principal">
                  <NavLink to={irAlInicio} end className={cls}>Inicio</NavLink>
                  {(!cliente || modo === 'local') && <NavLink to="/cliente/menu" className={cls}>Carta</NavLink>}
                  {cliente && modo === 'local' && mesaId && (
                    <NavLink
                      to="/cliente/mi-mesa"
                      className={({ isActive }) => isActive || seguimientoMesaActivo ? 'active' : ''}
                    >
                      Mi mesa
                    </NavLink>
                  )}
                  {(!cliente || modo === 'casa') && <NavLink to="/cliente/reservas" className={cls}>Reservas</NavLink>}
                  {(!cliente || modo === 'casa') && <NavLink to="/cliente/delivery" className={cls}>Delivery</NavLink>}
                </nav>
              )}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {modo && (
                  <button
                    type="button"
                    className="y-client-mode-switch"
                    onClick={cambiarModoCliente}
                  >
                    <DoorOpen size={19} aria-hidden="true" />
                    <span>Cambiar de modo</span>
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
        {visitaEnCurso && !rutaPermitidaDuranteVisita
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
      {!isLoginPage && !visitaEnCurso && !selectorInicial && (
        <nav className="y-bnav">
        <NavLink to={irAlInicio} end className={cls}><House size={20} /><span>Inicio</span></NavLink>
        {(!cliente || modo === 'local') && <NavLink to="/cliente/menu" className={cls}><BookOpen size={20} /><span>Carta</span></NavLink>}
        {cliente && modo === 'local' && mesaId && (
          <NavLink
            to="/cliente/mi-mesa"
            className={({ isActive }) => isActive || seguimientoMesaActivo ? 'active' : ''}
          >
            <ReceiptText size={20} /><span>Mi mesa</span>
          </NavLink>
        )}
        {(!cliente || modo === 'local') && <button
          type="button"
          className="qr"
          aria-label={cliente ? 'Escanear QR de mesa' : 'Iniciar sesión para escanear mesa'}
          onClick={() => cliente ? setScannerOpen(true) : nav('/cliente/login')}
        >
          <ScanLine size={28} />
        </button>}
        {(!cliente || modo === 'casa') && <NavLink to="/cliente/reservas" className={cls}><CalendarDays size={20} /><span>Reservas</span></NavLink>}
        {cliente && modo === 'casa' && <NavLink to="/cliente/delivery" className={cls}><Truck size={20} /><span>Delivery</span></NavLink>}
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
              {(!cliente || modo === 'casa') && <NavLink to="/cliente/delivery" className={cls} onClick={() => setMoreOpen(false)}><Truck size={18} /><span>Delivery</span></NavLink>}
              {cliente && modo && <NavLink to="/cliente/perfil" state={{ returnTo: pathname }} className={cls} onClick={() => setMoreOpen(false)}><User size={18} /><span>Perfil</span></NavLink>}
            </div>
          )}
        </div>
        </nav>
      )}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(_mesaId, _ambiente, codigoQr) => {
          setScannerOpen(false);
          nav(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
        }}
      />
    </div>
  );
}