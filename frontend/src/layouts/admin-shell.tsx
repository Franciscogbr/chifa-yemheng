import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  completarCambioClavePorCodigo,
  leerPermisos,
  leerUsuario,
  solicitarCambioClavePorCodigo,
} from '../features/auth/login/auth-service';
import { useAuth } from '../features/auth/login/auth-context';
import { useTheme } from '../theme/theme-context';
import { ADMIN_ROLES } from '../routes/admin-access';
import { ManualUsuarioHelp } from '../components/manual-usuario-help';
import { CajaNotificationsButton } from '../components/caja-notifications-button';

interface Modulo {
  to: string;
  icono: string;
  label: string;
  roles: string[];
  permisos?: string[];
}

interface Grupo {
  titulo: string;
  items: Modulo[];
}

const GRUPOS: Grupo[] = [
  { titulo: 'Principal', items: [{ to: '/admin', icono: 'dashboard', label: 'Dashboard', roles: ADMIN_ROLES.adminSupervisor, permisos: ['DASHBOARD_VER'] }] },
  {
    titulo: 'Gestión de carta',
    items: [
      { to: '/admin/productos', icono: 'restaurant_menu', label: 'Productos', roles: ADMIN_ROLES.adminSupervisor, permisos: ['PROD_VER'] },
      { to: '/admin/combos', icono: 'lunch_dining', label: 'Combos', roles: ADMIN_ROLES.adminSupervisor },
      { to: '/admin/categorias', icono: 'category', label: 'Categorías', roles: ADMIN_ROLES.adminSupervisor, permisos: ['CAT_VER'] },
      { to: '/admin/unidades', icono: 'straighten', label: 'Unidades', roles: ADMIN_ROLES.adminSupervisor, permisos: ['UNI_VER', 'CAT_VER', 'PROD_VER'] },
    ],
  },
  {
    titulo: 'Gestión de salón',
    items: [
      { to: '/admin/mesas', icono: 'table_restaurant', label: 'Mesas y Ambientes', roles: ADMIN_ROLES.adminSupervisor, permisos: ['MESA_VER'] },
      { to: '/admin/reservas-admin', icono: 'event_seat', label: 'Reservas', roles: ADMIN_ROLES.reservations, permisos: ['RES_VER'] },
    ],
  },
  {
    titulo: 'Gestión de personas',
    items: [
      { to: '/admin/personal', icono: 'badge', label: 'Personal', roles: ADMIN_ROLES.admin, permisos: ['EMP_VER'] },
      { to: '/admin/clientes', icono: 'groups', label: 'Clientes', roles: ADMIN_ROLES.customers, permisos: ['CLI_VER'] },
    ],
  },
  {
    titulo: 'Operaciones',
    items: [
      { to: '/admin/delivery', icono: 'delivery_dining', label: 'Pedidos Delivery', roles: ADMIN_ROLES.delivery, permisos: ['DELIVERY_VER'] },
      { to: '/admin/parametros-delivery', icono: 'tune', label: 'Parámetros', roles: ADMIN_ROLES.admin, permisos: ['DELIVERY_PARAM_VER'] },
      { to: '/admin/cocina', icono: 'kitchen', label: 'Cocina', roles: ADMIN_ROLES.kitchen, permisos: ['PED_COCINA', 'PED_VER'] },
      { to: '/admin/mozo', icono: 'room_service', label: 'Mozo', roles: ADMIN_ROLES.waiter, permisos: ['PED_VER'] },
      { to: '/admin/caja', icono: 'point_of_sale', label: 'Caja', roles: ADMIN_ROLES.cashier, permisos: ['CAJ_APERTURAR', 'CAJA_APERTURA', 'VEN_COBRAR', 'PED_VER', 'PED_REGISTRAR', 'CAJ_VALIDAR_CIERRE'] },
    ],
  },
  {
    titulo: 'Inventario y Compras',
    items: [
      { to: '/admin/inventario', icono: 'inventory_2', label: 'Inventario', roles: ADMIN_ROLES.inventory, permisos: ['INV_VER'] },
      { to: '/admin/recetas', icono: 'local_dining', label: 'Recetas', roles: ADMIN_ROLES.recipes, permisos: ['REC_VER'] },
      { to: '/admin/kardex', icono: 'receipt_long', label: 'Kardex', roles: ADMIN_ROLES.kardex, permisos: ['INV_KARDEX'] },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { to: '/admin/usuarios', icono: 'admin_panel_settings', label: 'Usuarios y Roles', roles: ADMIN_ROLES.adminSupervisor, permisos: ['SEG_USUARIO', 'SEG_ROL'] },
      { to: '/admin/auditoria', icono: 'security', label: 'Auditoría', roles: ADMIN_ROLES.admin, permisos: ['AUD_VER'] },
      { to: '/admin/reportes', icono: 'bar_chart', label: 'Reportes', roles: ADMIN_ROLES.adminSupervisor, permisos: ['REP_VER'] },
    ],
  },
];

