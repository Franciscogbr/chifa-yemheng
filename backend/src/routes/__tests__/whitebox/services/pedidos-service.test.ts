import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  obtenerService,
  abrirService,
  agregarDetalleService,
  agregarComboService,
  anularService,
  cambiarPreparacionService,
  recalcularService,
  pedirCuentaStaffService,
  cancelarAperturaMesaVaciaService,
  cerrarMesaCuentasPagadasService,
  getComprobanteCuentaMozoService,
  listarCuentasMesaMozoService,
  solicitarCuentaParticipanteMozoService,
  entregasPendientesMozoService,
} from '../../../../services/pedidos-service.js';
import * as pedidosRepo from '../../../../repositories/pedidos-repository.js';
import { PedidoError } from '../../../../models/pedido.js';
import type { Pedido } from '../../../../models/pedido.js';

const cajaServiceMock = vi.hoisted(() => ({
  getComprobanteService: vi.fn(),
}));

vi.mock('../../../../repositories/pedidos-repository.js');
vi.mock('../../../../services/caja-service.js', () => cajaServiceMock);

const mockPedido: Pedido = {
  id: 1, numero: 'PED-001', clienteId: null, mesaId: 1, mesaNumero: '1',
  tipoId: 1, tipo: 'Mesa', canalOrigen: 'PRESENCIAL', modoPagoMesa: 'CUENTA_UNICA',
  estadoId: 1, estado: 'ABIERTO', usuarioId: 1, empleadoId: null,
  fecha: '2026-11-12', fechaCierre: null, comensales: 2, subtotal: 50, descuento: 0,
  servicio: 0, igv: 0, total: 50, facturado: 'N', anulado: 'N',
  motivoAnulacion: null, observacion: null, estadoRegistro: 'A', detalles: [],
};

