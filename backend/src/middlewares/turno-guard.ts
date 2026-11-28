import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from './auth-guard.js';
import { aperturaDeVenta, aperturaPerteneceAUsuario } from '../repositories/caja-repository.js';

const ROLES_GLOBALES = new Set(['ADMINISTRADOR', 'SUPERVISOR']);

function tieneAccesoGlobal(req: Request): boolean {
  const user = (req as AuthenticatedRequest).user;
  const tipo = String(user.tipo ?? '').trim().toUpperCase();
  if (ROLES_GLOBALES.has(tipo)) return true;
  return (user.roles ?? []).some((rol) => ROLES_GLOBALES.has(String(rol).trim().toUpperCase()));
}

type ResolverApertura = (req: Request) => Promise<number | null> | number | null;

/**
 * Guard de IDOR para turnos de caja: un CAJERO solo puede acceder a aperturas que
 * él mismo abrió. ADMINISTRADOR y SUPERVISOR conservan acceso global.
 */
export function requireTurnoPropio(resolverApertura: ResolverApertura) {
  return async function (req: Request, res: Response, next: NextFunction): Promise<void> {
    if (tieneAccesoGlobal(req)) {
      next();
      return;
    }
    const usuarioId = (req as AuthenticatedRequest).user.sub;
    try {
      const aperturaId = await resolverApertura(req);
      if (!aperturaId || !Number.isInteger(aperturaId) || aperturaId <= 0) {
        res.status(404).json({ error: 'TURNO_NO_ENCONTRADO' });
        return;
      }
      const propio = await aperturaPerteneceAUsuario(aperturaId, usuarioId);
      if (!propio) {
        res.status(403).json({ error: 'TURNO_NO_AUTORIZADO' });
        return;
      }
      next();
    } catch {
      res.status(503).json({ error: 'AUTHORIZATION_STATE_UNAVAILABLE' });
    }
  };
}

/** Resuelve la apertura desde `:aperturaId` o `:id` del path. */
export function aperturaDeParam(req: Request): number | null {
  const id = Number(req.params['aperturaId'] ?? req.params['id']);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Resuelve la apertura a partir de la venta (`:id` = id_venta). */
export async function aperturaDeVentaParam(req: Request): Promise<number | null> {
  const ventaId = Number(req.params['id']);
  if (!Number.isInteger(ventaId) || ventaId <= 0) return null;
  return aperturaDeVenta(ventaId);
}
