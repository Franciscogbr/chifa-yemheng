import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Navigate, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { House, BookOpen, CalendarDays, User, LogOut, Truck, ReceiptText, DoorOpen, ScanLine, MapPin, LoaderCircle } from 'lucide-react';
import { useClienteAuth } from '../features/cliente/auth/cliente-auth-context';
import { leerQrValidado, limpiarModoCliente, limpiarQrValidado, useModoCliente } from '../features/cliente/auth/cliente-mode';
import { useCart } from '../contexts/CartContext';
import Logo from '../components/Logo';
import { ManualUsuarioHelp } from '../components/manual-usuario-help';
import { API_URL } from '../lib/api-url';
import {
  limpiarVisitaSesion,
  leerVisitaSesion,
  VISITA_PAGADA_EVENT,
  type VisitaSesion,
} from '../features/cliente/consumo/visita-session';
import {
  codigoErrorUbicacion,
  validarUbicacionPedidoQr,
  type QrOrderLocation,
} from '../features/cliente/mesa/qr-order-location';
import { mensajeError } from '../shared/errors';

const cls = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : '');

export default function ClientLayout() {
  const { cliente, token, logoutCliente } = useClienteAuth();
  const { mesaId, setMesaId, clear } = useCart();
  const modo = useModoCliente();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [saliendoDeMesa, setSaliendoDeMesa] = useState(false);
  const [ubicacionLocalVerificada, setUbicacionLocalVerificada] = useState('');
  const [errorUbicacionLocal, setErrorUbicacionLocal] = useState<string | null>(null);
  const [reintentoUbicacionLocal, setReintentoUbicacionLocal] = useState(0);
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
  const seguimientoMesaActivo = modo === 'local' && pathname.startsWith('/cliente/pedido/');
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
  const claveUbicacionLocal = `${cliente?.id ?? ''}:${mesaId}`;
  const requiereUbicacionLocal = Boolean(
    cliente?.id != null &&
    token &&
    modo === 'local' &&
    Number.isSafeInteger(Number(mesaId)) &&
    Number(mesaId) > 0,
  );
  const ubicacionLocalBloqueada = requiereUbicacionLocal &&
    ubicacionLocalVerificada !== claveUbicacionLocal;

  useEffect(() => {
    if (!requiereUbicacionLocal || !token) {
      setUbicacionLocalVerificada('');
      setErrorUbicacionLocal(null);
      return;
    }
    if (!navigator.geolocation) {
      setUbicacionLocalVerificada('');
      setErrorUbicacionLocal('UBICACION_NO_DISPONIBLE');
      return;
    }

    let cancelado = false;
    let enCurso = false;
    let ultimaValidacion = 0;
    const clienteToken = token;
    const validarCoordenadas = async (ubicacion: QrOrderLocation) => {
      if (cancelado || enCurso) return;
      enCurso = true;
      try {
        await validarUbicacionPedidoQr(clienteToken, ubicacion);
        if (cancelado) return;
        ultimaValidacion = Date.now();
        setUbicacionLocalVerificada(claveUbicacionLocal);
        setErrorUbicacionLocal(null);
      } catch (error) {
        if (cancelado) return;
        setUbicacionLocalVerificada('');
        setErrorUbicacionLocal(error instanceof Error ? error.message : 'UBICACION_VALIDACION_FALLIDA');
      } finally {
        enCurso = false;
      }
    };
    const reportarError = (error: GeolocationPositionError) => {
      if (cancelado) return;
      setUbicacionLocalVerificada('');
      setErrorUbicacionLocal(codigoErrorUbicacion(error));
    };
    const alRecibirUbicacion = (position: GeolocationPosition) => {
      const ahora = Date.now();
      if (ahora - ultimaValidacion < 30_000) return;
      ultimaValidacion = ahora;
      void validarCoordenadas({
        latitud: position.coords.latitude,
        longitud: position.coords.longitude,
        precisionMetros: position.coords.accuracy,
      });
    };
    const watchId = navigator.geolocation.watchPosition(
      alRecibirUbicacion,
      reportarError,
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
    const revisarAlVolver = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.geolocation.getCurrentPosition(
        alRecibirUbicacion,
        reportarError,
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
      );
    };
    window.addEventListener('focus', revisarAlVolver);
    document.addEventListener('visibilitychange', revisarAlVolver);
    const verificadorId = window.setInterval(revisarAlVolver, 30_000);
    return () => {
      cancelado = true;
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(verificadorId);
      window.removeEventListener('focus', revisarAlVolver);
      document.removeEventListener('visibilitychange', revisarAlVolver);
    };
  }, [claveUbicacionLocal, reintentoUbicacionLocal, requiereUbicacionLocal, token]);

  function volverAlInicioPorUbicacion() {
    setMesaId('');
    clear();
    limpiarQrValidado();
    limpiarModoCliente();
    setUbicacionLocalVerificada('');
    setErrorUbicacionLocal(null);
    nav('/cliente/inicio', { replace: true });
  }
  const visitaRestringida = visitaEnCurso || visitaPagada;
  const rutaPermitidaDuranteVisita = pathname === '/cliente/mi-consumo' ||
    pathname === '/cliente/perfil' ||
    pathname === '/cliente/compras' ||
    pathname.startsWith('/cliente/comprobante/') ||
    (visitaPagada && pathname.startsWith('/cliente/mesa/'));

  useEffect(() => {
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Link to={visitaRestringida ? '/cliente/mi-consumo' : irAlInicio}><Logo /></Link>
                <ManualUsuarioHelp inline />
              </div>
              {!visitaRestringida && !selectorInicial && (
                <nav className="y-nav y-nav--client" aria-label="Navegación principal">
                  <NavLink to={irAlInicio} end className={cls}>Inicio</NavLink>
                  {!cliente && <NavLink to="/cliente/qr" className={cls}>QR</NavLink>}
                  {modo !== 'casa' && (!cliente || (modo === 'local' && Boolean(mesaId) && leerQrValidado())) && (
                    <NavLink to="/cliente/menu" className={cls}>Carta</NavLink>
                  )}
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
                        {modo && !visitaRestringida && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={saliendoDeMesa}
                            onClick={() => {
                              setAccountMenuOpen(false);
                              void cambiarModoCliente();
                            }}
                          >
                            <DoorOpen size={16} aria-hidden="true" />
                            {saliendoDeMesa ? 'Saliendo…' : 'Cambiar de modo'}
                          </button>
                        )}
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
      {ubicacionLocalBloqueada && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cliente-ubicacion-activa-title"
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-[#7F1518]">
              {errorUbicacionLocal ? <MapPin size={28} aria-hidden="true" /> : <LoaderCircle size={28} className="animate-spin" aria-hidden="true" />}
            </div>
            <h2 id="cliente-ubicacion-activa-title" className="text-2xl font-bold text-[#3d1715]">
              {errorUbicacionLocal ? 'Activa tu ubicación para continuar' : 'Verificando tu ubicación'}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">
              {errorUbicacionLocal
                ? errorUbicacionLocal === 'UBICACION_IMPRECISA'
                  ? 'No podemos confirmar que sigues dentro del radio del local. Activa la ubicación precisa y vuelve a intentarlo.'
                  : mensajeError(errorUbicacionLocal)
                : 'La actividad local permanecerá bloqueada hasta confirmar que la ubicación está activa y que sigues cerca del local.'}
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={volverAlInicioPorUbicacion}
                className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
              >
                Volver al inicio
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorUbicacionLocal(null);
                  setUbicacionLocalVerificada('');
                  setReintentoUbicacionLocal((value) => value + 1);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#7F1518] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#641013]"
              >
                <MapPin size={18} aria-hidden="true" />
                Reintentar ubicación
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}
      {!isLoginPage && !visitaRestringida && !selectorInicial && (
        <nav className="y-bnav">
        <NavLink to={irAlInicio} end className={cls}><House size={20} /><span>Inicio</span></NavLink>
        {(!cliente || (modo === 'local' && Boolean(mesaId) && leerQrValidado())) && (
          <NavLink to="/cliente/menu" className={cls}><BookOpen size={20} /><span>Carta</span></NavLink>
        )}
        {!cliente && <NavLink to="/cliente/qr" className={cls}><ScanLine size={20} /><span>QR</span></NavLink>}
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
        </nav>
      )}
      {isLoginPage && <ManualUsuarioHelp />}
    </div>
  );
}