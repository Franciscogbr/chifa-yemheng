import { Router } from 'express';
import {
  getCocina,
  getCuentasMesaMozo,
  getComprobanteCuentaMozo,
  getEntregasMozo,
  getPedidos,
  getReservasEsperandoMozo,
  patchCancelarAperturaMesaVacia,
  patchCerrarMesaCuentasPagadas,
  patchPedirCuenta,
  patchSolicitarCuentaParticipante,
  patchPreparacion,
  patchEntregarDetalle,
  postDetalle,
  postCombo,
  postPedido,
  postAbrirPedidoReservaMozo,
  postRecalcular,
} from '../controllers/pedidos-controller.js';
import { authGuard } from '../middlewares/auth-guard.js';
import { requirePermisos, requirePermisosORoles } from '../middlewares/permission-guard.js';
import { asyncHandler } from '../utils/async-handler.js';

export const pedidosRouter = Router();

pedidosRouter.use(authGuard);
pedidosRouter.get(
  '/',
  requirePermisosORoles(['PED_VER'], ['MOZO']),
  asyncHandler(getPedidos),
);
pedidosRouter.get(
  '/cocina',
  requirePermisos('PED_COCINA', 'PED_VER', 'PED_REGISTRAR'),
  asyncHandler(getCocina),
);
pedidosRouter.get(
  '/mozo/entregas',
  requirePermisosORoles(['PED_VER', 'PED_ENTREGAR', 'PED_REGISTRAR'], ['MOZO']),
  asyncHandler(getEntregasMozo),
);
pedidosRouter.get(
  '/mozo/reservas-pendientes',
  requirePermisosORoles(['PED_VER'], ['MOZO']),
  asyncHandler(getReservasEsperandoMozo),
);
pedidosRouter.post(
  '/mozo/reservas/:id/abrir',
  requirePermisosORoles(['PED_REGISTRAR'], ['MOZO']),
  asyncHandler(postAbrirPedidoReservaMozo),
);
pedidosRouter.get(
  '/:id/cuentas',
  requirePermisosORoles(['PED_VER'], ['MOZO']),
  asyncHandler(getCuentasMesaMozo),
);
pedidosRouter.get(
  '/mozo/:id/cuentas/:cuentaId/comprobante',
  requirePermisosORoles(['PED_VER'], ['MOZO']),
  asyncHandler(getComprobanteCuentaMozo),
);
pedidosRouter.post('/', requirePermisos('PED_REGISTRAR'), asyncHandler(postPedido));
pedidosRouter.post('/:id/detalles', requirePermisos('PED_REGISTRAR'), asyncHandler(postDetalle));
pedidosRouter.post('/:id/combos', requirePermisosORoles(['PED_REGISTRAR'], ['MOZO']), asyncHandler(postCombo));
pedidosRouter.patch(
  '/:id/detalles/:idDetalle/preparacion',
  requirePermisos('PED_COCINA'),
  asyncHandler(patchPreparacion),
);
pedidosRouter.patch(
  '/:id/detalles/:idDetalle/entrega',
  requirePermisosORoles(['PED_ENTREGAR', 'PED_REGISTRAR'], ['MOZO']),
  asyncHandler(patchEntregarDetalle),
);
pedidosRouter.patch(
  '/:id/pedir-cuenta',
  requirePermisos('PED_EDITAR', 'PED_REGISTRAR'),
  asyncHandler(patchPedirCuenta),
);
pedidosRouter.patch(
  '/:id/cancelar-apertura-mesa-vacia',
  requirePermisosORoles(['PED_ANULAR'], ['MOZO']),
  asyncHandler(patchCancelarAperturaMesaVacia),
);
pedidosRouter.patch(
  '/:id/cuentas/:cuentaId/solicitar',
  requirePermisosORoles(['PED_REGISTRAR', 'PED_EDITAR'], ['MOZO']),
  asyncHandler(patchSolicitarCuentaParticipante),
);
pedidosRouter.patch(
  '/:id/cerrar-mesa-cuentas-pagadas',
  requirePermisosORoles(['PED_ANULAR'], ['MOZO']),
  asyncHandler(patchCerrarMesaCuentasPagadas),
);
pedidosRouter.post('/:id/recalcular', requirePermisos('PED_REGISTRAR'), asyncHandler(postRecalcular));