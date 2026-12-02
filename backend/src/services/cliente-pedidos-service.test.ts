import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  agregarDetalleDeCliente: vi.fn(),
  agregarComboDeCliente: vi.fn(),
  agregarTandaClienteAtomica: vi.fn(),
  auditar: vi.fn(),
  obtenerPedido: vi.fn(),
  abrirComandaReservaCliente: vi.fn(),
  abrirOUnirseComandaQR: vi.fn(),
  unirseComandaReservaQr: vi.fn(),
  elegirCanalReservaClientePorMesa: vi.fn(),
  elegirCanalReservaCliente: vi.fn(),
  recalcularPedido: vi.fn(),
  comprobantesClienteService: vi.fn(),
  listarComprobantesMesaClienteService: vi.fn(),
  clienteTieneCuentaVentaService: vi.fn(),
  getComprobanteService: vi.fn(),
  pedidosAbiertosPorMesa: vi.fn(),
  obtenerEstadoMesa: vi.fn(),
  clienteParticipa: vi.fn(),
  presenciaParticipante: vi.fn(),
  participanteTieneConsumo: vi.fn(),
  pedirCuentaParticipante: vi.fn(),
  retirarParticipanteMesa: vi.fn(),
  finalizarPedidoParticipante: vi.fn(),
  hayCajaAbiertaService: vi.fn(),
  registrarParticipanteMesa: vi.fn(),
  listarParticipantesPedido: vi.fn(),
  actualizarModoPagoMesa: vi.fn(),
  distribuirConsumoPedido: vi.fn(),
}));

vi.mock('../repositories/pedidos-repository.js', () => ({
  agregarDetalleDeCliente: mocks.agregarDetalleDeCliente,
  agregarComboDeCliente: mocks.agregarComboDeCliente,
  agregarTandaClienteAtomica: mocks.agregarTandaClienteAtomica,
  auditar: mocks.auditar,
  obtenerPedido: mocks.obtenerPedido,
  abrirComandaReservaCliente: mocks.abrirComandaReservaCliente,
  abrirOUnirseComandaQR: mocks.abrirOUnirseComandaQR,
  unirseComandaReservaQr: mocks.unirseComandaReservaQr,
  pedidosAbiertosPorMesa: mocks.pedidosAbiertosPorMesa,
  elegirCanalReservaClientePorMesa: mocks.elegirCanalReservaClientePorMesa,
  elegirCanalReservaCliente: mocks.elegirCanalReservaCliente,
  obtenerAtencionReservaCliente: vi.fn(),
  recalcularPedido: mocks.recalcularPedido,
  obtenerEstadoMesa: mocks.obtenerEstadoMesa,
  clienteParticipa: mocks.clienteParticipa,
  presenciaParticipante: mocks.presenciaParticipante,
  participanteTieneConsumo: mocks.participanteTieneConsumo,
  pedirCuentaParticipante: mocks.pedirCuentaParticipante,
  retirarParticipanteMesa: mocks.retirarParticipanteMesa,
  finalizarPedidoParticipante: mocks.finalizarPedidoParticipante,
  saldoParticipante: vi.fn(),
  registrarParticipanteMesa: mocks.registrarParticipanteMesa,
  listarParticipantesPedido: mocks.listarParticipantesPedido,
  configurarModoPagoMesa: vi.fn(),
  actualizarModoPagoMesa: mocks.actualizarModoPagoMesa,
}));

vi.mock('../utils/pedido-consumo.js', () => ({
  distribuirConsumoPedido: mocks.distribuirConsumoPedido,
}));

vi.mock('./caja-service.js', () => ({
  listarComprobantesMesaClienteService: mocks.listarComprobantesMesaClienteService,
  clienteTieneCuentaVentaService: mocks.clienteTieneCuentaVentaService,
  getComprobanteService: mocks.getComprobanteService,
  comprobantesClienteService: mocks.comprobantesClienteService,
  hayCajaAbiertaService: mocks.hayCajaAbiertaService,
}));

