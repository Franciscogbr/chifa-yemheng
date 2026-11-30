import { Router } from 'express';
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

export const clientePedidosRouter = Router();

clientePedidosRouter.use(clienteAuthGuard);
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
clientePedidosRouter.post('/', postClientePedido);
clientePedidosRouter.post('/tanda', postClienteTanda);
clientePedidosRouter.post('/combos/tanda', postClienteComboTanda);
clientePedidosRouter.post('/reserva/atencion', postClienteElegirAtencion);
clientePedidosRouter.post('/reserva/unirse-qr', postClienteUnirseComandaReservaQr);
clientePedidosRouter.post('/:id/detalles', postClienteDetalle);
clientePedidosRouter.post('/:id/recalcular', postClienteRecalcular);
clientePedidosRouter.patch('/:id/modo-pago', patchClienteModoPago);
clientePedidosRouter.patch('/cuenta', patchClienteCuenta);
clientePedidosRouter.post('/finalizar', postClienteFinalizarPedido);
clientePedidosRouter.post('/retirarse', postClienteRetirarseMesa);
