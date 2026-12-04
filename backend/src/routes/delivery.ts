import { Router } from 'express';
import { getDelivery, getRepartidoresDisponibles, patchAsignar, patchDespachar, patchEntregar, patchSolicitud, postDelivery, getSugerirCosto, getParametros, putParametros, getTarifas, putTarifa } from '../controllers/delivery-controller.js';
import { authGuard } from '../middlewares/auth-guard.js';
import { requirePermisos, requirePermisosORoles } from '../middlewares/permission-guard.js';
import { asyncHandler } from '../utils/async-handler.js';

export const deliveryRouter = Router();

deliveryRouter.use(authGuard);
deliveryRouter.get('/', requirePermisos('DELIVERY_VER'), asyncHandler(getDelivery));
deliveryRouter.post('/', requirePermisos('PED_REGISTRAR', 'DELIVERY_ASIGNAR'), asyncHandler(postDelivery));
deliveryRouter.get('/repartidores-disponibles', requirePermisos('DELIVERY_ASIGNAR'), asyncHandler(getRepartidoresDisponibles));
deliveryRouter.patch('/:id/asignar', requirePermisos('DELIVERY_ASIGNAR'), asyncHandler(patchAsignar));
deliveryRouter.patch(
  '/:id/solicitud',
  requirePermisosORoles([], ['ADMIN', 'ADMINISTRADOR', 'GERENTE', 'SUPERVISOR', 'CAJERO', 'MOZO']),
  asyncHandler(patchSolicitud),
);
deliveryRouter.patch('/:id/despachar', requirePermisos('DELIVERY_DESPACHAR'), asyncHandler(patchDespachar));
deliveryRouter.patch('/:id/entregar', requirePermisos('DELIVERY_ENTREGAR'), asyncHandler(patchEntregar));
deliveryRouter.get('/sugerir-costo', requirePermisos('DELIVERY_VER'), asyncHandler(getSugerirCosto));
deliveryRouter.get('/parametros', requirePermisos('DELIVERY_PARAM_VER'), asyncHandler(getParametros));
deliveryRouter.put('/parametros', requirePermisos('DELIVERY_PARAM_EDIT'), asyncHandler(putParametros));
deliveryRouter.get('/parametros/tarifas', requirePermisos('DELIVERY_PARAM_VER'), asyncHandler(getTarifas));
deliveryRouter.put('/parametros/tarifas/:id', requirePermisos('DELIVERY_PARAM_EDIT'), asyncHandler(putTarifa));