import {
  abrirClienteService,
  abrirPedidoComboTandaService,
  abrirPedidoTandaService,
  comprobanteMesaClienteService,
  comandaActivaClienteService,
  detalleClienteService,
  elegirAtencionClienteService,
  getClienteComprobanteService,
  historialComprasClienteService,
  pedirCuentaClienteService,
  finalizarPedidoClienteService,
  retirarseMesaClienteService,
  unirseComandaReservaQrService,
} from './cliente-pedidos-service.js';
import type { Pedido } from '../models/pedido.js';

const pedidoAbierto: Pedido = {
  id: 45,
  numero: 'P-45',
  clienteId: 20,
  mesaId: 3,
  mesaNumero: '03',
  tipoId: 1,
  tipo: 'LOCAL',
  canalOrigen: 'QR',
  modoPagoMesa: 'CUENTA_UNICA',
  estadoId: 1,
  estado: 'ABIERTO',
  usuarioId: 1,
  empleadoId: null,
  fecha: '2026-11-19T10:00:00Z',
  fechaCierre: null,
  comensales: 1,
  subtotal: 0,
  descuento: 0,
  servicio: 0,
  igv: 0,
  total: 0,
  facturado: 'N',
  anulado: 'N',
  motivoAnulacion: null,
  observacion: null,
  estadoRegistro: 'A',
};

describe('abrirClienteService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates or resumes the reservation order and registers QR presence on menu entry', async () => {
    mocks.abrirComandaReservaCliente.mockResolvedValue({
      id: pedidoAbierto.id,
      numero: pedidoAbierto.numero,
      esNuevo: true,
    });
    mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);

    await expect(abrirClienteService({
      tipo: 1,
      mesa: 3,
      reservaId: 8,
      comensales: 1,
      obs: '',
      nombresCuentas: [],
    }, 20)).resolves.toEqual(pedidoAbierto);

    expect(mocks.abrirComandaReservaCliente).toHaveBeenCalledWith({
      tipo: 1,
      usuario: 1,
      reserva: 8,
      cliente: 20,
      obs: '',
    });
    expect(mocks.registrarParticipanteMesa).toHaveBeenCalledWith(pedidoAbierto.id, 20);
    expect(mocks.abrirOUnirseComandaQR).not.toHaveBeenCalled();
  });
});

describe('abrirPedidoComboTandaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('abre o une la comanda y agrega el combo mediante la RPC', async () => {
    mocks.abrirOUnirseComandaQR.mockResolvedValue({
      id: 45,
      numero: 'P-45',
      esNuevo: true,
    });
    mocks.agregarComboDeCliente.mockResolvedValue({
      pedidoComboId: 8,
      totalCombo: 89.9,
      mesaId: 3,
    });
    mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);

    await expect(abrirPedidoComboTandaService({
      mesa: 3,
      combo: 12,
      cantidad: 2,
      nota: 'Para compartir',
    }, 20)).resolves.toMatchObject({
      pedidoComboId: 8,
      totalCombo: 89.9,
      pedido: { id: 45 },
    });

    expect(mocks.abrirOUnirseComandaQR).toHaveBeenCalledWith({
      tipo: 1,
      usuario: 1,
      mesa: 3,
      cliente: 20,
      comensales: 1,
      obs: '',
    });
    expect(mocks.agregarComboDeCliente).toHaveBeenCalledWith(
      45,
      20,
      12,
      2,
      'Para compartir',
    );
  });
});

