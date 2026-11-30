import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cobrarParticipanteAtomic: vi.fn(),
  turnoAbiertoDeCaja: vi.fn(),
  solicitarCuentaCaja: vi.fn(),
  finalizarParticipantesCaja: vi.fn(),
  obtenerPedido: vi.fn(),
  obtenerOCrearEmpresaFactura: vi.fn(),
}));

vi.mock('../../repositories/caja-repository.js', () => ({
  cobrarParticipanteAtomic: mocks.cobrarParticipanteAtomic,
  turnoAbiertoDeCaja: mocks.turnoAbiertoDeCaja,
  obtenerOCrearEmpresaFactura: mocks.obtenerOCrearEmpresaFactura,
}));

vi.mock('../../repositories/pedidos-repository.js', () => ({
  listarPedidosPorCobrar: vi.fn(),
  obtenerPedido: mocks.obtenerPedido,
  finalizarParticipantesCaja: mocks.finalizarParticipantesCaja,
  solicitarCuentaCaja: mocks.solicitarCuentaCaja,
}));

import { cobrarParticipanteService, finalizarPedidoCajaService } from '../caja-service.js';

const PAGOS = [
  { metodoPagoId: 1, monto: 48.5, montoRecibido: 50, referencia: '', banco: '' },
];

describe('cobrarParticipanteService (S3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('finalizarPedidoCajaService', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('finalizes one participant through the database operation', async () => {
      mocks.obtenerPedido.mockResolvedValue({
        mesaId: 4,
        anulado: 'N',
        facturado: 'N',
      });
      mocks.finalizarParticipantesCaja.mockResolvedValue(1);

      await expect(finalizarPedidoCajaService(14, 8)).resolves.toEqual({
        pedidoId: 14,
        finalizados: 1,
      });
      expect(mocks.finalizarParticipantesCaja).toHaveBeenCalledWith(14, 8);
    });
  });

  it('rechaza cuando no hay turno de caja abierto', async () => {
    mocks.turnoAbiertoDeCaja.mockResolvedValue(null);

    await expect(
      cobrarParticipanteService({
        pedidoId: 14,
        clienteId: 8,
        usuarioId: 3,
        cajaId: 2,
        tipoDocumento: '03',
        participanteDocumento: '08765432',
        participanteNombre: 'Ana García',
        pagos: PAGOS,
      }),
    ).rejects.toThrow('NO_CAJA_ABIERTA');

    expect(mocks.cobrarParticipanteAtomic).not.toHaveBeenCalled();
  });

  it('cobra la cuenta individual via RPC atomico y mapea la respuesta', async () => {
    mocks.turnoAbiertoDeCaja.mockResolvedValue({ id: 21 });
    mocks.solicitarCuentaCaja.mockResolvedValue(undefined);
    mocks.cobrarParticipanteAtomic.mockResolvedValue({
      idCuenta: 77,
      idVenta: 9002,
      serie: 'B001',
      numero: '00001235',
      total: 48.5,
      vuelto: 1.5,
      mesaLiquidada: false,
    });

    const result = await cobrarParticipanteService({
      pedidoId: 14,
      clienteId: 8,
      usuarioId: 3,
      cajaId: 2,
      tipoDocumento: '03',
      participanteDocumento: '08765432',
      participanteNombre: 'Ana García',
      pagos: PAGOS,
    });

    expect(mocks.cobrarParticipanteAtomic).toHaveBeenCalledWith({
      pedidoId: 14,
      clienteId: 8,
      usuarioId: 3,
      aperturaId: 21,
      tipoDocumento: '03',
      pagos: PAGOS,
      empresaId: null,
      documento: '08765432',
      nombreDoc: 'Ana García',
    });
    expect(mocks.solicitarCuentaCaja).toHaveBeenCalledWith(14, 8);
    expect(result).toEqual({
      idCuenta: 77,
      idVenta: 9002,
      serie: 'B001',
      numero: '00001235',
      total: 48.5,
      vuelto: 1.5,
      mesaLiquidada: false,
    });
  });

  it('propaga la liquidacion de mesa del RPC (ultimo participante)', async () => {
    mocks.turnoAbiertoDeCaja.mockResolvedValue({ id: 21 });
    mocks.solicitarCuentaCaja.mockResolvedValue(undefined);
    mocks.obtenerOCrearEmpresaFactura.mockResolvedValue(12);
    mocks.cobrarParticipanteAtomic.mockResolvedValue({
      idCuenta: 78,
      idVenta: 9003,
      serie: 'B001',
      numero: '00001236',
      total: 31.2,
      vuelto: 0,
      mesaLiquidada: true,
    });

    const result = await cobrarParticipanteService({
      pedidoId: 14,
      clienteId: 9,
      usuarioId: 3,
      cajaId: 2,
      tipoDocumento: '01',
      empresaId: 12,
      empresa: {
        ruc: '20123456789',
        razonSocial: 'Empresa SAC',
        direccionFiscal: 'Av. Peru 123',
      },
      pagos: [{ metodoPagoId: 2, monto: 31.2, montoRecibido: null, referencia: 'TR-1', banco: 'BCP' }],
    });

    expect(mocks.cobrarParticipanteAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        tipoDocumento: '01',
        empresaId: 12,
        documento: null,
        nombreDoc: null,
      }),
    );
    expect(result.mesaLiquidada).toBe(true);
    expect(mocks.obtenerOCrearEmpresaFactura).toHaveBeenCalledWith({
      ruc: '20123456789',
      razonSocial: 'Empresa SAC',
      direccion: 'Av. Peru 123',
      usuarioId: 3,
    });
  });
});
