import { Router } from 'express';
import {
  getCajaMaestros,
  getCajaActa,
  getCajaHistorialCajero,
  getCierresCerrados,
  getCajaReporteDiferencias,
  getCajaPendientes,
  postCajaFinalizarPedido,
  postCajaAsignarConsumos,
  postCajaArqueo,
  postCajaCierre,
  postCajaCobro,
  postCajaCobroParticipante,
  postCajaMovimiento,
  postCajaTurno,
  getCajaComprobante,
  getCajaMovimientosTurno,
  getCajaMovimientosResumen,
  getCajaComprobantesTurno,
  getCajaComprobantesDia,
} from '../controllers/caja-controller.js';
import { authGuard } from '../middlewares/auth-guard.js';
import { requirePermisos } from '../middlewares/permission-guard.js';
import { aperturaDeParam, aperturaDeVentaParam, requireTurnoPropio } from '../middlewares/turno-guard.js';

export const cajaRouter = Router();

cajaRouter.use(authGuard);
cajaRouter.get(
  '/maestros',
  requirePermisos('CAJ_APERTURAR', 'CAJA_APERTURA', 'VEN_COBRAR', 'PED_VER', 'PED_REGISTRAR', 'CAJ_VALIDAR_CIERRE'),
  getCajaMaestros,
);
cajaRouter.get(
  '/pendientes',
  requirePermisos('CAJ_APERTURAR', 'CAJA_APERTURA', 'VEN_COBRAR', 'PED_VER', 'PED_REGISTRAR', 'CAJ_VALIDAR_CIERRE'),
  getCajaPendientes,
);
cajaRouter.post(
  '/pedidos/finalizar',
  requirePermisos('VEN_COBRAR', 'PED_REGISTRAR'),
  postCajaFinalizarPedido,
);
cajaRouter.post(
  '/pedidos/asignar-consumos',
  requirePermisos('VEN_COBRAR', 'PED_REGISTRAR'),
  postCajaAsignarConsumos,
);
cajaRouter.post(
  '/turno',
  requirePermisos('CAJ_APERTURAR', 'CAJA_APERTURA'),
  postCajaTurno,
);
cajaRouter.post('/turno/cierre', requirePermisos('CAJ_CERRAR'), postCajaCierre);
cajaRouter.post(
  '/cobro',
  requirePermisos('VEN_COBRAR', 'VEN_EMITIR'),
  postCajaCobro,
);
cajaRouter.post(
  '/cobro-participante',
  requirePermisos('VEN_COBRAR', 'VEN_EMITIR'),
  postCajaCobroParticipante,
);
cajaRouter.post('/movimientos', requirePermisos('CAJ_EGRESO'), postCajaMovimiento);
cajaRouter.post(
  '/cierre/arqueo',
  requirePermisos('CAJ_CERRAR', 'CAJ_VALIDAR_CIERRE', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  postCajaArqueo,
);

cajaRouter.get(
  '/cierres/cerrados',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  getCierresCerrados,
);
cajaRouter.get(
  '/turno/:id/acta',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA', 'CAJ_CERRAR'),
  requireTurnoPropio(aperturaDeParam),
  getCajaActa,
);
cajaRouter.get(
  '/reportes/diferencias',
  requirePermisos('CAJ_VALIDAR_CIERRE'),
  getCajaReporteDiferencias,
);
cajaRouter.get(
  '/reportes/cajeros',
  requirePermisos('CAJ_VALIDAR_CIERRE'),
  getCajaHistorialCajero,
);
cajaRouter.get(
  '/comprobante/:id',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  requireTurnoPropio(aperturaDeVentaParam),
  getCajaComprobante,
);
cajaRouter.get(
  '/turno/:aperturaId/movimientos',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  requireTurnoPropio(aperturaDeParam),
  getCajaMovimientosTurno,
);
cajaRouter.get(
  '/turno/:aperturaId/comprobantes',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  requireTurnoPropio(aperturaDeParam),
  getCajaComprobantesTurno,
);
cajaRouter.get(
  '/comprobantes-dia/:cajaId',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  getCajaComprobantesDia,
);
cajaRouter.get(
  '/turno/:aperturaId/movimientos-resumen',
  requirePermisos('CAJ_VALIDAR_CIERRE', 'VEN_COBRAR', 'CAJ_APERTURAR', 'CAJA_APERTURA'),
  requireTurnoPropio(aperturaDeParam),
  getCajaMovimientosResumen,
);
