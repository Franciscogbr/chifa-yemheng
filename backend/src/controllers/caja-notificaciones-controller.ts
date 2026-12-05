import type { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middlewares/auth-guard.js';
import {
  listarNotificacionesPagoDigitalCajaService,
  marcarNotificacionPagoDigitalCajaLeidaService,
} from '../services/caja-notificaciones-service.js';

export async function getNotificacionesPagoDigitalCaja(
  req: Request,
  res: Response,
): Promise<void> {
  const usuarioId = (req as AuthenticatedRequest).user.sub;
  const notificaciones = await listarNotificacionesPagoDigitalCajaService(usuarioId);
  res.json(notificaciones);
}

export async function patchNotificacionPagoDigitalCajaLeida(
  req: Request,
  res: Response,
): Promise<void> {
  const notificacionId = Number(req.params.id);
  if (!Number.isSafeInteger(notificacionId) || notificacionId < 1) {
    res.status(400).json({ error: 'NOTIFICACION_INVALIDA' });
    return;
  }

  const usuarioId = (req as AuthenticatedRequest).user.sub;
  try {
    await marcarNotificacionPagoDigitalCajaLeidaService(notificacionId, usuarioId);
  } catch (error) {
    if (error instanceof Error && error.message === 'NOTIFICACION_NO_ENCONTRADA') {
      res.status(404).json({ error: error.message });
      return;
    }
    throw error;
  }

  res.status(204).end();
}
