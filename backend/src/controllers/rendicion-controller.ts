import type { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middlewares/auth-guard.js';
import { z } from 'zod';
import {
  getRendicionPdfService,
  listarPendientesRendicionService,
  listarRepartidoresRendicionService,
  listarRendicionesService,
  marcarNoRendidoService,
  observarRendicionService,
  registrarRendicionService,
  validarRendicionService,
} from '../services/rendicion-service.js';
import { getPc } from '../utils/auditoria.js';

const rendicionRegistrarSchema = z.object({
  repartidorId: z.number().int().positive(),
  pedidoIds: z.array(z.number().int().positive()).min(1).max(100),
  montoEntregado: z.number().min(0),
  observaciones: z.string().max(500).optional(),
});

const rendicionObservarSchema = z.object({
  motivo: z.string().min(1).max(500),
});

const rendicionNoRendidoSchema = z.object({
  repartidorId: z.number().int().positive(),
  pedidoDeliveryIds: z.array(z.number().int().positive()).min(1).max(100),
  motivo: z.string().max(500).optional(),
});

const rendicionFiltrosSchema = z.object({
  repartidorId: z.coerce.number().int().positive().optional(),
  estado: z.enum(['R', 'O', 'V']).optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(50),
});

function sesion(req: Request): { id: number; logeo: string; pc: string } {
  const user = (req as AuthenticatedRequest).user;
  return { id: user.sub, logeo: user.logeo, pc: getPc(req) };
}

export async function getRepartidoresRendicion(_req: Request, res: Response): Promise<void> {
  res.json(await listarRepartidoresRendicionService());
}

export async function getRendiciones(req: Request, res: Response): Promise<void> {
  const parsed = rendicionFiltrosSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  if (parsed.data.desde && parsed.data.hasta && parsed.data.desde > parsed.data.hasta) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: 'desde no puede ser posterior a hasta' });
    return;
  }
  res.json(await listarRendicionesService(parsed.data));
}

export async function getPendientesRendicion(req: Request, res: Response): Promise<void> {
  const parsed = z.coerce.number().int().positive().safeParse(req.query.repartidorId);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: 'repartidorId requerido' });
    return;
  }
  res.json(await listarPendientesRendicionService(parsed.data));
}

export async function postRendicion(req: Request, res: Response): Promise<void> {
  const parsed = rendicionRegistrarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  const s = sesion(req);
  try {
    res.status(201).json(await registrarRendicionService(parsed.data, s.id, s.logeo, s.pc));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'REGISTRAR_RENDICION_FAIL';
    const conflicto = ['PEDIDO_YA_RENDIDO', 'PEDIDO_NO_VALIDO', 'CAJA_NO_ABIERTA'].some((code) => message.includes(code));
    const validacion = ['VALIDATION_ERROR', 'PEDIDO_DUPLICADO', 'OBSERVACION_REQUERIDA'].some((code) => message.includes(code));
    if (!conflicto && !validacion) throw error;
    res.status(conflicto ? 409 : 400).json({ error: message, details: message });
  }
}

export async function postMarcarNoRendido(req: Request, res: Response): Promise<void> {
  const parsed = rendicionNoRendidoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  const s = sesion(req);
  try {
    const marcados = await marcarNoRendidoService(
      parsed.data.repartidorId,
      parsed.data.pedidoDeliveryIds,
      parsed.data.motivo,
      s.id,
      s.logeo,
      s.pc,
    );
    res.json({ marcados });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MARCAR_NO_RENDIDO_FAIL';
    const conflicto = ['PEDIDO_NO_VALIDO', 'PEDIDO_YA_RENDIDO', 'PEDIDO_DUPLICADO'].some((code) => message.includes(code));
    const validacion = message.includes('VALIDATION_ERROR');
    if (!conflicto && !validacion) throw error;
    res.status(conflicto ? 409 : 400).json({ error: message, details: message });
  }
}

export async function patchValidarRendicion(req: Request, res: Response): Promise<void> {
  const s = sesion(req);
  try {
    await validarRendicionService(Number(req.params.id), s.id, s.logeo, s.pc);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'RENDICION_NOT_FOUND_OR_ALREADY_VALIDATED') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}

export async function patchObservarRendicion(req: Request, res: Response): Promise<void> {
  const parsed = rendicionObservarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() }); return; }
  const s = sesion(req);
  try {
    await observarRendicionService(Number(req.params.id), parsed.data.motivo, s.logeo, s.pc);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'RENDICION_NOT_FOUND_OR_ALREADY_VALIDATED') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}

export async function getRendicionPdf(req: Request, res: Response): Promise<void> {
  try {
    const pdf = await getRendicionPdfService(Number(req.params.id));
    res.json(pdf);
  } catch (error) {
    if (error instanceof Error && error.message.includes('PGRST116')) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    throw error;
  }
}