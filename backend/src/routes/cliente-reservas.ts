import { Router } from 'express';
import {
  getClienteReservaCapacidadMaxima,
  getClienteReservaDisponibilidad,
  deleteClienteReserva,
  getContinuacionReservaCliente,
  getMisReservasCli,
  getMesasReservaCliente,
  patchClienteReserva,
  postClienteReserva,
} from '../controllers/cliente-reservas-controller.js';
import { clienteAuthGuard } from '../middlewares/cliente-auth-guard.js';

export const clienteReservasRouter = Router();

clienteReservasRouter.use(clienteAuthGuard);
clienteReservasRouter.get('/', getMisReservasCli);
clienteReservasRouter.get('/capacidad-maxima', getClienteReservaCapacidadMaxima);
clienteReservasRouter.get('/disponibilidad', getClienteReservaDisponibilidad);
clienteReservasRouter.post('/', postClienteReserva);
clienteReservasRouter.get('/:id/mesas', getMesasReservaCliente);
clienteReservasRouter.get('/:id/continuar', getContinuacionReservaCliente);
clienteReservasRouter.patch('/:id', patchClienteReserva);
clienteReservasRouter.delete('/:id', deleteClienteReserva);
