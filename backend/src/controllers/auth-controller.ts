import type { NextFunction, Request, Response } from 'express';
import { ClaveError, LoginError } from '../models/auth.js';
import { claveSchema, loginSchema, recoveryCompleteSchema, recoveryRequestSchema } from '../schemas/auth.js';
import { cambiarClaveService, loginService, misPermisosService } from '../services/auth-service.js';
import {
  completarRecuperacionPersonal,
  PasswordRecoveryError,
  solicitarRecuperacionPersonal,
} from '../services/password-recovery-service.js';
import type { AuthenticatedRequest } from '../middlewares/auth-guard.js';
import { logger } from '../loggers/index.js';

export async function postRecoveryRequest(req: Request, res: Response): Promise<void> {
  const parsed = recoveryRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    await solicitarRecuperacionPersonal(parsed.data.logeo.trim());
    res.status(202).json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordRecoveryError) {
      const status =
        error.code === 'EMAIL_RATE_LIMIT' ? 429
          : error.code === 'INVALID_CODE' || error.code === 'WEAK_PASSWORD' ? 400
            : 409;
      res.status(status).json({ error: error.code });
      return;
    }
    throw error;
  }
}

export async function postRecoveryComplete(req: Request, res: Response): Promise<void> {
  const parsed = recoveryCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    await completarRecuperacionPersonal(
      parsed.data.logeo.trim(),
      parsed.data.token.trim(),
      parsed.data.nueva,
    );
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordRecoveryError) {
      const status =
        error.code === 'EMAIL_RATE_LIMIT' ? 429
          : error.code === 'INVALID_CODE' || error.code === 'WEAK_PASSWORD' ? 400
            : 409;
      res.status(status).json({ error: error.code });
      return;
    }
    throw error;
  }
}

export async function postPasswordChangeRequest(req: Request, res: Response): Promise<void> {
  const user = (req as AuthenticatedRequest).user;
  if (!user || req.body?.logeo !== user.logeo) {
    res.status(403).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  await postRecoveryRequest(req, res);
}

export async function postPasswordChangeComplete(req: Request, res: Response): Promise<void> {
  const user = (req as AuthenticatedRequest).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  const parsed = recoveryCompleteSchema.safeParse({ ...req.body, logeo: user.logeo });
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    await completarRecuperacionPersonal(
      user.logeo,
      parsed.data.token.trim(),
      parsed.data.nueva,
    );
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordRecoveryError) {
      const status =
        error.code === 'EMAIL_RATE_LIMIT' ? 429
          : error.code === 'INVALID_CODE' || error.code === 'WEAK_PASSWORD' ? 400
            : 409;
      res.status(status).json({ error: error.code });
      return;
    }
    throw error;
  }
}

export async function postLogin(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const result = await loginService(parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof LoginError) {
      res.status(401).json({ error: err.code });
      return;
    }
    throw err;
  }
}

export async function getMisPermisos(req: Request, res: Response): Promise<void> {
  const user = (req as AuthenticatedRequest).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  const permisos = await misPermisosService(user.sub);
  res.json({ permisos });
}

export async function patchClave(req: Request, res: Response, next: NextFunction): Promise<void> {
  const parsed = claveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as AuthenticatedRequest).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    logger.info({ reqId: req.id, userId: user.sub, stage: 'controller', outcome: 'started' }, 'Password change request');
    await cambiarClaveService(user.sub, parsed.data, user.logeo, user.debeCambiarClave === true, String(req.id));
    logger.info({ reqId: req.id, userId: user.sub, stage: 'controller', outcome: 'completed' }, 'Password change request');
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof ClaveError) {
      logger.warn({ reqId: req.id, userId: user.sub, code: err.code }, 'Password change rejected');
      const status = err.code === 'VALIDATION_ERROR' ? 400 : 401;
      res.status(status).json({ error: err.code });
      return;
    }
    next(err);
  }
}
