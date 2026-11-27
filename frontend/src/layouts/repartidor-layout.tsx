import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/login/auth-context';
import { useState } from 'react';
import { Bike, Bell, BellOff, LogOut, WalletCards } from 'lucide-react';
import { usePushToken } from '../shared/hooks/usePushToken';

type RepartidorNavLink = { to: string; label: string; icon: typeof Bike };

const NAV_LINKS: RepartidorNavLink[] = [
  { to: '/repartidor/mis-entregas', label: 'Mis entregas', icon: Bike },
  { to: '/repartidor/por-rendir', label: 'Por rendir', icon: WalletCards },
];

export default function RepartidorLayout() {
  const { logout, usuario } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const push = usePushToken();
  const nombreUsuario = usuario?.empleado || usuario?.logeo || 'Personal delivery';

  const handleLogout = () => {
    logout();
    navigate('/auth/login', { replace: true });
  };

  return (
    <div className="y-shell flex min-h-screen flex-col bg-[#F7F7F5]">
      <header className="sticky top-0 z-40 border-b border-[#5E1114] bg-[#7F1518] text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/repartidor/mis-entregas" className="flex min-w-0 items-center gap-3 text-white no-underline">
            <img
              src="/img/sello-yemheng.svg"
              alt=""
              className="h-11 w-11 shrink-0 rounded-full bg-white object-cover ring-2 ring-[#F2C94C]/70"
            />
            <span className="min-w-0">
              <span className="block truncate text-sm font-extrabold tracking-[0.12em] sm:text-base">CHIFA YEMHENG</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-white/75">
                <span className="h-1.5 w-1.5 rounded-full bg-[#70D6A3]" />
                Panel de delivery
              </span>
            </span>
          </Link>

          <nav className="order-3 flex w-full items-center gap-2 overflow-x-auto border-t border-white/15 pt-2 sm:order-none sm:w-auto sm:border-0 sm:pt-0" aria-label="Navegación de delivery">
            {NAV_LINKS.map((link) => {
              const Icon = link.icon;
              const active = location.pathname === link.to ||
                (link.to === '/repartidor/mis-entregas' && location.pathname.startsWith('/repartidor/entrega/'));
              return (
                <Link
                  key={link.to}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-white text-[#7F1518] shadow-sm'
                      : 'text-white/85 hover:bg-white/10 hover:text-white'
                  }`}
                  to={link.to}
                >
                  <Icon size={17} aria-hidden="true" />
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:ml-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-sm font-bold md:hidden" aria-label={nombreUsuario} title={nombreUsuario}>
              {nombreUsuario.slice(0, 1).toUpperCase()}
            </span>
            <div className="hidden min-w-0 text-right md:block">
              <p className="max-w-40 truncate text-sm font-semibold">{nombreUsuario}</p>
              <p className="text-[11px] text-white/70">{usuario?.cargo || 'DELIVERY'}</p>
            </div>
            <button
              type="button"
              onClick={() => void (push.registered ? push.unregisterToken() : push.registerToken())}
              disabled={push.loading}
              aria-label={push.registered ? 'Desactivar avisos de entrega' : 'Activar avisos de entrega'}
              title={push.registered ? 'Desactivar avisos' : 'Activar avisos'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/20 text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50"
            >
              {push.loading ? (
                <Bell size={18} className="animate-pulse" aria-hidden="true" />
              ) : push.registered ? (
                <BellOff size={18} aria-hidden="true" />
              ) : (
                <Bell size={18} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowLogoutModal(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#F2C94C] px-3 text-sm font-bold text-[#3D1710] transition-colors hover:bg-[#F8D96F]"
            >
              <LogOut size={17} aria-hidden="true" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
        {push.error && (
          <div className="border-t border-white/15 bg-[#5E1114] px-4 py-2 text-center text-xs text-white sm:text-sm" role="alert">
            {push.error === 'FIREBASE_WEB_CONFIG_MISSING' || push.error === 'FIREBASE_VAPID_KEY_MISSING'
              ? 'Faltan las variables públicas de Firebase Web/VAPID en el frontend.'
              : push.error === 'PUSH_PERMISSION_NOT_GRANTED'
                ? 'Permite las notificaciones en el navegador para activarlas.'
                : push.error === 'PUSH_NOT_SUPPORTED'
                  ? 'Este navegador no admite notificaciones push.'
                  : 'No se pudieron configurar las notificaciones. Revisa la conexión e inténtalo otra vez.'}
          </div>
        )}
      </header>

      <main className="w-full flex-1 px-4 py-6 sm:px-6 lg:py-8">
        <Outlet />
      </main>

      <footer className="border-t border-[#E5E5E5] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-gray-500 sm:px-6 sm:text-sm">
          <span>Chifa Yemheng · Operación de delivery</span>
          <span>Tu próxima entrega, bajo control.</span>
        </div>
      </footer>

      {showLogoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowLogoutModal(false);
        }}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" role="alertdialog" aria-modal="true" aria-labelledby="delivery-logout-title">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[#7F1518]">
              <LogOut size={22} aria-hidden="true" />
            </div>
            <h2 id="delivery-logout-title" className="mb-2 text-xl font-bold text-gray-900">¿Cerrar sesión?</h2>
            <p className="m-0 text-sm text-gray-600">Saldrás del panel de delivery en este dispositivo.</p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowLogoutModal(false)} className="rounded-xl bg-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-200">Cancelar</button>
              <button type="button" onClick={handleLogout} className="rounded-xl bg-[#A61E22] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]">Cerrar sesión</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}