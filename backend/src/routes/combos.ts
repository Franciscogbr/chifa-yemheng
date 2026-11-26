import { Router } from 'express';
import { authGuard } from '../middlewares/auth-guard.js';
import { requirePermisosORoles } from '../middlewares/permission-guard.js';
import { getCombosActivos, getCombos, postCombo, putCombo, cambiarEstadoCombo } from '../controllers/combos-controller.js';
import { asyncHandler } from '../utils/async-handler.js';

export const combosPublicRouter = Router();
combosPublicRouter.get('/activos', asyncHandler(getCombosActivos));

export const combosAdminRouter = Router();
combosAdminRouter.use(authGuard);
combosAdminRouter.use(requirePermisosORoles([], ['ADMINISTRADOR', 'SUPERVISOR']));
combosAdminRouter.get('/', asyncHandler(getCombos));
combosAdminRouter.post('/', asyncHandler(postCombo));
combosAdminRouter.put('/:id', asyncHandler(putCombo));
combosAdminRouter.patch('/:id/estado', asyncHandler(cambiarEstadoCombo));
