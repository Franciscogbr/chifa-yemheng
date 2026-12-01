import type { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middlewares/auth-guard.js';
import { MesaError } from '../models/mesa.js';
import {
  ambienteCreateSchema,
  ambienteUpdateSchema,
  mesaCreateSchema,
  mesaEstadoSchema,
  mesaQuerySchema,
  mesaQrQuerySchema,
  mesaUpdateSchema,
} from '../schemas/mesa.js';
import {
  actualizarAmbienteService,
  actualizarService,
  ambientesService,
  cambiarEstadoAmbienteService,
  cambiarEstadoService,
  clientesMesaService,
  crearAmbienteService,
  crearService,
  listarService,
  obtenerPorQrService,
  obtenerService,
  ocupacionService,
} from '../services/mesas-service.js';
import { supabase } from '../config/supabase.js';
import { getPc } from '../utils/auditoria.js';

function sesion(req: Request): { id: number; logeo: string; pc: string } {
  const user = (req as AuthenticatedRequest).user;
  return { id: user.sub, logeo: user.logeo, pc: getPc(req) };
}

function errorMesa(res: Response, err: unknown): void {
  if (err instanceof MesaError) {
    const status =
      err.code === 'NOT_FOUND' || err.code === 'QR_INVALIDO'
        ? 404
        : err.code === 'AMBIENTE_INVALIDO' ||
            err.code === 'TIPO_INVALIDO' ||
            err.code === 'QR_DESINCRONIZADO'
          ? 422
          : 409;
    res.status(status).json({ error: err.code });
    return;
  }
  throw err;
}

export async function getMesas(req: Request, res: Response): Promise<void> {
  const parsed = mesaQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  res.json(await listarService(parsed.data));
}

export async function getOcupacion(_req: Request, res: Response): Promise<void> {
  res.json(await ocupacionService());
}

export async function getClientesMesa(req: Request, res: Response): Promise<void> {
  const mesaId = Number(req.params['id']);
  if (!Number.isSafeInteger(mesaId) || mesaId <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  res.json(await clientesMesaService(mesaId));
}

export async function getMesa(req: Request, res: Response): Promise<void> {
  const mesaId = Number(req.params['id']);
  if (!Number.isSafeInteger(mesaId) || mesaId <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  try {
    res.json(await obtenerService(mesaId));
  } catch (err) {
    errorMesa(res, err);
  }
}

/** Público: valida un QR escaneado sin sesión (el QR físico es el secreto). */
export async function getMesaPorQr(req: Request, res: Response): Promise<void> {
  const parsed = mesaQrQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    res.json(await obtenerPorQrService(parsed.data.codigo));
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function postMesa(req: Request, res: Response): Promise<void> {
  const parsed = mesaCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const s = sesion(req);
    res.status(201).json(await crearService(parsed.data, s.id, s.logeo, s.pc));
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function putMesa(req: Request, res: Response): Promise<void> {
  const parsed = mesaUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const s = sesion(req);
    res.json(await actualizarService(Number(req.params['id']), parsed.data, s.id, s.logeo, s.pc));
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function patchMesaEstado(req: Request, res: Response): Promise<void> {
  const parsed = mesaEstadoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const s = sesion(req);
    res.json(await cambiarEstadoService(Number(req.params['id']), parsed.data, s.id, s.logeo, s.pc));
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function getAmbientes(_req: Request, res: Response): Promise<void> {
  res.json({ data: await ambientesService() });
}

export async function postAmbiente(req: Request, res: Response): Promise<void> {
  const parsed = ambienteCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const s = sesion(req);
  res.status(201).json(await crearAmbienteService(parsed.data, s.id, s.logeo, s.pc));
}

export async function putAmbiente(req: Request, res: Response): Promise<void> {
  const parsed = ambienteUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const s = sesion(req);
    res.json(await actualizarAmbienteService(Number(req.params['id']), parsed.data, s.id, s.logeo, s.pc));
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function patchAmbienteEstado(req: Request, res: Response): Promise<void> {
  const parsed = mesaEstadoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    const s = sesion(req);
    res.json(
      await cambiarEstadoAmbienteService(Number(req.params['id']), parsed.data, s.id, s.logeo, s.pc),
    );
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function getMesaPorQrConTipo(req: Request, res: Response): Promise<void> {
  const { codigo } = req.query;
  const { tipo } = req.params;
  if (typeof codigo !== 'string') {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const mesa = await obtenerPorQrService(codigo);
    if (tipo === '2') {
      res.json({ ...mesa, esNuevo: false });
    } else {
      res.json({ ...mesa, esNuevo: true });
    }
  } catch (err) {
    errorMesa(res, err);
  }
}

export async function abrirOUnirseComandaQRConQr(req: Request, res: Response): Promise<void> {
  const { codigo, tipo } = req.query;
  if (typeof codigo !== 'string' || typeof tipo !== 'string') {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  try {
    let result;
    if (tipo === '2') {
      // Unirse a comanda existente
      const mesa = await obtenerPorQrService(codigo);
      if (!mesa) {
        res.status(404).json({ error: 'QR_INVALIDO' });
        return;
      }
      // Usar RPC existente para unirse
      const { data, error } = await supabase
        .rpc('fn_abrir_o_unirse_comanda_qr', {
          p_tipo: 2,
          p_usuario: 1, // usuario anónimo
          p_mesa: mesa.id,
          p_cliente: 1,
          p_comensales: 1,
          p_obs: 'QR scan'
        });
      if (error) {
        throw error;
      }
      result = { id: data.id_pedido, numero: data.numero_pedido, esNuevo: data.es_nuevo === true };
    } else {
      // Nueva comanda
      const mesa = await obtenerPorQrService(codigo);
      if (!mesa) {
        res.status(404).json({ error: 'QR_INVALIDO' });
        return;
      }
      const { data, error } = await supabase
        .rpc('fn_abrir_o_unirse_comanda_qr', {
          p_tipo: 1,
          p_usuario: 1,
          p_mesa: mesa.id,
          p_cliente: 1,
          p_comensales: 1,
          p_obs: 'QR scan'
        });
      if (error) {
        throw error;
      }
      result = { id: data.id_pedido, numero: data.numero_pedido, esNuevo: data.es_nuevo === true };
    }
    res.json(result);
  } catch (err) {
    errorMesa(res, err);
  }
}
