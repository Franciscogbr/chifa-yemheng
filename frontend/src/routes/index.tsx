import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AuthGuard, PublicGuard, RoleGuard, AreaGuard, ClienteAuthGuard, ClienteGuestGuard, ClientePublicGuard, ClienteFlowGuard, ClienteMenuGuard, ClienteComandaFlowGuard } from './guards';
import { ADMIN_ROLES } from './admin-access';
import { useAuth } from '../features/auth/login/auth-context';
import { RouteError } from '../shared/ui/route-error';
import { AdminShell } from '../layouts/admin-shell';
import ClientLayout from '../layouts/client-layout';
import { PublicShell } from '../layouts/public-shell';
import RepartidorLayout from '../layouts/repartidor-layout';

// Auth
import { UnifiedLoginPage } from '../features/auth/login/unified-login-page';
import { CambioClaveObligatorioPage } from '../features/auth/login/cambio-clave-obligatorio-page';

// Landing
import LandingPage from '../features/landing/landing-page';

// Admin Pages
import { DashboardPage } from '../features/admin/dashboard/dashboard-page';
import { CategoriasPage } from '../features/admin/categorias/categorias-page';
import { ProductosPage } from '../features/admin/productos/productos-page';
import { UnidadesPage } from '../features/admin/unidades/unidades-page';
import { ClientesPage } from '../features/admin/clientes/clientes-page';
import { PersonalPage } from '../features/admin/personal/personal-page';
import { MesasPage } from '../features/admin/mesas/mesas-page';
import { StaffSeguimientoPage } from '../features/staff/delivery/seguimiento-page';
import { AdminReportesPage } from '../features/admin/reportes/reportes-page';
import { AdminAuditoriaPage } from '../features/admin/auditoria/auditoria-page';
import { AdminUsuariosPage } from '../features/admin/usuarios/usuarios-page';
import { AdminInventarioPage } from '../features/admin/inventario/inventario-page';
import { KardexPage } from '../features/admin/inventario/kardex-page';
import { RecetasPage } from '../features/admin/recetas/recetas-page';
import { AdminReservasPage } from '../features/admin/reservas-admin/reservas-admin-page';
import { ParametrosDeliveryPage } from '../features/admin/parametros-delivery/parametros-delivery-page';
import { CombosPage } from '../features/admin/combos/combos-page';

// Staff Pages
import { StaffMozoPage } from '../features/staff/mozo/mozo-page';
import { StaffCajaPage } from '../features/staff/caja/caja-page';
import { StaffDeliveryPage } from '../features/staff/delivery/delivery-page';
import { StaffCocinaPage } from '../features/staff/cocina/cocina-page';

// Repartidor Pages
import { MisEntregasPage } from '../features/repartidor/mis-entregas/mis-entregas-page';
import { EntregaDetallePage } from '../features/repartidor/entrega-detalle/entrega-detalle-page';
import { PorRendirPage } from '../features/repartidor/por-rendir/por-rendir-page';

// Cliente Pages
import { ClienteHubPage } from '../features/cliente/inicio/cliente-hub-page';
import { ClienteMenuPage } from '../features/cliente/menu/menu-page';
import { ClienteComandaPage } from '../features/cliente/comanda/comanda-page';
import { ClientePerfilPage } from '../features/cliente/perfil/perfil-page';
import { HistorialComprasPage } from '../features/cliente/perfil/historial-compras-page';
import { ClienteReservasPage } from '../features/cliente/reservas/reservas-page';
import { ClienteDeliveryPage } from '../features/cliente/delivery/delivery-page';
import { ClientePedidoTrackingPage } from '../features/cliente/pedido/pedido-tracking-page';
import { ClienteMiMesaPage } from '../features/cliente/pedido/mi-mesa-page';
import { ClienteComprobantePage } from '../features/cliente/comprobante/cliente-comprobante-page';
import { ClienteMiConsumoPage } from '../features/cliente/consumo/mi-consumo-page';
import { ClienteResetClavePage } from '../features/cliente/reset/reset-clave-page';
import MesaQrPage from '../features/cliente/mesa/mesa-qr-page';
import { MesaQrGuide } from '../features/cliente/mesa/mesa-qr-page';
import { NotFoundPage } from '../shared/ui/NotFoundPage';
import { ForbiddenPage } from '../shared/ui/ForbiddenPage';