describe('abrirPedidoTandaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('retirarseMesaClienteService', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('retira al participante de la comanda activa y audita la salida', async () => {
      mocks.pedidosAbiertosPorMesa.mockResolvedValue([{ id: 45 }]);
      mocks.clienteParticipa.mockResolvedValue(true);
      mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);
      mocks.retirarParticipanteMesa.mockResolvedValue(undefined);

      await expect(retirarseMesaClienteService(3, 20)).resolves.toEqual({
        ok: true,
        pedidoId: 45,
        participanteRetirado: true,
      });

      expect(mocks.retirarParticipanteMesa).toHaveBeenCalledWith(45, 20);
      expect(mocks.auditar).toHaveBeenCalledWith(
        1,
        'RETIRAR_PARTICIPANTE_MESA',
        45,
        'Mesa 3, participante 20 se retiró sin consumo',
      );
    });

    it('no intenta retirar si ya no existe una comanda activa', async () => {
      mocks.pedidosAbiertosPorMesa.mockResolvedValue([]);

      await expect(retirarseMesaClienteService(3, 20)).rejects.toMatchObject({
        code: 'NO_COMANDA_ACTIVA',
      });
      expect(mocks.retirarParticipanteMesa).not.toHaveBeenCalled();
    });
  });

  describe('elegirAtencionClienteService', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('uses the reservation-specific lookup when the QR flow provides a reservation ID', async () => {
      mocks.elegirCanalReservaCliente.mockResolvedValue({ reservaId: 8, mesaId: 3 });

      await expect(elegirAtencionClienteService({
        reservaId: 8,
        mesaId: 3,
        canal: 'QR',
      }, 20)).resolves.toEqual({ reservaId: 8, canal: 'QR' });

      expect(mocks.elegirCanalReservaCliente).toHaveBeenCalledWith(8, 3, 20, 'QR');
      expect(mocks.elegirCanalReservaClientePorMesa).not.toHaveBeenCalled();
    });

    it('keeps the normal QR flow on the mesa lookup when no reservation ID is provided', async () => {
      mocks.elegirCanalReservaClientePorMesa.mockResolvedValue(null);

      await expect(elegirAtencionClienteService({
        mesaId: 3,
        canal: 'QR',
      }, 20)).resolves.toEqual({ reservaId: null, canal: 'QR' });

      expect(mocks.elegirCanalReservaClientePorMesa).toHaveBeenCalledWith(3, 20, 'QR');
      expect(mocks.elegirCanalReservaCliente).not.toHaveBeenCalled();
    });
  });

  describe('historialComprasClienteService', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    describe('getClienteComprobanteService', () => {
      beforeEach(() => {
        vi.clearAllMocks();
      });

      it('permite al comprador consultar el comprobante', async () => {
        const comprobante = { venta: { id_cliente: 42 } };
        mocks.getComprobanteService.mockResolvedValue(comprobante);

        await expect(getClienteComprobanteService(31, 42)).resolves.toEqual(comprobante);
        expect(mocks.clienteTieneCuentaVentaService).not.toHaveBeenCalled();
      });

      it('permite consultar el comprobante vinculado a la cuenta individual del cliente', async () => {
        const comprobante = { venta: { id_cliente: 8 } };
        mocks.getComprobanteService.mockResolvedValue(comprobante);
        mocks.clienteTieneCuentaVentaService.mockResolvedValue(true);

        await expect(getClienteComprobanteService(31, 42)).resolves.toEqual(comprobante);
        expect(mocks.clienteTieneCuentaVentaService).toHaveBeenCalledWith(31, 42);
      });

      it('rechaza el comprobante si el cliente no es comprador ni titular de la cuenta', async () => {
        mocks.getComprobanteService.mockResolvedValue({ venta: { id_cliente: 8 } });
        mocks.clienteTieneCuentaVentaService.mockResolvedValue(false);

        await expect(getClienteComprobanteService(31, 42)).rejects.toMatchObject({
          code: 'NO_PARTICIPANTE',
        });
      });
    });

    describe('comprobanteMesaClienteService', () => {
      beforeEach(() => {
        vi.clearAllMocks();
      });

      it('no busca comprobantes por mesa si la visita no tiene pedido asociado', async () => {
        await expect(comprobanteMesaClienteService(42, 3)).resolves.toBeNull();
        expect(mocks.listarComprobantesMesaClienteService).not.toHaveBeenCalled();
      });

      it('autoriza al participante y devuelve todas sus boletas emitidas en el pedido', async () => {
        const comprobantes = [
          { idVenta: 32, total: 12, fecha: '2026-11-29T20:00:00Z', tipoDocumento: '03', serie: 'B001', numero: '32', anulada: false },
          { idVenta: 31, total: 33.5, fecha: '2026-11-29T19:00:00Z', tipoDocumento: '03', serie: 'B001', numero: '31', anulada: false },
        ];
        mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);
        mocks.clienteParticipa.mockResolvedValue(true);
        mocks.listarComprobantesMesaClienteService.mockResolvedValue(comprobantes);

        await expect(comprobanteMesaClienteService(42, 3, 45)).resolves.toEqual({
          idVenta: 32,
          total: 12,
          comprobantes,
        });

        expect(mocks.obtenerPedido).toHaveBeenCalledWith(45);
        expect(mocks.clienteParticipa).toHaveBeenCalledWith(45, 42);
        expect(mocks.listarComprobantesMesaClienteService).toHaveBeenCalledWith(42, 45);
      });

      it('no busca la venta si el cliente no participa en el pedido', async () => {
        mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);
        mocks.clienteParticipa.mockResolvedValue(false);

        await expect(comprobanteMesaClienteService(42, 3, 45)).rejects.toMatchObject({
          code: 'NO_PARTICIPANTE',
        });
        expect(mocks.listarComprobantesMesaClienteService).not.toHaveBeenCalled();
      });
    });

    it('joins a reservation order using the authenticated customer ID', async () => {
      mocks.unirseComandaReservaQr.mockResolvedValue({ reservaId: 8, pedidoId: 45 });

      await expect(unirseComandaReservaQrService(3, 20)).resolves.toEqual({
        reservaId: 8,
        pedidoId: 45,
      });
      expect(mocks.unirseComandaReservaQr).toHaveBeenCalledWith(3, 20);
    });

    it('consulta solo las compras del cliente y respeta la paginación', async () => {
      const pagina = { data: [], total: 0, offset: 20, limit: 20 };
      mocks.comprobantesClienteService.mockResolvedValue(pagina);

      await expect(historialComprasClienteService(42, 20, 20)).resolves.toEqual(pagina);
      expect(mocks.comprobantesClienteService).toHaveBeenCalledWith(42, 20, 20);
    });
  });

  it('adds a new batch to an existing open reservation order', async () => {
    mocks.agregarTandaClienteAtomica.mockResolvedValue({
      id: pedidoAbierto.id,
      numero: pedidoAbierto.numero,
    });
    mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);

    await abrirPedidoTandaService({
      reservaId: 8,
      detalles: [{ producto: 1, cantidad: 2, nota: '', descuento: 0 }],
    }, 20);

    expect(mocks.agregarTandaClienteAtomica).toHaveBeenCalledWith({
      mesa: null,
      reserva: 8,
      cliente: 20,
      usuario: 1,
      comensales: 1,
      obs: '',
      detalles: [{ producto: 1, cantidad: 2, nota: '', descuento: 0 }],
      combos: [],
    });
  });

  it('adds products and combos in one atomic operation for a regular QR order', async () => {
    mocks.agregarTandaClienteAtomica.mockResolvedValue({
      id: pedidoAbierto.id,
      numero: pedidoAbierto.numero,
    });
    mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);

    await abrirPedidoTandaService({
      mesa: 3,
      detalles: [{ producto: 2, cantidad: 1, nota: 'sin cebolla' }],
      combos: [{ combo: 7, cantidad: 2, nota: 'sin picante' }],
    }, 20);

    expect(mocks.agregarTandaClienteAtomica).toHaveBeenCalledWith({
      mesa: 3,
      reserva: null,
      cliente: 20,
      usuario: 1,
      comensales: 1,
      obs: '',
      detalles: [{ producto: 2, cantidad: 1, nota: 'sin cebolla', descuento: 0 }],
      combos: [{ combo: 7, cantidad: 2, nota: 'sin picante' }],
    });
  });

  it('does not append a batch to a paid reservation order', async () => {
    mocks.agregarTandaClienteAtomica.mockRejectedValue(
      Object.assign(new Error('PEDIDO_FACTURADO'), { code: 'PEDIDO_FACTURADO' }),
    );

    await expect(abrirPedidoTandaService({
      reservaId: 8,
      detalles: [{ producto: 1, cantidad: 2 }],
    }, 20)).rejects.toMatchObject({ code: 'PEDIDO_FACTURADO' });

    expect(mocks.obtenerPedido).not.toHaveBeenCalled();
  });
});