/** Shell administrativo: sidebar por grupos + navbar + contenido. */
export function AdminShell() {
  const { usuario, logout } = useAuth();
  const { tema, cambiarTema } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const permisos = leerPermisos();
  const [busqueda, setBusqueda] = useState('');
  const [abiertos, setAbiertos] = useState<string[]>(GRUPOS.map((g) => g.titulo));
  const [menuUsuario, setMenuUsuario] = useState(false);
  const [verPerfil, setVerPerfil] = useState(false);
  const [verClave, setVerClave] = useState(false);
  const [verVista, setVerVista] = useState(false);
  const [movil, setMovil] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const salir = () => {
    logout();
    navigate('/auth/login', { replace: true });
  };

  useEffect(() => {
    setMenuUsuario(false);
    setMovil(false);
  }, [location.pathname]);

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuUsuario(false);
      }
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (verClave) {
          setVerClave(false);
          return;
        }
        setMenuUsuario(false);
        setVerPerfil(false);
        setVerVista(false);
      }
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [verClave]);

  const toggleGrupo = (titulo: string) => {
    setAbiertos((prev) => (prev.includes(titulo) ? prev.filter((t) => t !== titulo) : [...prev, titulo]));
  };

  const rol = (usuario?.tipo ?? '').toUpperCase();
  const puedeVerModulo = (modulo: Modulo) =>
    modulo.roles.includes(rol) &&
    (!modulo.permisos || modulo.permisos.some((permiso) => permisos.includes(permiso)));
  const q = busqueda.trim().toLowerCase();
  const gruposFiltrados = GRUPOS.map((g) => ({
    ...g,
    items: g.items.filter((m) => puedeVerModulo(m) && (!q || m.label.toLowerCase().includes(q))),
  })).filter((g) => g.items.length > 0);

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm transition-colors ${
      isActive
        ? 'border-l-4 border-[#F2C94C] bg-[#A61E22] font-semibold text-white'
        : 'text-white hover:bg-[#A61E22]'
    }`;

  const sidebar = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-16 items-center gap-2 border-b border-white/10 px-6">
          <img
            src="/img/sello-yemheng.svg"
            alt="Sello Chifa Yemheng"
            className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[#F2C94C]/60"
          />
          <div className="flex flex-col leading-tight">
            <span className="text-base font-bold tracking-wider text-white">CHIFA YEMHENG</span>
            <span className="text-[10px] text-white/60">Sistema de Gestión Comercial</span>
          </div>
        </div>
        <nav className="flex flex-col gap-3 overflow-y-auto px-3 py-4">
          {gruposFiltrados.map((g) => (
            <div key={g.titulo}>
              <button
                type="button"
                onClick={() => toggleGrupo(g.titulo)}
                className="flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-1.5 text-[11px] font-bold tracking-wider text-white/50 uppercase transition-colors hover:bg-white/5 hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2C94C]/50"
              >
                <span>{g.titulo}</span>
              </button>
              {abiertos.includes(g.titulo) && (
                <div className="flex flex-col gap-1">
                  {g.items.map((m) => (
                    <NavLink key={m.to} to={m.to} end={m.to === '/admin'} className={linkCls}>
                      <span className="material-symbols-outlined text-[#F2C94C]">{m.icono}</span>
                      <span>{m.label}</span>
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          ))}
          {gruposFiltrados.length === 0 && (
            <p className="px-4 py-2 text-sm text-white/50">Sin módulos para “{busqueda}”.</p>
          )}
        </nav>
      </div>
      <div className="p-4 text-[11px] text-white/40">Chifa Yemheng · Operación Central</div>
    </div>
  );

  return (
    <div className="staff min-h-screen bg-[#f5f5f5] font-[Plus_Jakarta_Sans] text-[#333333] dark:bg-[#1b1200] dark:text-[#f5f5f5]">
      <aside className="fixed top-0 left-0 z-50 hidden h-screen w-72 flex-col overflow-y-auto bg-[#7F1518] shadow-2xl lg:flex dark:bg-[#2a0d0e]">
        {sidebar}
      </aside>
      {movil && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMovil(false)} />
          <aside className="absolute top-0 left-0 h-full w-72 overflow-y-auto bg-[#7F1518] shadow-2xl">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-72">
        <header className="fixed top-0 right-0 left-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-[#D9D9D9] bg-white px-4 sm:px-6 lg:left-72 dark:border-white/10 dark:bg-[#241010]">
          <div className="flex flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setMovil(true)}
              aria-label="Abrir menú"
              className="rounded-lg p-2 hover:bg-[#F5F5F5] lg:hidden dark:hover:bg-white/10"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <span className="font-bold text-[#A61E22] lg:hidden dark:text-white">CHIFA YEMHENG</span>
            <div className="relative hidden max-w-xl flex-1 md:block">
              <span className="material-symbols-outlined absolute top-1/2 left-3 -translate-y-1/2 text-[18px] opacity-40">
                search
              </span>
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar productos, clientes, ventas… (filtra el menú)"
                className="w-full rounded-lg bg-[#F5F5F5] py-2 pr-4 pl-10 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22] dark:bg-white/10 dark:focus:bg-white/15"
              />
            </div>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            {usuario?.tipo.trim().toUpperCase() === 'CAJERO' && <CajaNotificationsButton />}
            <button
              type="button"
              title="Configuración de vista"
              onClick={() => setVerVista(true)}
              className="rounded-lg p-2 hover:bg-[#F5F5F5] dark:hover:bg-white/10"
            >
              <span className="material-symbols-outlined">settings</span>
            </button>
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuUsuario((v) => !v)}
                className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-[#F5F5F5] dark:hover:bg-white/10"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#A61E22]">
                  <span className="material-symbols-outlined text-[18px] text-white">person</span>
                </div>
                <div className="hidden flex-col text-left sm:flex">
                  <span className="text-sm leading-tight font-semibold">
                    {usuario?.empleado || usuario?.logeo}
                  </span>
                </div>
              </button>
              {menuUsuario && (
                <div className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-[#2a0d0e] dark:shadow-black/50">
                  <div className="border-b border-[#F5F5F5] px-4 py-3 dark:border-white/10">
                    <p className="truncate text-sm font-bold">{usuario?.empleado || usuario?.logeo}</p>
                    <p className="text-[11px] tracking-wider text-[#333333]/60 uppercase dark:text-white/60">
                      {usuario?.cargo || usuario?.tipo}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuUsuario(false);
                      setVerPerfil(true);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm hover:bg-[#F5F5F5] dark:hover:bg-white/10"
                  >
                    <span className="material-symbols-outlined text-[18px]">account_circle</span>
                    Ver perfil
                  </button>
                  <button
                    type="button"
                    onClick={salir}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-[#A61E22] hover:bg-[#A61E22]/10 dark:text-[#F2C94C]"
                  >
                    <span className="material-symbols-outlined text-[18px]">logout</span>
                    Cerrar sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <motion.main
          key={location.pathname}
          className="min-h-screen px-4 py-6 pt-24 sm:px-6"
          initial={reduceMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
        >
          <Outlet />
        </motion.main>
      </div>

      {verVista && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#2a0d0e]">
            <h2 className="text-lg font-bold">Configuración de vista</h2>
            <p className="mt-1 text-sm opacity-60">Tema de la interfaz (se guarda en este equipo).</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => cambiarTema('claro')}
                className={`flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                  tema === 'claro'
                    ? 'bg-[#A61E22] text-white'
                    : 'bg-[#F5F5F5] hover:bg-[#D9D9D9] dark:bg-white/10 dark:hover:bg-white/20'
                }`}
              >
                Claro
              </button>
              <button
                type="button"
                onClick={() => cambiarTema('oscuro')}
                className={`flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                  tema === 'oscuro'
                    ? 'bg-[#A61E22] text-white'
                    : 'bg-[#F5F5F5] hover:bg-[#D9D9D9] dark:bg-white/10 dark:hover:bg-white/20'
                }`}
              >
                Oscuro
              </button>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setVerVista(false)}
                className="cursor-pointer rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-[#D9D9D9] dark:bg-white/10 dark:hover:bg-white/20"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {verPerfil && (
        <PerfilModal onCerrar={() => setVerPerfil(false)} onClave={() => setVerClave(true)} />
      )}
      {verClave && <ClaveModal onCerrar={() => setVerClave(false)} />}
      <ManualUsuarioHelp />
    </div>
  );
}

function PerfilModal({ onCerrar, onClave }: { onCerrar: () => void; onClave: () => void }) {
  const usuario = leerUsuario();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#2a0d0e]">
        <div className="flex items-start justify-between">
          <h2 className="text-xl font-bold">Mi perfil</h2>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="cursor-pointer rounded-lg p-2 transition-colors hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 dark:hover:bg-white/10">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-[#F5F5F5] p-3 dark:bg-white/10">
            <dt className="text-[11px] font-bold tracking-wider uppercase opacity-60">Empleado</dt>
            <dd className="font-semibold">{usuario?.empleado || '—'}</dd>
          </div>
          <div className="rounded-xl bg-[#F5F5F5] p-3 dark:bg-white/10">
            <dt className="text-[11px] font-bold tracking-wider uppercase opacity-60">Usuario</dt>
            <dd className="font-semibold">{usuario?.logeo || '—'}</dd>
          </div>
          <div className="rounded-xl bg-[#F5F5F5] p-3 dark:bg-white/10">
            <dt className="text-[11px] font-bold tracking-wider uppercase opacity-60">Cargo</dt>
            <dd className="font-semibold">{usuario?.cargo || '—'}</dd>
          </div>
          <div className="rounded-xl bg-[#F5F5F5] p-3 dark:bg-white/10">
            <dt className="text-[11px] font-bold tracking-wider uppercase opacity-60">Rol</dt>
            <dd className="font-semibold">{usuario?.tipo || '—'}</dd>
          </div>
        </dl>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="cursor-pointer rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-[#D9D9D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 dark:bg-white/10 dark:hover:bg-white/20"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={onClave}
            className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#A61E22] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 active:scale-[0.99]"
          >
            <span className="material-symbols-outlined text-[18px]">key</span>
            Cambiar contraseña
          </button>
        </div>
      </div>
    </div>
  );
}

function ClaveModal({ onCerrar }: { onCerrar: () => void }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const usuario = leerUsuario();
  const [paso, setPaso] = useState<'confirmar' | 'codigo' | 'completado'>('confirmar');
  const [codigo, setCodigo] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetir, setRepetir] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const enviarCodigo = async () => {
    setError(null);
    if (!usuario?.logeo) { setError('No se pudo identificar la cuenta.'); return; }
    setGuardando(true);
    try {
      await solicitarCambioClavePorCodigo(usuario.logeo);
      setPaso('codigo');
    } catch (e) {
      setError((e as Error).message === 'EMAIL_RATE_LIMIT' ? 'Se solicitaron demasiados códigos. Inténtalo más tarde.' : 'No se pudo enviar el código al correo registrado.');
    } finally {
      setGuardando(false);
    }
  };

  const guardar = async () => {
    setError(null);
    if (!codigo.trim()) { setError('Ingresa el código recibido por correo.'); return; }
    if (nueva.length < 8) { setError('La nueva contraseña debe tener mínimo 8 caracteres.'); return; }
    if (nueva !== repetir) { setError('Repetir no coincide con la nueva.'); return; }
    setGuardando(true);
    try {
      await completarCambioClavePorCodigo(codigo.trim(), nueva);
      setPaso('completado');
      setCodigo('');
      setNueva('');
      setRepetir('');
    } catch (e) {
      const code = (e as Error).message;
      setError(code === 'INVALID_CODE' ? 'El código es incorrecto o venció.' : 'No se pudo cambiar. Solicita un nuevo código e inténtalo otra vez.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#2a0d0e]">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold">
              {paso === 'confirmar' ? 'Cambiar contraseña' : paso === 'codigo' ? 'Nueva contraseña' : 'Contraseña restablecida'}
            </h2>
            <p className="mt-1 text-sm opacity-60">
              {paso === 'confirmar'
                ? 'Te enviaremos un código al correo registrado en tu cuenta.'
                : paso === 'codigo'
                  ? 'Ingresa el código recibido y define tu nueva contraseña.'
                  : 'Tu contraseña se actualizó correctamente. Vuelve a iniciar sesión con la nueva contraseña.'}
            </p>
          </div>
          {paso !== 'completado' && (
            <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar" className="cursor-pointer rounded-lg p-2 transition-colors hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 dark:hover:bg-white/10">
              <span className="material-symbols-outlined">close</span>
            </button>
          )}
        </div>
        {error && (
          <div role="alert" className="mt-3 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 p-3 text-sm">
            {error}
          </div>
        )}
        {paso === 'confirmar' && (
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCerrar}
              disabled={guardando}
              className="cursor-pointer rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-[#D9D9D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 dark:bg-white/10 dark:hover:bg-white/20"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void enviarCodigo()}
              disabled={guardando}
              className="cursor-pointer rounded-xl bg-[#A61E22] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {guardando ? 'Enviando…' : 'Enviar código'}
            </button>
          </div>
        )}
        {paso === 'codigo' && (
          <>
            <div role="status" className="mt-3 rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/10 p-3 text-sm">
              Si el servicio aceptó el envío, recibirás un código en tu correo.
            </div>
            <div className="mt-3 flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Código recibido</span>
                <input type="text" inputMode="numeric" autoComplete="one-time-code" value={codigo} onChange={(e) => setCodigo(e.target.value)} className="rounded-lg bg-[#F5F5F5] px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22] dark:bg-white/10 dark:focus:bg-white/15" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Nueva (mín. 8)</span>
                <input type="password" autoComplete="new-password" minLength={8} maxLength={100} value={nueva} onChange={(e) => setNueva(e.target.value)} className="rounded-lg bg-[#F5F5F5] px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22] dark:bg-white/10 dark:focus:bg-white/15" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Repetir nueva</span>
                <input type="password" autoComplete="new-password" minLength={8} maxLength={100} value={repetir} onChange={(e) => setRepetir(e.target.value)} className="rounded-lg bg-[#F5F5F5] px-3 py-2.5 text-sm outline-none focus:bg-white focus:ring-1 focus:ring-[#A61E22] dark:bg-white/10 dark:focus:bg-white/15" />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={onCerrar} disabled={guardando} className="cursor-pointer rounded-xl bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-[#D9D9D9] dark:bg-white/10 dark:hover:bg-white/20">Cancelar</button>
              <button type="button" onClick={() => void guardar()} disabled={guardando} className="cursor-pointer rounded-xl bg-[#A61E22] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60">
                {guardando ? 'Guardando…' : 'Confirmar cambio'}
              </button>
            </div>
          </>
        )}
        {paso === 'completado' && (
          <div className="mt-4">
            <p role="status" className="rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/10 p-3 text-sm">
              Contraseña restablecida correctamente.
            </p>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/auth/login?clave_actualizada=1', { replace: true });
              }}
              className="mt-4 w-full cursor-pointer rounded-xl bg-[#A61E22] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518]"
            >
              Volver a iniciar sesión
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
