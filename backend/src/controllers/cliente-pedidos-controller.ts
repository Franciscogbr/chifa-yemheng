import type { Request, Response } from 'express';
import { PedidoError } from '../models/pedido.js';
import {
  comandaQuerySchema,
  comboTandaSchema,
  cuentaSchema,
  finalizarPedidoSchema,
  detalleAddSchema,
  modoPagoMesaSchema,
  pedidoAbrirSchema,
  reservaAtencionClienteSchema,
  reservaUnirseQrSchema,
  tandaSchema,
} from '../schemas/pedido.js';
import {
  agregarDetalleClienteService,
  abrirClienteService,
  abrirPedidoTandaService,
  abrirPedidoComboTandaService,
  elegirAtencionClienteService,
  unirseComandaReservaQrService,
  comandaActivaClienteService,
  detalleClienteService,
  estadoAtencionReservaClienteService,
  getClienteComprobanteService,
  hayCajaAbiertaClienteService,
  comprobanteMesaClienteService,
  historialComprasClienteService,
  miCuentaClienteService,
  pedirCuentaClienteService,
  finalizarPedidoClienteService,
  retirarseMesaClienteService,
  pedidosAbiertosPorMesaService,
  recalcularClienteService,
  configurarModoPagoClienteService,
} from '../services/cliente-pedidos-service.js';

function errorPedido(res: Response, err: unknown): void {
  if (err instanceof PedidoError) {
    const status =
      err.code === 'NOT_FOUND' ||
      err.code === 'RESERVA_NOT_FOUND' ||
      err.code === 'NO_COMANDA_ACTIVA' ||
      err.code === 'SIN_CUENTA'
        ? 404
        : err.code === 'NO_PARTICIPANTE' || err.code === 'NO_ES_ORGANIZADOR'
          ? 403
          : err.code === 'PEDIDO_FACTURADO' ||
              err.code === 'PEDIDO_ANULADO' ||
              err.code === 'MESA_OCUPADA' ||
              err.code === 'RESERVA_REQUIERE_ID' ||
              err.code === 'RESERVA_NO_ATENDIDA' ||
              err.code === 'RESERVA_CONTINUAR_NO_DISPONIBLE' ||
              err.code === 'RESERVA_COMANDA_NO_DISPONIBLE' ||
              err.code === 'RESERVA_CANAL_YA_ELEGIDO' ||
              err.code === 'RESERVA_MESA_NO_COINCIDE' ||
              err.code === 'YA_POR_COBRAR' ||
              err.code === 'NO_CAJA_ABIERTA' ||
              err.code === 'PARTICIPANTE_RETIRADO' ||
              err.code === 'TIENE_CONSUMO' ||
              err.code === 'PLATOS_PENDIENTES'
              || err.code === 'COMBO_CANTIDAD_INVALIDA'
              || err.code === 'COMBO_NO_ENCONTRADO'
              || err.code === 'COMBO_INACTIVO'
              || err.code === 'COMBO_NO_INICIADO'
              || err.code === 'COMBO_FINALIZADO'
              || err.code === 'COMBO_SIN_COMPONENTES'
              || err.code === 'COMBO_COMPONENTE_NO_DISPONIBLE'
              || err.code === 'STOCK_INSUFICIENTE'
              || err.code === 'INSUMO_INVALIDO'
              || err.code === 'RESERVA_STOCK_CERRADA'
            ? 409
            : err.code === 'PRODUCTO_NO_DISPONIBLE' ||
                err.code === 'RECETA_NO_CONFIGURADA' ||
                err.code === 'TIPO_INVALIDO' ||
                err.code === 'MESA_POR_COBRAR'
              ? 422
              : 400;
    res.status(status).json({ error: err.code });
    return;
  }
  throw err;
}