describe('pedirCuentaClienteService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('detalleClienteService', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('returns the mesa status so the client can distinguish a ready order from a requested bill', async () => {
      mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);
      mocks.obtenerEstadoMesa.mockResolvedValue({ id: 2, descripcion: 'OCUPADA' });

      await expect(detalleClienteService(pedidoAbierto.id, 20))
        .resolves.toMatchObject({ mesaEstado: 'OCUPADA' });

      expect(mocks.obtenerEstadoMesa).toHaveBeenCalledWith(pedidoAbierto.mesaId);
    });

    it('returns only the authenticated participant’s own dishes and total', async () => {
      mocks.obtenerPedido.mockResolvedValue({
        ...pedidoAbierto,
        total: 40,
        detalles: [
          { id: 1, clienteId: 20, pedidoComboId: null, subTotal: 12, estadoRegistro: 'A', estadoPreparacion: 'L' },
          { id: 2, clienteId: 21, pedidoComboId: null, subTotal: 28, estadoRegistro: 'A', estadoPreparacion: 'P' },
        ],
        combos: [
          { id: 5, clienteId: 20, subTotal: 6 },
          { id: 6, clienteId: 21, subTotal: 9 },
        ],
      });
      mocks.clienteParticipa.mockResolvedValue(true);
      mocks.obtenerEstadoMesa.mockResolvedValue({ id: 2, descripcion: 'OCUPADA' });

      await expect(detalleClienteService(pedidoAbierto.id, 21)).resolves.toMatchObject({
        total: 37,
        detalles: [{ id: 2 }],
        combos: [{ id: 6 }],
        estadoComandaDerivado: 'ABIERTO',
      });
    });

    it('marks the order served only when every active dish is ready', async () => {
      mocks.obtenerPedido.mockResolvedValue({
        ...pedidoAbierto,
        detalles: [
          { id: 1, estadoRegistro: 'A', estadoPreparacion: 'L' },
          { id: 2, estadoRegistro: 'A', estadoPreparacion: 'L' },
        ],
      });
      mocks.obtenerEstadoMesa.mockResolvedValue({ id: 2, descripcion: 'OCUPADA' });

      await expect(detalleClienteService(pedidoAbierto.id, 20))
        .resolves.toMatchObject({ estadoComandaDerivado: 'SERVIDO' });

      mocks.obtenerPedido.mockResolvedValue({
        ...pedidoAbierto,
        detalles: [
          { id: 1, estadoRegistro: 'A', estadoPreparacion: 'L' },
          { id: 2, estadoRegistro: 'A', estadoPreparacion: 'P' },
        ],
      });

      await expect(detalleClienteService(pedidoAbierto.id, 20))
        .resolves.toMatchObject({ estadoComandaDerivado: 'EN PREPARACION' });
    });
  });

  it('keeps individual accounts enabled after the first customer requests their bill', async () => {
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue({
      ...pedidoAbierto,
      modoPagoMesa: 'POR_CONSUMO',
    });
    mocks.obtenerEstadoMesa.mockResolvedValue({ id: 2, descripcion: 'OCUPADA' });
    mocks.clienteParticipa.mockResolvedValue(true);
    mocks.registrarParticipanteMesa.mockResolvedValue({ esOrganizador: true });
    mocks.listarParticipantesPedido.mockResolvedValue([
      { clienteId: 20, nombre: 'Cliente 20', esOrganizador: true },
    ]);
    mocks.distribuirConsumoPedido.mockReturnValue([]);

    await expect(comandaActivaClienteService(3, 20)).resolves.toMatchObject({
      modoPagoMesa: 'POR_CONSUMO',
    });

    expect(mocks.actualizarModoPagoMesa).not.toHaveBeenCalled();
  });

  it('does not rejoin a participant who has already left the QR table', async () => {
    const participanteRetirado = {
      clienteId: 20,
      nombre: 'Cliente 20',
      esOrganizador: true,
      presente: false,
    };
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue({
      ...pedidoAbierto,
      modoPagoMesa: 'POR_CONSUMO',
    });
    mocks.obtenerEstadoMesa.mockResolvedValue({ id: 2, descripcion: 'OCUPADA' });
    mocks.listarParticipantesPedido.mockResolvedValue([participanteRetirado]);
    mocks.distribuirConsumoPedido.mockReturnValue([
      { ...participanteRetirado, consumoEstimado: 0 },
    ]);

    await expect(comandaActivaClienteService(3, 20)).resolves.toMatchObject({
      participantes: [{ clienteId: 20, presente: false }],
    });

    expect(mocks.registrarParticipanteMesa).not.toHaveBeenCalled();
  });

  it('requests only this participant’s bill even while another participant has a pending dish', async () => {
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue({
      ...pedidoAbierto,
      detalles: [
        { id: 1, clienteId: 20, estadoRegistro: 'A', estadoPreparacion: 'L' },
        { id: 2, clienteId: 21, estadoRegistro: 'A', estadoPreparacion: 'P' },
      ],
    });
    mocks.clienteParticipa.mockResolvedValue(true);
    mocks.hayCajaAbiertaService.mockResolvedValue(true);

    await expect(pedirCuentaClienteService(3, 21)).resolves.toEqual({
      ok: true,
      pedidoId: pedidoAbierto.id,
      estado: 'POR COBRAR',
    });

    expect(mocks.pedirCuentaParticipante).toHaveBeenCalledWith(pedidoAbierto.id, 21);
    expect(mocks.obtenerEstadoMesa).not.toHaveBeenCalled();
  });

  it('blocks the bill request when no cash register is open', async () => {
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue({
      ...pedidoAbierto,
      detalles: [{ id: 1, estadoRegistro: 'A', estadoPreparacion: 'L' }],
    });
    mocks.hayCajaAbiertaService.mockResolvedValue(false);

    await expect(pedirCuentaClienteService(3, 20))
      .rejects.toMatchObject({ code: 'NO_CAJA_ABIERTA' });

    expect(mocks.pedirCuentaParticipante).not.toHaveBeenCalled();
  });

  it('allows the bill request when all active dishes are ready', async () => {
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue({
      ...pedidoAbierto,
      detalles: [
        { id: 1, estadoRegistro: 'A', estadoPreparacion: 'L' },
        { id: 2, estadoRegistro: 'I', estadoPreparacion: 'P' },
      ],
    });
    mocks.hayCajaAbiertaService.mockResolvedValue(true);

    await expect(pedirCuentaClienteService(3, 20)).resolves.toEqual({
      ok: true,
      pedidoId: pedidoAbierto.id,
      estado: 'POR COBRAR',
    });

    expect(mocks.pedirCuentaParticipante).toHaveBeenCalledWith(pedidoAbierto.id, 20);
  });

  it('lets a participant finish ordering without creating a payment request', async () => {
    mocks.pedidosAbiertosPorMesa.mockResolvedValue([pedidoAbierto]);
    mocks.obtenerPedido.mockResolvedValue(pedidoAbierto);
    mocks.clienteParticipa.mockResolvedValue(true);

    await expect(finalizarPedidoClienteService(3, 21)).resolves.toEqual({
      ok: true,
      pedidoId: pedidoAbierto.id,
      pedidoFinalizado: true,
    });

    expect(mocks.finalizarPedidoParticipante).toHaveBeenCalledWith(pedidoAbierto.id, 21);
    expect(mocks.pedirCuentaParticipante).not.toHaveBeenCalled();
  });
});