function AdminHomeRoute() {
  const { usuario } = useAuth();
  if (usuario?.tipo.toUpperCase() === 'CAJERO') {
    return <Navigate to="/admin/caja" replace />;
  }
  if (usuario?.tipo.toUpperCase() === 'ALMACENERO' || usuario?.tipo.toUpperCase() === 'ALMACEN') {
    return <Navigate to="/admin/inventario" replace />;
  }
  return <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['DASHBOARD_VER']}><DashboardPage /></RoleGuard>;
}


export const router = createBrowserRouter([
  // 1. AUTH PÚBLICO
  {
    path: '/auth',
    element: <PublicShell />,
    errorElement: <RouteError />,
    children: [
      {
        path: 'login',
        element: (
          <PublicGuard>
            <UnifiedLoginPage />
          </PublicGuard>
        ),
      },
      {
        path: 'repartidor-login',
        element: (
          <PublicGuard>
            <UnifiedLoginPage />
          </PublicGuard>
        ),
      },
      {
        path: 'cambiar-clave',
        element: <AuthGuard><CambioClaveObligatorioPage /></AuthGuard>,
      },
    ],
  },

  // 2. CLIENTE (ClientLayout + ClienteAuthGuard)
  {
    path: '/',
    element: <ClientLayout />,
    errorElement: <RouteError />,
    children: [
      {
        index: true,
        element: <LandingPage />,
      },
      {
        path: 'cliente/login',
        element: <ClientePublicGuard><UnifiedLoginPage /></ClientePublicGuard>,
      },
      {
        path: 'cliente/mesa/:id',
        element: <MesaQrPage />,
      },
      {
        path: 'cliente/qr',
        element: <ClienteGuestGuard><MesaQrGuide /></ClienteGuestGuard>,
      },
      {
        path: 'cliente/inicio',
        element: <ClienteAuthGuard><ClienteHubPage /></ClienteAuthGuard>,
      },
      {
        path: 'cliente/menu',
        element: <ClienteMenuGuard><ClienteMenuPage /></ClienteMenuGuard>,
      },
      {
        path: 'cliente/comanda',
        element: <ClienteAuthGuard><ClienteComandaFlowGuard><ClienteComandaPage /></ClienteComandaFlowGuard></ClienteAuthGuard>,
      },
      {
        path: 'cliente/mi-mesa',
        element: <ClienteAuthGuard><ClienteFlowGuard modoPermitido="local"><ClienteMiMesaPage /></ClienteFlowGuard></ClienteAuthGuard>,
      },
      {
        path: 'cliente/mi-consumo',
        element: <ClienteAuthGuard><ClienteMiConsumoPage /></ClienteAuthGuard>,
      },
      {
        path: 'cliente/perfil',
        element: <ClienteAuthGuard><ClienteFlowGuard modoPermitido="cualquiera"><ClientePerfilPage /></ClienteFlowGuard></ClienteAuthGuard>,
      },
      {
        path: 'cliente/compras',
        element: <ClienteAuthGuard><ClienteFlowGuard modoPermitido="cualquiera"><HistorialComprasPage /></ClienteFlowGuard></ClienteAuthGuard>,
      },
      {
        path: 'cliente/reservas',
        element: <ClienteReservasPage />,
      },
      {
        path: 'cliente/delivery',
        element: <ClienteFlowGuard modoPermitido="casa"><ClienteDeliveryPage /></ClienteFlowGuard>,
      },
      {
        path: 'cliente/pedido/:id',
        element: <ClienteAuthGuard><ClienteFlowGuard modoPermitido="cualquiera"><ClientePedidoTrackingPage /></ClienteFlowGuard></ClienteAuthGuard>,
      },
      {
        path: 'cliente/comprobante/:id',
        element: <ClienteAuthGuard><ClienteComprobantePage /></ClienteAuthGuard>,
      },
      {
        path: 'cliente/restablecer',
        element: <ClientePublicGuard><ClienteResetClavePage /></ClientePublicGuard>,
      },
    ],
  },

  // 3. ADMIN (AuthGuard en el padre; cada ruta hija valida su rol/área)
  {
    path: '/admin',
    element: <AuthGuard><AdminShell /></AuthGuard>,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <AdminHomeRoute /> },
      {
        path: 'categorias',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['CAT_VER']}><CategoriasPage /></RoleGuard>,
      },
      {
        path: 'productos',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['PROD_VER']}><ProductosPage /></RoleGuard>,
      },
      {
        path: 'combos',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor}><CombosPage /></RoleGuard>,
      },
      {
        path: 'unidades',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['UNI_VER', 'CAT_VER', 'PROD_VER']}><UnidadesPage /></RoleGuard>,
      },
      {
        path: 'clientes',
        element: <RoleGuard roles={ADMIN_ROLES.customers} permissions={['CLI_VER']}><ClientesPage /></RoleGuard>,
      },
      {
        path: 'personal',
        element: <RoleGuard roles={ADMIN_ROLES.admin} permissions={['EMP_VER']}><PersonalPage /></RoleGuard>,
      },
      {
        path: 'mesas',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['MESA_VER']}><MesasPage /></RoleGuard>,
      },
      {
        path: 'cocina',
        element: <RoleGuard roles={ADMIN_ROLES.kitchen} permissions={['PED_COCINA', 'PED_VER']}><AreaGuard area="COCINA"><StaffCocinaPage /></AreaGuard></RoleGuard>,
      },
      {
        path: 'mozo',
        element: <RoleGuard roles={ADMIN_ROLES.waiter} permissions={['PED_VER']}><AreaGuard area="MOZO"><StaffMozoPage /></AreaGuard></RoleGuard>,
      },
      {
        path: 'caja',
        element: <RoleGuard roles={ADMIN_ROLES.cashier} permissions={['CAJ_APERTURAR', 'CAJA_APERTURA', 'VEN_COBRAR', 'PED_VER', 'PED_REGISTRAR', 'CAJ_VALIDAR_CIERRE']}><AreaGuard area="CAJA"><StaffCajaPage /></AreaGuard></RoleGuard>,
      },
      {
        path: 'delivery',
        element: <RoleGuard roles={ADMIN_ROLES.delivery} permissions={['DELIVERY_VER']}><StaffDeliveryPage /></RoleGuard>,
      },
      {
        path: 'delivery/seguimiento',
        element: <RoleGuard roles={ADMIN_ROLES.delivery} permissions={['DELIVERY_VER']}><StaffSeguimientoPage /></RoleGuard>,
      },
      {
        path: 'reportes',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['REP_VER']}><AdminReportesPage /></RoleGuard>,
      },
      {
        path: 'auditoria',
        element: <RoleGuard roles={ADMIN_ROLES.admin} permissions={['AUD_VER']}><AdminAuditoriaPage /></RoleGuard>,
      },
      {
        path: 'usuarios',
        element: <RoleGuard roles={ADMIN_ROLES.adminSupervisor} permissions={['SEG_USUARIO', 'SEG_ROL']}><AdminUsuariosPage /></RoleGuard>,
      },
      {
        path: 'inventario',
        element: <RoleGuard roles={ADMIN_ROLES.inventory} permissions={['INV_VER']}><AdminInventarioPage /></RoleGuard>,
      },
      {
        path: 'recetas',
        element: <RoleGuard roles={ADMIN_ROLES.recipes} permissions={['REC_VER']}><RecetasPage /></RoleGuard>,
      },
      {
        path: 'kardex',
        element: <RoleGuard roles={ADMIN_ROLES.kardex} permissions={['INV_KARDEX']}><KardexPage /></RoleGuard>,
      },
      {
        path: 'reservas-admin',
        element: <RoleGuard roles={ADMIN_ROLES.reservations} permissions={['RES_VER']}><AdminReservasPage /></RoleGuard>,
      },
      {
        path: 'parametros-delivery',
        element: <RoleGuard roles={ADMIN_ROLES.admin} permissions={['DELIVERY_PARAM_VER']}><ParametrosDeliveryPage /></RoleGuard>,
      },
    ],
  },

  // 4. DELIVERY (RepartidorLayout + AuthGuard + RoleGuard DELIVERY)
  {
    path: '/repartidor/login',
    element: <PublicGuard><UnifiedLoginPage /></PublicGuard>,
    errorElement: <RouteError />,
  },
  {
    path: '/repartidor',
    element: <AuthGuard><RoleGuard roles={['DELIVERY']}><RepartidorLayout /></RoleGuard></AuthGuard>,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Navigate to="/repartidor/mis-entregas" replace /> },
      { path: 'mis-entregas', element: <RoleGuard roles={['DELIVERY']}><MisEntregasPage /></RoleGuard> },
      { path: 'entrega/:id', element: <RoleGuard roles={['DELIVERY']}><EntregaDetallePage /></RoleGuard> },
      { path: 'por-rendir', element: <RoleGuard roles={['DELIVERY']}><PorRendirPage /></RoleGuard> },
    ],
  },

  { path: '/403', element: <ForbiddenPage /> },
  { path: '*', element: <NotFoundPage /> },
])
