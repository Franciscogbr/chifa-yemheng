import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getMisPermisos,
  patchClave,
  postLogin,
  postPasswordChangeComplete,
  postPasswordChangeRequest,
  postRecoveryComplete,
  postRecoveryRequest,
} from '../controllers/auth-controller.js';
import { authGuard } from '../middlewares/auth-guard.js';

export const authRouter = Router();

const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Solo cuentan los intentos FALLIDOS: los logins correctos no consumen el cupo.
  // Importante en un chifa, donde todo el personal comparte la misma IP pública.
  skipSuccessfulRequests: true,
  message: { error: 'DEMASIADOS_INTENTOS' },
});

authRouter.post('/login', loginLimiter, postLogin);
authRouter.post('/password-recovery/request', recoveryLimiter, postRecoveryRequest);
authRouter.post('/password-recovery/complete', recoveryLimiter, postRecoveryComplete);
authRouter.post('/password-change/request', authGuard, recoveryLimiter, postPasswordChangeRequest);
authRouter.post('/password-change/complete', authGuard, recoveryLimiter, postPasswordChangeComplete);
authRouter.get('/permisos', authGuard, getMisPermisos);
authRouter.patch('/clave', authGuard, patchClave);