describe('Caja blanca - pedidos-service', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  describe('obtenerService', () => {
    it('devuelve el pedido cuando existe', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      const result = await obtenerService(1);
      expect(result).toEqual(mockPedido);
    });

    it('lanza PedidoError NOT_FOUND cuando no existe', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(null);
      await expect(obtenerService(999)).rejects.toThrow(PedidoError);
    });
  });

  describe('abrirService', () => {
    it('crea un pedido y lo devuelve', async () => {
      vi.spyOn(pedidosRepo, 'abrirPedido').mockResolvedValue({ id: 1, numero: 'PED-002' });
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      const result = await abrirService({ tipo: 1, mesa: 1, comensales: 2 }, 1, 'user1', 'PC-01');
      expect(result).toEqual(mockPedido);
      expect(pedidosRepo.abrirPedido).toHaveBeenCalledWith(
        1, 1, 1, null, null, 2, '', 'PRESENCIAL', [], 'user1', 'PC-01',
      );
    });

    it('lanza NOT_FOUND si no se puede obtener después de abrir', async () => {
      vi.spyOn(pedidosRepo, 'abrirPedido').mockResolvedValue({ id: 2, numero: 'PED-003' });
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(null);
      await expect(abrirService({ tipo: 1, mesa: 1 }, 1, 'user1')).rejects.toThrow(PedidoError);
    });
  });

  describe('cancelarAperturaMesaVaciaService', () => {
    it('cancela una apertura presencial vacía', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'cancelarAperturaMesaVacia').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);

      await cancelarAperturaMesaVaciaService(1, 7);

      expect(pedidosRepo.cancelarAperturaMesaVacia).toHaveBeenCalledWith(1, 7);
    });

    describe('cuentas individuales de mozo', () => {
      it('lista el estado de cuentas de pedidos presenciales por consumo', async () => {
        vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
          ...mockPedido,
          modoPagoMesa: 'POR_CONSUMO',
        });
        vi.spyOn(pedidosRepo, 'listarCuentasMesaMozo').mockResolvedValue([]);

        await expect(listarCuentasMesaMozoService(1)).resolves.toEqual([]);
        expect(pedidosRepo.listarCuentasMesaMozo).toHaveBeenCalledWith(1);
      });

      it('permite ver el comprobante solo de la cuenta pagada del pedido', async () => {
        const comprobante = { venta: { id_venta: 55 }, pedido: null, cliente: null, cuenta: null, detalles: [], comprobante: null, emisor: null, pagos: [] };
        vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
          ...mockPedido,
          modoPagoMesa: 'POR_CONSUMO',
        });
        vi.spyOn(pedidosRepo, 'listarCuentasMesaMozo').mockResolvedValue([{
          idCuenta: 18,
          clienteId: 21,
          nombre: 'Fran',
          estadoCuenta: 'PAGADA',
          solicitudCuenta: null,
          saldoPendiente: 0,
          montoPagado: 25,
          idVenta: 55,
          serieComprobante: 'B001',
          numeroComprobante: '12',
          items: [],
        }]);
        cajaServiceMock.getComprobanteService.mockResolvedValue(comprobante);

        await expect(getComprobanteCuentaMozoService(1, 18)).resolves.toEqual(comprobante);
        expect(cajaServiceMock.getComprobanteService).toHaveBeenCalledWith(55);
      });

      it('no expone comprobantes de cuentas no pagadas o ajenas al pedido', async () => {
        vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
          ...mockPedido,
          modoPagoMesa: 'POR_CONSUMO',
        });
        vi.spyOn(pedidosRepo, 'listarCuentasMesaMozo').mockResolvedValue([]);

        await expect(getComprobanteCuentaMozoService(1, 18)).rejects.toMatchObject({
          code: 'CUENTA_NO_DISPONIBLE',
        });
        expect(cajaServiceMock.getComprobanteService).not.toHaveBeenCalled();
      });

      it('solicita solo la cuenta individual elegida', async () => {
        vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
          ...mockPedido,
          modoPagoMesa: 'POR_CONSUMO',
        });
        vi.spyOn(pedidosRepo, 'solicitarCuentaParticipanteMozo').mockResolvedValue(undefined);
        vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);

        await solicitarCuentaParticipanteMozoService(1, 21, 7);

        expect(pedidosRepo.solicitarCuentaParticipanteMozo).toHaveBeenCalledWith(1, 21);
      });

      it('rechaza cerrar la mesa si no es una comanda de cuentas individuales', async () => {
        vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
        const cerrar = vi.spyOn(pedidosRepo, 'cerrarMesaCuentasPagadas');

        await expect(cerrarMesaCuentasPagadasService(1, 7)).rejects.toMatchObject({
          code: 'CIERRE_MESA_NO_DISPONIBLE',
        });
        expect(cerrar).not.toHaveBeenCalled();
      });
    });

    it('rechaza pedidos que no sean presenciales sin llamar al RPC', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
        ...mockPedido,
        canalOrigen: 'QR',
      });
      const cancelar = vi.spyOn(pedidosRepo, 'cancelarAperturaMesaVacia');

      await expect(cancelarAperturaMesaVaciaService(1, 7)).rejects.toMatchObject({
        code: 'CANCELACION_MESA_NO_DISPONIBLE',
      });
      expect(cancelar).not.toHaveBeenCalled();
    });
  });

  describe('agregarDetalleService', () => {
    it('agrega un detalle al pedido', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'agregarDetalle').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'recalcularPedido').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      const result = await agregarDetalleService(
        1, { producto: 1, cantidad: 2, nota: 'Sin cebolla', descuento: 0 },
        1, 'user1', 'PC-01', ['MOZO'],
      );
      expect(result).toEqual(mockPedido);
      expect(pedidosRepo.agregarDetalle).toHaveBeenCalledWith(1, 1, 2, 'Sin cebolla', 0);
    });

    it('asigna el detalle al participante seleccionado en pago por consumo', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
        ...mockPedido,
        modoPagoMesa: 'POR_CONSUMO',
      });
      vi.spyOn(pedidosRepo, 'listarParticipantesPedido').mockResolvedValue([
        { clienteId: 8, nombre: 'Comensal', esOrganizador: false, esComensalTemporal: true },
      ]);
      vi.spyOn(pedidosRepo, 'agregarDetalleDeCliente').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'recalcularPedido').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);

      await agregarDetalleService(1, { producto: 3, cantidad: 1, cliente: 8 }, 1, 'user1');

      expect(pedidosRepo.agregarDetalleDeCliente).toHaveBeenCalledWith(1, 3, 1, '', 0, 8);
      expect(pedidosRepo.agregarDetalle).not.toHaveBeenCalled();
    });

    it('rechaza asignar un detalle a un cliente que no participa del pedido', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'listarParticipantesPedido').mockResolvedValue([]);

      await expect(
        agregarDetalleService(1, { producto: 3, cantidad: 1, cliente: 99 }, 1, 'user1'),
      ).rejects.toMatchObject({ code: 'NO_PARTICIPANTE' });
    });

    it('lanza NOT_FOUND si el pedido no existe', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(null);
      await expect(
        agregarDetalleService(999, { producto: 1, cantidad: 1 }, 1, 'user1'),
      ).rejects.toThrow(PedidoError);
    });

    it('lanza PEDIDO_FACTURADO si ya está facturado', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({ ...mockPedido, facturado: 'S' });
      await expect(
        agregarDetalleService(1, { producto: 1, cantidad: 1 }, 1, 'user1'),
      ).rejects.toThrow(PedidoError);
    });

    it('lanza MOZO_PEDIDO_DIGITAL si mozo agrega a pedido digital', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({ ...mockPedido, canalOrigen: 'QR' });
      await expect(
        agregarDetalleService(1, { producto: 1, cantidad: 1 }, 1, 'user1', 'PC', ['MOZO']),
      ).rejects.toThrow(PedidoError);
    });
  });

  describe('agregarComboService', () => {
    it('agrega un combo a un pedido presencial sin cliente asociado', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'listarParticipantesPedido').mockResolvedValue([]);
      vi.spyOn(pedidosRepo, 'agregarComboDeCliente').mockResolvedValue({
        pedidoComboId: 7,
        totalCombo: 30,
        mesaId: 1,
      });
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);

      const result = await agregarComboService(1, { combo: 3, cantidad: 1, nota: '' }, 1);

      expect(result).toEqual(mockPedido);
      expect(pedidosRepo.agregarComboDeCliente).toHaveBeenCalledWith(1, null, 3, 1, '');
    });

    it('requiere un participante para agregar combos en pago por consumo', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
        ...mockPedido,
        modoPagoMesa: 'POR_CONSUMO',
      });
      vi.spyOn(pedidosRepo, 'listarParticipantesPedido').mockResolvedValue([]);

      await expect(
        agregarComboService(1, { combo: 3, cantidad: 1, nota: '' }, 1),
      ).rejects.toMatchObject({ code: 'COMBO_CLIENTE_REQUERIDO' });
      expect(pedidosRepo.agregarComboDeCliente).not.toHaveBeenCalled();
    });

    it('asigna el combo al participante seleccionado cuando la mesa divide el consumo', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({
        ...mockPedido,
        modoPagoMesa: 'POR_CONSUMO',
      });
      vi.spyOn(pedidosRepo, 'listarParticipantesPedido').mockResolvedValue([
        { clienteId: 8, nombre: 'Comensal', esOrganizador: true },
      ]);
      vi.spyOn(pedidosRepo, 'agregarComboDeCliente').mockResolvedValue({
        pedidoComboId: 7,
        totalCombo: 30,
        mesaId: 1,
      });
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);

      await agregarComboService(1, { combo: 3, cantidad: 1, nota: '', cliente: 8 }, 1);

      expect(pedidosRepo.agregarComboDeCliente).toHaveBeenCalledWith(1, 8, 3, 1, '');
    });
  });

  describe('anularService', () => {
    it('anula un pedido válido', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'anularPedido').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      await anularService(1, 1, 'Cliente se fue', 'PC-01', ['ADMIN']);
      expect(pedidosRepo.anularPedido).toHaveBeenCalledWith(1, 1, 'Cliente se fue');
    });

    it('lanza PEDIDO_FACTURADO si ya está facturado', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({ ...mockPedido, facturado: 'S' });
      await expect(anularService(1, 1, 'motivo', 'PC', ['ADMIN'])).rejects.toThrow(PedidoError);
    });

    it('lanza PEDIDO_ANULADO si ya está anulado', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({ ...mockPedido, anulado: 'S' });
      await expect(anularService(1, 1, 'motivo', 'PC', ['ADMIN'])).rejects.toThrow(PedidoError);
    });
  });

  describe('cambiarPreparacionService', () => {
    it('cambia el estado de preparación a Listo', async () => {
      vi.spyOn(pedidosRepo, 'cambiarPreparacion').mockResolvedValue(['Gaseosa']);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      await cambiarPreparacionService(1, 'L', 1, 'user1', 'PC-01');
      expect(pedidosRepo.cambiarPreparacion).toHaveBeenCalledWith(1, 'L', 1, 'user1', 'PC-01');
      expect(pedidosRepo.auditar).toHaveBeenCalledWith(1, 'DESCUENTO_STOCK', 1, 'Stock descontado: Gaseosa');
    });

    it('no marca como listo si el inventario no tiene stock suficiente', async () => {
      vi.spyOn(pedidosRepo, 'cambiarPreparacion').mockRejectedValue(new PedidoError('STOCK_INSUFICIENTE'));
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      await expect(cambiarPreparacionService(1, 'L', 1, 'user1', 'PC-01'))
        .rejects.toMatchObject({ code: 'STOCK_INSUFICIENTE' });
      expect(pedidosRepo.auditar).not.toHaveBeenCalled();
    });
  });

  describe('recalcularService', () => {
    it('recalcula un pedido existente', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'recalcularPedido').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      const result = await recalcularService(1, ['ADMIN']);
      expect(result).toEqual(mockPedido);
    });

    it('lanza NOT_FOUND si el pedido no existe', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(null);
      await expect(recalcularService(999, [])).rejects.toThrow(PedidoError);
    });
  });

  describe('pedirCuentaStaffService', () => {
    it('pide la cuenta correctamente', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue(mockPedido);
      vi.spyOn(pedidosRepo, 'obtenerEstadoMesa').mockResolvedValue({ descripcion: 'LIBRE' });
      vi.spyOn(pedidosRepo, 'idEstadoMesaPorNombre').mockResolvedValue(10);
      vi.spyOn(pedidosRepo, 'pedirCuentaMesa').mockResolvedValue(undefined);
      vi.spyOn(pedidosRepo, 'auditar').mockResolvedValue(undefined);
      const result = await pedirCuentaStaffService(1, 1, 'user1', 'PC-01', ['ADMIN']);
      expect(result.ok).toBe(true);
      expect(result.pedidoId).toBe(1);
    });

    it('lanza VALIDATION_ERROR si el pedido no tiene mesa', async () => {
      vi.spyOn(pedidosRepo, 'obtenerPedido').mockResolvedValue({ ...mockPedido, mesaId: null });
      await expect(
        pedirCuentaStaffService(1, 1, 'user1', 'PC', ['ADMIN']),
      ).rejects.toThrow(PedidoError);
    });
  });

  describe('entregasPendientesMozoService', () => {
    it('filtra pedidos con entregas pendientes', async () => {
      const pedidosConDetalle = [{
        ...mockPedido, mesaId: 1,
        detalles: [{
          id: 1, estadoRegistro: 'A', estadoPreparacion: 'L', fechaEntregaMozo: null,
          productoId: 1, producto: 'Plato', cantidad: 1, precioUnitario: 10,
          descuento: 0, subTotal: 10, notaCocina: null, esCortesia: 'N',
          fechaSolicitud: '', fechaAtencion: null, clienteId: null,
        }],
      }];
      vi.spyOn(pedidosRepo, 'listarPedidosCocina').mockResolvedValue(pedidosConDetalle);
      const result = await entregasPendientesMozoService();
      expect(result.length).toBe(1);
    });
  });
});
