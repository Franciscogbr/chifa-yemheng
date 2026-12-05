import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  getClienteComandaActiva,
  getClienteCajaAbierta,
  getClienteComprobante,
  getComprobanteMesaCliente,
  getClientePedidoDetalle,
  getClienteMiCuenta,
  getClientePedidosActivos,
  getHistorialComprasCliente,
  getClienteReservaAtencion,
  patchClienteCuenta,
  patchClienteModoPago,
  postClienteDetalle,
  postClientePedido,
  postClienteElegirAtencion,
  postClienteUnirseComandaReservaQr,
  postClienteRecalcular,
  postClienteTanda,
  postClienteComboTanda,
  postClienteFinalizarPedido,
  postClienteRetirarseMesa,
} from '../controllers/cliente-pedidos-controller.js';
import { clienteAuthGuard } from '../middlewares/cliente-auth-guard.js';
import { qrOrderLocationGuard } from '../middlewares/qr-order-location-guard.js';

export const clientePedidosRouter = Router();

clientePedidosRouter.use(clienteAuthGuard);

function validarUbicacionSiEsPedidoQr(req: Request, res: Response, next: NextFunction): void {
  const cuerpo = req.body as { canal?: unknown } | null;
  if (cuerpo?.canal !== 'QR') {
    next();
    return;
  }
  void qrOrderLocationGuard(req, res, next);
}

// GET /comanda debe registrarse antes de /:id para no colisionar.
clientePedidosRouter.get('/activos', getClientePedidosActivos);
clientePedidosRouter.get('/comanda', getClienteComandaActiva);
clientePedidosRouter.get('/caja-abierta', getClienteCajaAbierta);
clientePedidosRouter.get('/reserva/:id/atencion', getClienteReservaAtencion);
clientePedidosRouter.get('/compras', getHistorialComprasCliente);
clientePedidosRouter.get('/comprobante-mesa', getComprobanteMesaCliente);
clientePedidosRouter.get('/:id/comprobante', getClienteComprobante);
clientePedidosRouter.get('/:id/mi-cuenta', getClienteMiCuenta);
clientePedidosRouter.get('/:id', getClientePedidoDetalle);
clientePedidosRouter.post('/validar-ubicacion-qr', qrOrderLocationGuard, (_req, res) => {
  res.status(204).end();
});
clientePedidosRouter.post('/', qrOrderLocationGuard, postClientePedido);
clientePedidosRouter.post('/tanda', qrOrderLocationGuard, postClienteTanda);
clientePedidosRouter.post('/combos/tanda', qrOrderLocationGuard, postClienteComboTanda);
clientePedidosRouter.post('/reserva/atencion', validarUbicacionSiEsPedidoQr, postClienteElegirAtencion);
clientePedidosRouter.post('/reserva/unirse-qr', qrOrderLocationGuard, postClienteUnirseComandaReservaQr);
clientePedidosRouter.post('/:id/detalles', qrOrderLocationGuard, postClienteDetalle);
clientePedidosRouter.post('/:id/recalcular', postClienteRecalcular);
clientePedidosRouter.patch('/:id/modo-pago', patchClienteModoPago);
clientePedidosRouter.patch('/cuenta', patchClienteCuenta);
clientePedidosRouter.post('/finalizar', postClienteFinalizarPedido);
clientePedidosRouter.post('/retirarse', postClienteRetirarseMesa);
