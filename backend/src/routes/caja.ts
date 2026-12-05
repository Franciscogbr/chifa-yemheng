import { Router, type RequestHandler } from 'express';
import multer from 'multer';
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
import {
  getNotificacionesPagoDigitalCaja,
  patchNotificacionPagoDigitalCajaLeida,
} from '../controllers/caja-notificaciones-controller.js';
import { authGuard } from '../middlewares/auth-guard.js';
import { requirePermisos, requirePermisosORoles } from '../middlewares/permission-guard.js';
import { aperturaDeParam, aperturaDeVentaParam, requireTurnoPropio } from '../middlewares/turno-guard.js';
import { asyncHandler } from '../utils/async-handler.js';

export const cajaRouter = Router();

const movimientoComprobanteUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 7, fieldSize: 1024, parts: 8 },
  fileFilter: (_req, file, callback) => {
    const acceptedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    if (!acceptedTypes.has(file.mimetype)) {
      callback(new Error('COMPROBANTE_FORMATO_INVALIDO'));
      return;
    }
    callback(null, true);
  },
});

const cargarComprobanteMovimiento: RequestHandler = (req, res, next) => {
  movimientoComprobanteUpload.single('comprobante')(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        error: error.code === 'LIMIT_FILE_SIZE' ? 'COMPROBANTE_DEMASIADO_GRANDE' : 'COMPROBANTE_INVALIDO',
      });
      return;
    }
    if (error instanceof Error && error.message === 'COMPROBANTE_FORMATO_INVALIDO') {
      res.status(400).json({ error: 'COMPROBANTE_FORMATO_INVALIDO' });
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
};

cajaRouter.use(authGuard);
cajaRouter.get(
  '/notificaciones/pagos-digitales',
  requirePermisosORoles([], ['CAJERO']),
  asyncHandler(getNotificacionesPagoDigitalCaja),
);
cajaRouter.patch(
  '/notificaciones/pagos-digitales/:id/leida',
  requirePermisosORoles([], ['CAJERO']),
  asyncHandler(patchNotificacionPagoDigitalCajaLeida),
);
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
cajaRouter.post('/movimientos', requirePermisos('CAJ_EGRESO'), cargarComprobanteMovimiento, postCajaMovimiento);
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
