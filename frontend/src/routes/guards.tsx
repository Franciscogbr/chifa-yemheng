import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../features/auth/login/auth-context';
import { leerPermisos } from '../features/auth/login/auth-service';
import { useClienteAuth } from '../features/cliente/auth/cliente-auth-context';
import { limpiarModoCliente, leerQrValidado, limpiarQrValidado, useModoCliente, type ClienteModo } from '../features/cliente/auth/cliente-mode';
import { useCart } from '../contexts/CartContext';

/** Valida JWT y retorna payload si válido, null si inválido/expirado. */
function validateToken(token: string | null): { exp?: number; tipo?: string; debeCambiarClave?: boolean } | null {
  if (!token) return null;
  try {
    const encodedPayload = token.split('.')[1];
    if (!encodedPayload) return null;

    const base64 = encodedPayload.replace(/-/g, '+').replace(/_/g, '/');
    const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binaryPayload = atob(paddedBase64);
    const payloadBytes = Uint8Array.from(binaryPayload, (character) => character.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      exp?: number;
      tipo?: string;
      debeCambiarClave?: boolean;
    };

    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) {
      return null; // expirado
    }
    return payload;
  } catch {
    return null; // token malformed
  }
}

function rutaInicialStaff(tipo: string | undefined): string {
  switch (tipo?.toUpperCase()) {
    case 'CAJERO':
      return '/admin/caja';
    case 'MOZO':
      return '/admin/mozo';
    case 'COCINA':
      return '/admin/cocina';
    case 'DELIVERY':
      return '/repartidor/mis-entregas';
    case 'ALMACENERO':
    case 'ALMACEN':
      return '/admin/inventario';
    default:
      return '/admin';
  }
}

/** PublicGuard: si ya hay sesión staff VÁLIDA, fuera del login (sincrónico). */
export function PublicGuard({ children }: { children: ReactNode }) {
  const { token, usuario } = useAuth();
  const payload = validateToken(token);
  if (payload && usuario) {
    return <Navigate to={payload.debeCambiarClave ? '/auth/cambiar-clave' : rutaInicialStaff(usuario.tipo)} replace />;
  }
  return <>{children}</>;
}

/** Esqueleto de carga mostrado mientras el guard valida la sesión. */
export function GuardSkeleton() {
  return (
    <div className="y-panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 400, gap: 16 }}>
      <div className="skel" style={{ width: 120, height: 120, borderRadius: '50%', margin: '0 auto' }} />
      <div className="skel" style={{ width: 200, height: 24 }} />
      <div className="skel" style={{ width: 280, height: 24 }} />
      <p style={{ color: 'var(--muted)', fontSize: 14 }}>Validando sesión...</p>
    </div>
  );
}

/** AuthGuard: exige JWT staff VÁLIDO. */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { token, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const payload = useMemo(() => validateToken(token), [token]);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (!payload) {
      setAuthorized(false);
      logout();
      navigate('/auth/login', { replace: true });
    } else if (payload.debeCambiarClave && location.pathname !== '/auth/cambiar-clave') {
      setAuthorized(false);
      navigate('/auth/cambiar-clave', { replace: true });
    } else if (!payload.debeCambiarClave && location.pathname === '/auth/cambiar-clave') {
      setAuthorized(false);
      navigate(rutaInicialStaff(payload.tipo), { replace: true });
    } else {
      setAuthorized(true);
    }
  }, [payload, logout, navigate, location.pathname]);

  if (!authorized) return <GuardSkeleton />;
  return <>{children}</>;
}