export async function postClientePedido(req: Request, res: Response): Promise<void> {
  const parsed = pedidoAbrirSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const pedido = await abrirClienteService(parsed.data, user.sub);
    res.status(201).json(pedido);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteTanda(req: Request, res: Response): Promise<void> {
  const parsed = tandaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const pedido = await abrirPedidoTandaService(parsed.data, user.sub);
    res.status(201).json(pedido);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteComboTanda(req: Request, res: Response): Promise<void> {
  const parsed = comboTandaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const result = await abrirPedidoComboTandaService(parsed.data, user.sub);
    res.status(201).json(result);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteElegirAtencion(req: Request, res: Response): Promise<void> {
  const parsed = reservaAtencionClienteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await elegirAtencionClienteService(parsed.data, user.sub));
  } catch (err) {
    if (err instanceof PedidoError && err.code === 'RESERVA_NO_ESPERA_MOZO') {
      res.status(409).json({ error: err.code });
      return;
    }
    errorPedido(res, err);
  }
}

export async function postClienteUnirseComandaReservaQr(req: Request, res: Response): Promise<void> {
  const parsed = reservaUnirseQrSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await unirseComandaReservaQrService(parsed.data.mesaId, user.sub));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClienteReservaAtencion(req: Request, res: Response): Promise<void> {
  const reservaId = Number(req.params['id']);
  if (!Number.isSafeInteger(reservaId) || reservaId <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await estadoAtencionReservaClienteService(reservaId, user.sub));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteDetalle(req: Request, res: Response): Promise<void> {
  const parsed = detalleAddSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const pedido = await agregarDetalleClienteService(Number(req.params['id']), parsed.data, user.sub);
    res.json(pedido);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteRecalcular(req: Request, res: Response): Promise<void> {
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const pedido = await recalcularClienteService(Number(req.params['id']), user.sub);
    res.json(pedido);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClientePedidosActivos(req: Request, res: Response): Promise<void> {
  const mesaId = Number(req.query['mesaId']);
  if (!mesaId || isNaN(mesaId)) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const pedidos = await pedidosAbiertosPorMesaService(mesaId);
    res.json({ data: pedidos });
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClienteComandaActiva(req: Request, res: Response): Promise<void> {
  const parsed = comandaQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const comanda = await comandaActivaClienteService(
      parsed.data.mesaId,
      user.sub,
      parsed.data.pedidoId,
    );
    res.json(comanda ?? {});
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function patchClienteModoPago(req: Request, res: Response): Promise<void> {
  const pedidoId = Number(req.params['id']);
  const parsed = modoPagoMesaSchema.safeParse(req.body);
  if (!Number.isInteger(pedidoId) || pedidoId <= 0 || !parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      details: parsed.success ? undefined : parsed.error.flatten(),
    });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const result = await configurarModoPagoClienteService(pedidoId, user.sub, parsed.data.modo);
    res.json(result);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClientePedidoDetalle(req: Request, res: Response): Promise<void> {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const pedido = await detalleClienteService(id, user.sub);
    res.json(pedido);
  } catch (err) {
    errorPedido(res, err);
  }
}

/** S2/S3: "Mi cuenta" del participante: solo sus platos, estados y saldo. */
export async function getClienteMiCuenta(req: Request, res: Response): Promise<void> {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await miCuentaClienteService(id, user.sub));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function patchClienteCuenta(req: Request, res: Response): Promise<void> {
  const parsed = cuentaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const result = await pedirCuentaClienteService(parsed.data.mesaId, user.sub);
    res.json(result);
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteFinalizarPedido(req: Request, res: Response): Promise<void> {
  const parsed = finalizarPedidoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await finalizarPedidoClienteService(parsed.data.mesaId, user.sub));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function postClienteRetirarseMesa(req: Request, res: Response): Promise<void> {
  const parsed = cuentaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await retirarseMesaClienteService(parsed.data.mesaId, user.sub));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClienteCajaAbierta(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ abierta: await hayCajaAbiertaClienteService() });
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getClienteComprobante(req: Request, res: Response): Promise<void> {
  const ventaId = Number(req.params['id']);
  if (!Number.isInteger(ventaId) || ventaId <= 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    const comprobante = await getClienteComprobanteService(ventaId, user.sub);
    res.json(comprobante);
  } catch (err) {
    if (err instanceof PedidoError) {
      if (err.code === 'NOT_FOUND' || err.code === 'NO_PARTICIPANTE') {
        res.status(404).json({ error: 'COMPROBANTE_NO_ENCONTRADO' });
        return;
      }
    }
    errorPedido(res, err);
  }
}

export async function getComprobanteMesaCliente(req: Request, res: Response): Promise<void> {
  const mesaId = Number(req.query['mesaId']);
  const pedidoId = req.query['pedidoId'] == null ? undefined : Number(req.query['pedidoId']);
  if (
    !Number.isSafeInteger(mesaId) ||
    mesaId <= 0 ||
    (pedidoId !== undefined && (!Number.isSafeInteger(pedidoId) || pedidoId <= 0))
  ) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }
  try {
    res.json(await comprobanteMesaClienteService(user.sub, mesaId, pedidoId));
  } catch (err) {
    errorPedido(res, err);
  }
}

export async function getHistorialComprasCliente(req: Request, res: Response): Promise<void> {
  const user = (req as Request & { user?: { sub: number } }).user;
  if (!user) {
    res.status(401).json({ error: 'CREDENCIALES_INVALIDAS' });
    return;
  }

  const offset = req.query['offset'] == null ? 0 : Number(req.query['offset']);
  const limit = req.query['limit'] == null ? 20 : Number(req.query['limit']);
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    res.status(400).json({ error: 'VALIDATION_ERROR' });
    return;
  }

  try {
    res.json(await historialComprasClienteService(user.sub, offset, limit));
  } catch (err) {
    errorPedido(res, err);
  }
}