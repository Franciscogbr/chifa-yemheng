import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import {
  listarNotificacionesPagoDigitalCaja,
  marcarNotificacionPagoDigitalCajaLeida,
} from './caja-notificaciones-repository.js';

describe('notificaciones de pagos digitales para Caja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({
      select: mocks.select,
      upsert: mocks.upsert,
    });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
  });

  it('lista las notificaciones pendientes del usuario y convierte los importes', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{
        id_notificacion: '7',
        id_venta: 31,
        id_pedido: 72,
        metodo_pago: 'Yape',
        monto: '24.50',
        fecha_pago: '2026-12-04T20:00:00Z',
      }],
      error: null,
    });

    await expect(listarNotificacionesPagoDigitalCaja(12)).resolves.toEqual([{
      idNotificacion: 7,
      idVenta: 31,
      idPedido: 72,
      metodoPago: 'Yape',
      monto: 24.5,
      fechaPago: '2026-12-04T20:00:00Z',
    }]);
    expect(mocks.rpc).toHaveBeenCalledWith('fn_listar_notificaciones_caja_pagos_digitales', {
      p_id_usuario: 12,
    });
  });

  it('marca la notificación como leída para el cajero sin modificar el pago', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id_notificacion: 7 }, error: null });
    mocks.upsert.mockResolvedValue({ error: null });

    await expect(marcarNotificacionPagoDigitalCajaLeida(7, 12)).resolves.toBeUndefined();
    expect(mocks.from).toHaveBeenNthCalledWith(1, 'notificacion_caja_pago_digital_delivery');
    expect(mocks.from).toHaveBeenNthCalledWith(2, 'notificacion_caja_pago_digital_delivery_leida');
    expect(mocks.upsert).toHaveBeenCalledWith(
      { id_notificacion: 7, id_usuario: 12 },
      { onConflict: 'id_notificacion,id_usuario', ignoreDuplicates: true },
    );
  });
});