/** RoleGuard: exige tipo de usuario permitido con token VÁLIDO. */
export function RoleGuard({
  roles,
  permissions,
  children,
}: {
  roles: string[];
  permissions?: string[];
  children: ReactNode;
}) {
  const { token, usuario } = useAuth();
  const payload = validateToken(token);
  if (!payload) return <Navigate to="/auth/login" replace />;
  if (payload.debeCambiarClave) return <Navigate to="/auth/cambiar-clave" replace />;

  const tipo = normalizarTipoStaff(usuario?.tipo ?? payload.tipo);
  const allowed = roles.some((role) => normalizarTipoStaff(role) === tipo);
  if (!allowed) return <Navigate to="/403" replace />;
  if (permissions && !permissions.some((permission) => leerPermisos().includes(permission))) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}

function normalizarTipoStaff(tipo: string | undefined): string {
  const normalized = (tipo ?? '').trim().toUpperCase();
  if (normalized === 'ADMIN') return 'ADMINISTRADOR';
  if (normalized === 'ADMIN_SUPERVISOR') return 'SUPERVISOR';
  if (normalized === 'REPARTIDOR') return 'DELIVERY';
  return normalized;
}

/** RepartidorGuard: exige el rol DELIVERY con token VÁLIDO. */
export function RepartidorGuard({ children }: { children: ReactNode }) {
  const { token, usuario } = useAuth();
  const navigate = useNavigate();
  const payload = useMemo(() => validateToken(token), [token]);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (!payload) {
      navigate('/auth/login', { replace: true });
    } else {
      const esDelivery = (usuario?.tipo ?? payload.tipo ?? '').toUpperCase() === 'DELIVERY';
      if (!esDelivery) {
        navigate('/auth/login', { replace: true });
      } else {
        setAuthorized(true);
      }
    }
  }, [payload, usuario?.tipo, navigate]);

  if (!authorized) return <GuardSkeleton />;
  return <>{children}</>;
}

/** Matriz área → permisos (BR-ACC-036, spec permisos/areas). */
const AREA_PERMISOS: Record<string, string[]> = {
  MESAS: ['MESA_VER', 'MESA_CREAR', 'MESA_EDITAR', 'MESA_ELIMINAR', 'TMESA_VER', 'TMESA_CREAR', 'TMESA_EDITAR', 'TMESA_ELIMINAR'],
  MOZO: ['PED_VER', 'PED_REGISTRAR', 'PED_ANULAR', 'PED_DESCUENTO', 'PED_ENTREGAR'],
  COCINA: ['PED_COCINA', 'PED_VER'],
  CAJA: ['CAJA_APERTURA', 'CAJA_CIERRE', 'CAJA_ARQUEO', 'CAJA_RENDICION', 'CAJ_APERTURAR', 'CAJ_CERRAR', 'CAJ_VALIDAR_CIERRE', 'CAJ_EGRESO', 'VEN_COBRAR', 'VEN_EMITIR', 'VEN_NOTACREDITO'],
  SEGURIDAD: ['EMP_VER', 'EMP_CREAR', 'EMP_EDITAR', 'EMP_ELIMINAR', 'PER_VER', 'PER_CREAR', 'PER_EDITAR', 'PER_ELIMINAR', 'AUD_VER'],
};

/** AreaGuard: si el usuario no tiene ninguno de los permisos del área, redirige. */
export function AreaGuard({ area, children }: { area: keyof typeof AREA_PERMISOS | string; children: ReactNode }) {
  const { token } = useAuth();
  const payload = validateToken(token);
  if (!payload) return <Navigate to="/auth/login" replace />;
  if (payload.debeCambiarClave) return <Navigate to="/auth/cambiar-clave" replace />;

  const tipo = normalizarTipoStaff(payload.tipo);
  const requeridos = AREA_PERMISOS[area] ?? [];
  const permisos = leerPermisos();
  const allowed = ['ADMINISTRADOR', 'SUPERVISOR'].includes(tipo)
    || (requeridos.length > 0 && requeridos.some((permiso) => permisos.includes(permiso)));
  if (!allowed) return <Navigate to="/403" replace />;

  return <>{children}</>;
}

