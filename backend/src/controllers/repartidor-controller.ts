import type { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middlewares/auth-guard.js';
import { z } from 'zod';
import { DeliveryError } from '../models/delivery.js';
import { listarMisEntregasService, getMiEntregaDetalleService, iniciarRutaRepartidorService, confirmarEntregaRepartidorService, actualizarUbicacionRepartidorService, getPorRendirService, registrarVentaRepartidorService, avisarEntregaEfectivoService } from '../services/repartidor-service.js';
import { repartidorEntregasQuerySchema } from '../schemas/repartidor.js';
import { registrarVentaDeliverySchema } from '../schemas/seguimiento.js';
import { getPc } from '../utils/auditoria.js';

const ubicacionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const positiveIdSchema = z.coerce.number().int().positive();

function parseDeliveryId(req: Request, res: Response): number | null {
  const parsed = positiveIdSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return null;
  }
  return parsed.data;
}

function sesion(req: Request): { usuarioId: number; empleadoId: number; logeo: string; pc: string } {
  const user = (req as AuthenticatedRequest).user;
  if (!user.empleadoId) throw new Error('REPARTIDOR_EMPLEADO_NOT_FOUND');
  return { usuarioId: user.sub, empleadoId: user.empleadoId, logeo: user.logeo, pc: getPc(req) };
}

export async function getMisEntregas(req: Request, res: Response): Promise<void> {
  const parsed = repartidorEntregasQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const s = sesion(req);
  const { estado, page, limit } = parsed.data;
  res.json(await listarMisEntregasService(s.empleadoId, estado, page, limit));
}

export async function getMiEntrega(req: Request, res: Response): Promise<void> {
  const id = parseDeliveryId(req, res);
  if (id === null) return;
  const s = sesion(req);
  try { res.json(await getMiEntregaDetalleService(id, s.empleadoId)); }
  catch (error) {
    if (error instanceof DeliveryError && error.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}

export async function postIniciarRuta(req: Request, res: Response): Promise<void> {
  const id = parseDeliveryId(req, res);
  if (id === null) return;
  const s = sesion(req);
  try { res.json(await iniciarRutaRepartidorService(id, s.empleadoId, s.logeo, s.pc)); }
  catch (error) {
    if (error instanceof DeliveryError && error.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}

export async function postConfirmarEntrega(req: Request, res: Response): Promise<void> {
  const id = parseDeliveryId(req, res);
  if (id === null) return;
  const s = sesion(req);
  try { res.json(await confirmarEntregaRepartidorService(id, s.empleadoId, s.logeo, s.pc)); }
  catch (error) {
    if (error instanceof DeliveryError && error.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    if (error instanceof DeliveryError && error.code === 'VENTA_NO_EXISTE') {
      res.status(409).json({ error: 'VENTA_NO_EXISTE' });
      return;
    }
    throw error;
  }
}

export async function postUbicacion(req: Request, res: Response): Promise<void> {
  const id = parseDeliveryId(req, res);
  if (id === null) return;
  const parsed = ubicacionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  const s = sesion(req);
  try {
    await actualizarUbicacionRepartidorService(
      id,
      s.empleadoId,
      parsed.data.lat,
      parsed.data.lng,
      s.logeo,
      s.pc,
    );
    res.json({ ok: true });
  }
  catch (error) {
    if (error instanceof DeliveryError && error.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}

export async function getPorRendir(req: Request, res: Response): Promise<void> {
  const s = sesion(req);
  res.json(await getPorRendirService(s.empleadoId));
}

export async function postAvisarEntregaEfectivo(req: Request, res: Response): Promise<void> {
  const parsed = positiveIdSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const s = sesion(req);
  try {
    await avisarEntregaEfectivoService(parsed.data, s.empleadoId, s.usuarioId, s.logeo, s.pc);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message.includes('PEDIDO_NO_VALIDO')) {
      res.status(409).json({ error: 'PEDIDO_NO_VALIDO' });
      return;
    }
    throw error;
  }
}

export async function postRegistrarVenta(req: Request, res: Response): Promise<void> {
  const id = parseDeliveryId(req, res);
  if (id === null) return;
  const parsed = registrarVentaDeliverySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const s = sesion(req);
  try {
    const resultado = await registrarVentaRepartidorService(
      id,
      s.empleadoId,
      parsed.data.monto,
      parsed.data.metodoPago,
      parsed.data.referencia?.trim() ?? null,
      s.logeo,
      s.pc,
    );
    res.json(resultado);
  } catch (error) {
    const err = error as Error;
    console.error('[REGISTRAR_VENTA_FAIL]', { deliveryId: id, error: err.message });

    if (error instanceof DeliveryError) {
      if (error.code === 'NOT_FOUND') {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      if (error.code === 'INVALID_STATE') {
        res.status(409).json({ error: 'INVALID_STATE' });
        return;
      }
      if (error.code === 'MONTO_INVALIDO') {
        res.status(409).json({ error: 'MONTO_INVALIDO' });
        return;
      }
      if (error.code === 'VENTA_YA_EXISTE') {
        res.status(409).json({ error: 'VENTA_YA_EXISTE' });
        return;
      }
      if (error.code === 'CAJA_NO_ABIERTA') {
        res.status(409).json({ error: 'CAJA_NO_ABIERTA' });
        return;
      }
      if (error.code === 'VALIDATION_ERROR') {
        res.status(400).json({ error: 'VALIDATION_ERROR' });
        return;
      }
      if (error.code === 'PEDIDO_INVALIDO' || error.code === 'REPARTIDOR_NO_DISPONIBLE') {
        res.status(409).json({ error: error.code });
        return;
      }
      if (error.code === 'CLIENTE_NOT_FOUND') {
        res.status(409).json({ error: error.code });
        return;
      }
      if (error.code === 'VENTA_NO_EXISTE') {
        res.status(409).json({ error: 'VENTA_NO_EXISTE' });
        return;
      }
    }

    // Mapear errores comunes de base de datos a 409 en lugar de 500
    const msg = err.message;
    if (msg.includes('DB_SERIE_FAIL') || msg.includes('fn_incrementar_correlativo_serie') || msg.includes('SERIE_NO_EXISTE')) {
      res.status(409).json({ error: 'SERIE_BOLETA_FAIL' });
      return;
    }
    if (msg.includes('DB_BOLETA_FAIL')) {
      res.status(409).json({ error: 'BOLETA_FAIL' });
      return;
    }
    if (msg.includes('DB_PAGO_FAIL')) {
      res.status(409).json({ error: 'PAGO_FAIL' });
      return;
    }
    if (msg.includes('DB_VENTA_FAIL')) {
      res.status(409).json({ error: 'VENTA_FAIL' });
      return;
    }
    if (msg.includes('DB_GET_FAIL')) {
      res.status(409).json({ error: 'DB_GET_FAIL' });
      return;
    }
    if (msg.includes('DB_CLIENTE_FAIL')) {
      res.status(409).json({ error: 'CLIENTE_FAIL' });
      return;
    }
    if (msg.includes('DB_METODO_PAGO_FAIL')) {
      res.status(409).json({ error: 'METODO_PAGO_FAIL' });
      return;
    }
    if (msg.includes('DB_ENTREGA_FAIL')) {
      res.status(409).json({ error: 'ENTREGA_FAIL' });
      return;
    }

    res.status(500).json({ error: 'INTERNAL_ERROR', detail: err.message });
  }
}
