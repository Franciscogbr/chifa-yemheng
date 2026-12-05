import type { NextFunction, Request, Response } from 'express';
import { getParametrosNegocio } from '../repositories/delivery-repository.js';
import { ubicacionPedidoQrSchema } from '../schemas/pedido.js';
import { calcularDistanciaHaversineKm } from '../utils/delivery-costo.js';

const RADIO_PEDIDO_QR_METROS_MIN = 1;
const RADIO_PEDIDO_QR_METROS_MAX = 5000;

export async function qrOrderLocationGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const cuerpo = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body as Record<string, unknown>
    : {};
  const ubicacionInput = cuerpo['ubicacion'];
  if (ubicacionInput === undefined) {
    res.status(400).json({ error: 'UBICACION_REQUERIDA' });
    return;
  }

  const ubicacion = ubicacionPedidoQrSchema.safeParse(ubicacionInput);
  if (!ubicacion.success) {
    res.status(400).json({ error: 'UBICACION_INVALIDA' });
    return;
  }

  try {
    const parametros = await getParametrosNegocio();
    if (
      parametros.latLocal == null
      || parametros.lngLocal == null
      || !Number.isFinite(parametros.latLocal)
      || !Number.isFinite(parametros.lngLocal)
    ) {
      res.status(503).json({ error: 'UBICACION_LOCAL_NO_CONFIGURADA' });
      return;
    }

    const radioPedidoQrMetros = parametros.radioPedidoQrMetros;
    if (
      radioPedidoQrMetros == null
      || !Number.isInteger(radioPedidoQrMetros)
      || radioPedidoQrMetros < RADIO_PEDIDO_QR_METROS_MIN
      || radioPedidoQrMetros > RADIO_PEDIDO_QR_METROS_MAX
    ) {
      res.status(503).json({ error: 'RADIO_PEDIDO_QR_NO_CONFIGURADO' });
      return;
    }

    const distanciaMetros = calcularDistanciaHaversineKm(
      ubicacion.data.latitud,
      ubicacion.data.longitud,
      parametros.latLocal,
      parametros.lngLocal,
    ) * 1000;
    const precisionMetros = ubicacion.data.precisionMetros;

    if (distanciaMetros - precisionMetros > radioPedidoQrMetros) {
      res.status(403).json({ error: 'FUERA_DE_RANGO_QR' });
      return;
    }
    if (distanciaMetros + precisionMetros > radioPedidoQrMetros) {
      res.status(403).json({ error: 'UBICACION_IMPRECISA' });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}