/** ClientePublicGuard: si ya hay sesión cliente VÁLIDA, fuera del login (sincrónico). */
export function ClientePublicGuard({ children }: { children: ReactNode }) {
  const { token, cliente } = useClienteAuth();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const payload = validateToken(token);
  if (searchParams.get('email_confirmed') === '1') {
    return <>{children}</>;
  }
  if (payload && cliente) {
    if (searchParams.get('redirect') === 'comanda') {
      return <Navigate to="/cliente/comanda" replace />;
    }
    const mesa = searchParams.get('mesa')?.trim();
    return <Navigate to={mesa ? `/cliente/mesa/${encodeURIComponent(mesa)}` : '/cliente/inicio'} replace />;
  }
  return <>{children}</>;
}

/** ClienteAuthGuard: exige JWT cliente VÁLIDO. */
export function ClienteAuthGuard({ children }: { children: ReactNode }) {
  const { token, logoutCliente } = useClienteAuth();
  const navigate = useNavigate();
  const payload = useMemo(() => validateToken(token), [token]);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    if (!payload) {
      void logoutCliente();
      navigate('/cliente/login', { replace: true });
    } else {
      setAuthorized(true);
    }
  }, [payload, logoutCliente, navigate]);

  if (!authorized) return null;
  return <>{children}</>;
}

/** La guía pública de QR solo está disponible antes de iniciar sesión. */
export function ClienteGuestGuard({ children }: { children: ReactNode }) {
  const { cliente } = useClienteAuth();
  if (cliente) return <Navigate to="/cliente/inicio" replace />;
  return <>{children}</>;
}

/** Restringe las rutas del cliente a la experiencia elegida tras iniciar sesión. */
export function ClienteFlowGuard({
  modoPermitido,
  children,
}: {
  modoPermitido: ClienteModo | 'cualquiera';
  children: ReactNode;
}) {
  const { token } = useClienteAuth();
  const payload = useMemo(() => validateToken(token), [token]);
  const modo = useModoCliente();
  const { mesaId } = useCart();
  const qrValidado = leerQrValidado();
  const requiereMesa = modoPermitido === 'local';
  const modoValido = modoPermitido === 'cualquiera' || modo === modoPermitido;
  // Para modo local se exige mesaId Y que el QR haya sido validado en esta sesión.
  const accesoValido =
    !payload ||
    (modoValido && (!requiereMesa || (Boolean(mesaId) && qrValidado)));

  useEffect(() => {
    if (payload && requiereMesa && modo === 'local' && (!mesaId || !qrValidado)) {
      limpiarModoCliente();
      limpiarQrValidado();
    }
  }, [payload, requiereMesa, modo, mesaId, qrValidado]);

  if (!accesoValido) return <Navigate to="/cliente/inicio" replace />;
  return <>{children}</>;
}

/** La carta es pública para consulta; con sesión requiere mesa local validada o modo delivery. */
export function ClienteMenuGuard({ children }: { children: ReactNode }) {
  const { token } = useClienteAuth();
  const payload = useMemo(() => validateToken(token), [token]);
  const modo = useModoCliente();
  const { mesaId } = useCart();
  const puedeVerCarta = !payload ||
    modo === 'casa' ||
    (modo === 'local' && Boolean(mesaId) && leerQrValidado());

  if (!puedeVerCarta) return <Navigate to="/cliente/inicio" replace />;
  return <>{children}</>;
}

/** Permite la comanda en Delivery y conserva la validación de mesa/QR en modo local. */
export function ClienteComandaFlowGuard({ children }: { children: ReactNode }) {
  const modo = useModoCliente();

  if (modo === 'casa') {
    return <ClienteFlowGuard modoPermitido="casa">{children}</ClienteFlowGuard>;
  }
  if (modo === 'local') {
    return <ClienteFlowGuard modoPermitido="local">{children}</ClienteFlowGuard>;
  }
  return <Navigate to="/cliente/inicio" replace />;
}