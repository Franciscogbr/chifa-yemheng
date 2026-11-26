import { describe, expect, it } from 'vitest';
import { validarFechaHoraReserva } from './reserva-validation.js';

describe('validarFechaHoraReserva', () => {
  const ahora = new Date('2026-11-19T15:00:00.000Z');

  it('acepta una fecha y hora futuras en la zona horaria de Lima', () => {
    expect(validarFechaHoraReserva('2026-11-19', '10:01', ahora)).toBeNull();
  });

  it.each([
    ['2026-02-30', '12:00'],
    ['2026-11-20', '24:00'],
    ['2026-11-20', '12:60'],
  ])('rechaza fecha u hora inválidas: %s %s', (fecha, hora) => {
    expect(validarFechaHoraReserva(fecha, hora, ahora)).toBe('FECHA_HORA_INVALIDAS');
  });

  it.each([
    ['2026-11-19', '10:00'],
    ['2026-11-19', '09:59'],
  ])('rechaza una fecha y hora pasada en Lima: %s %s', (fecha, hora) => {
    expect(validarFechaHoraReserva(fecha, hora, ahora)).toBe('RESERVA_FECHA_PASADA');
  });
});
