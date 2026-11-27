import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { JwtPayload } from '../models/auth.js';
import { leerEstadoSesion } from '../repositories/auth-repository.js';
import { logger } from '../loggers/index.js';

export interface AuthenticatedRequest extends Request {
  user: JwtPayload & { empleadoId?: number };
}

/** AuthGuard: exige JWT válido en Authorization: Bearer. */
export async function authGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  const esCambioClave = req.method === 'PATCH'
    && req.baseUrl.endsWith('/auth')
    && req.path === '/clave';
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    if (esCambioClave) logger.warn({ reqId: req.id, stage: 'auth_guard', outcome: 'missing_token' }, 'Password change request rejected');
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  let decoded: unknown;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET);
  } catch {
    if (esCambioClave) logger.warn({ reqId: req.id, stage: 'auth_guard', outcome: 'invalid_token' }, 'Password change request rejected');
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  if (!isJwtPayload(decoded)) {
    if (esCambioClave) logger.warn({ reqId: req.id, stage: 'auth_guard', outcome: 'invalid_payload' }, 'Password change request rejected');
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }

  const stateCheckStartedAt = Date.now();
  if (esCambioClave) {
    logger.info({ reqId: req.id, userId: decoded.sub, stage: 'session_state', outcome: 'started' }, 'Password change stage');
  }
  try {
    const state = await leerEstadoSesion(decoded.sub);
    if (esCambioClave) {
      logger.info({
        reqId: req.id,
        userId: decoded.sub,
        stage: 'session_state',
        outcome: state ? 'completed' : 'missing',
        durationMs: Date.now() - stateCheckStartedAt,
      }, 'Password change stage');
    }
    const fechaActual = new Date().toISOString().slice(0, 10);
    if (
      !state ||
      state.estado !== 'A' ||
      state.bloqueado !== 'N' ||
      state.authVersion !== decoded.authVersion ||
      state.empleado?.estado !== 'A' ||
      (state.empleado.f_cese !== null && state.empleado.f_cese <= fechaActual)
    ) {
      res.status(401).json({ error: 'SESION_REVOCADA' });
      return;
    }
    if (state.debeCambiarClave && !esCambioClave) {
      res.status(403).json({ error: 'PASSWORD_CHANGE_REQUIRED' });
      return;
    }
    (req as AuthenticatedRequest).user = {
      ...decoded,
      tipo: normalizarTipo(decoded.tipo),
      roles: [...new Set(decoded.roles.map(normalizarTipo))],
      debeCambiarClave: state.debeCambiarClave,
      ...(state.empleado ? { empleadoId: state.empleado.id } : {}),
    };
    next();
  } catch (error) {
    if (esCambioClave) {
      logger.error({
        reqId: req.id,
        userId: decoded.sub,
        stage: 'session_state',
        durationMs: Date.now() - stateCheckStartedAt,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }, 'Password change stage failed');
    }
    res.status(503).json({ error: 'AUTHORIZATION_STATE_UNAVAILABLE' });
  }
}

function normalizarTipo(tipo: string): string {
  return tipo.trim().toUpperCase() === 'REPARTIDOR' ? 'DELIVERY' : tipo;
}

function isJwtPayload(value: unknown): value is JwtPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v['sub'] === 'number' &&
    typeof v['logeo'] === 'string' &&
    typeof v['tipo'] === 'string' &&
    Array.isArray(v['roles']) &&
    Array.isArray(v['permisos']) &&
    typeof v['authVersion'] === 'number' &&
    Number.isInteger(v['authVersion']) &&
    v['authVersion'] >= 0 &&
    (v['debeCambiarClave'] === undefined || typeof v['debeCambiarClave'] === 'boolean')
  );
}
