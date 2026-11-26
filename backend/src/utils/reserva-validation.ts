const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type ErrorFechaHoraReserva =
  | 'FECHA_HORA_INVALIDAS'
  | 'RESERVA_FECHA_PASADA';

export function validarFechaHoraReserva(
  fecha: unknown,
  hora: unknown,
  ahora = new Date(),
): ErrorFechaHoraReserva | null {
  if (typeof fecha !== 'string' || typeof hora !== 'string') {
    return 'FECHA_HORA_INVALIDAS';
  }

  const horaPartes = HORA_RE.exec(hora);
  if (!FECHA_RE.test(fecha) || !horaPartes) {
    return 'FECHA_HORA_INVALIDAS';
  }

  const fechaUTC = new Date(`${fecha}T00:00:00.000Z`);
  if (
    Number.isNaN(fechaUTC.getTime()) ||
    fechaUTC.toISOString().slice(0, 10) !== fecha
  ) {
    return 'FECHA_HORA_INVALIDAS';
  }

  const fechaHoraSolicitada = Date.parse(`${fecha}T${hora}:00-05:00`);
  if (!Number.isFinite(fechaHoraSolicitada)) {
    return 'FECHA_HORA_INVALIDAS';
  }

  if (fechaHoraSolicitada <= ahora.getTime()) {
    return 'RESERVA_FECHA_PASADA';
  }

  return null;
}
