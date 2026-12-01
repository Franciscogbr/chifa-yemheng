import type { Request, Response } from 'express';
import { comboCreateSchema } from '../schemas/combo.js';
import { cambiarEstadoComboService, guardarComboService, listarCombosActivosService, listarCombosService } from '../services/combos-service.js';

export async function getCombosActivos(_req: Request, res: Response): Promise<void> {
  res.json(await listarCombosActivosService());
}

export async function getCombos(_req: Request, res: Response): Promise<void> {
  res.json(await listarCombosService());
}

export async function postCombo(req: Request, res: Response): Promise<void> {
  const parsed = comboCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    res.status(201).json(await guardarComboService(null, parsed.data));
  } catch (error) {
    res.status(error instanceof Error && error.message.includes('COMBO_COMPONENTE') ? 409 : 400).json({
      error: error instanceof Error ? error.message : 'COMBO_CREATE_FAIL',
    });
  }
}

export async function putCombo(req: Request, res: Response): Promise<void> {
  const id = Number(req.params['id']);
  const parsed = comboCreateSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  try {
    res.json(await guardarComboService(id, parsed.data));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'COMBO_UPDATE_FAIL' });
  }
}

export async function cambiarEstadoCombo(req: Request, res: Response): Promise<void> {
  const id = Number(req.params['id']);
  const { estado } = req.body as { estado?: 'A' | 'I' };
  if (!Number.isInteger(id) || id <= 0 || !estado || !['A', 'I'].includes(estado)) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  try {
    await cambiarEstadoComboService(id, estado);
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'COMBO_ESTADO_FAIL' });
  }
}
