import {
  listarNotificacionesPagoDigitalCaja,
  marcarNotificacionPagoDigitalCajaLeida,
} from '../repositories/caja-notificaciones-repository.js';

export function listarNotificacionesPagoDigitalCajaService(usuarioId: number) {
  return listarNotificacionesPagoDigitalCaja(usuarioId);
}

export function marcarNotificacionPagoDigitalCajaLeidaService(
  notificacionId: number,
  usuarioId: number,
) {
  return marcarNotificacionPagoDigitalCajaLeida(notificacionId, usuarioId);
}
