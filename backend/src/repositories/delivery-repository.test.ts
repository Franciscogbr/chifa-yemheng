import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import {
  asignarRepartidor,
  listarDelivery,
  listarRepartidoresDisponibles,
  listarTarifasDistrito,
} from './delivery-repository.js';

function crearConsulta(result: { data: unknown; error: null; count?: number }) {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'order', 'range', 'eq', 'in', 'neq', 'ilike']) {
    query[method] = vi.fn(() => query);
  }
  query['maybeSingle'] = vi.fn(() => Promise.resolve(result));
  query['then'] = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return query as {
    select: ReturnType<typeof vi.fn>;
    order: ReturnType<typeof vi.fn>;
    range: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    in: ReturnType<typeof vi.fn>;
    neq: ReturnType<typeof vi.fn>;
    ilike: ReturnType<typeof vi.fn>;
    maybeSingle: ReturnType<typeof vi.fn>;
  };
}

beforeEach(() => {
  mocks.from.mockReset();
  mocks.rpc.mockReset();
});

describe('listarDelivery readiness', () => {
  it('solo marca listo cuando cada plato activo está listo', async () => {
    const deliveryQuery = crearConsulta({
      data: [21, 22, 23].map((id) => ({
        id_pedidodelivery: id,
        id_pedido: id + 100,
        id_distrito: null,
        distrito: null,
        direccion_entrega: 'Dirección',
        referencia: null,
        telefono_contacto: '123456789',
        id_empleado: null,
        repartidor: null,
        costo_envio: 0,
        costo_envio_confirmado: true,
        situacion: 'P',
        estado_solicitud: 'A',
        feccre: '2026-11-24T12:00:00',
        f_salida: null,
        f_entrega: null,
        lat_cliente: null,
        lng_cliente: null,
        lat_repartidor: null,
        lng_repartidor: null,
        f_ubicacion: null,
        pedido: { total: 10 },
      })),
      error: null,
      count: 3,
    });
    const detallesQuery = crearConsulta({
      data: [
        { id_pedido: 121, estado_preparacion: 'L' },
        { id_pedido: 121, estado_preparacion: 'L' },
        { id_pedido: 122, estado_preparacion: 'L' },
        { id_pedido: 122, estado_preparacion: 'P' },
      ],
      error: null,
    });
    mocks.from.mockImplementation((table: string) => (
      table === 'pedido_delivery' ? deliveryQuery : detallesQuery
    ));

    const result = await listarDelivery({ page: 1, limit: 20 });

    expect(result.data.map((delivery) => delivery.platosListos)).toEqual([true, false, false]);
    expect(detallesQuery.neq).toHaveBeenCalledWith('estado_preparacion', 'A');
  });
});

describe('listarTarifasDistrito', () => {
  it('incluye todos los distritos activos, incluso los que tienen costo base cero', async () => {
    const tarifasQuery = crearConsulta({
      data: [
        'Ica',
        'La Tinguiña',
        'Los Aquijes',
        'Ocucaje',
        'Pachacútec',
        'Parcona',
        'Pueblo Nuevo',
        'Salas',
        'San José de Los Molinos',
        'San Juan Bautista',
        'Santiago',
        'Subtanjalla',
        'Tate',
        'Yauca del Rosario',
      ].map((distrito, index) => ({
        id_distrito: index + 1,
        d_distrito: distrito,
        costo_base: index === 0 ? 1 : 0,
        radio_km: 5,
        recargo_km: 1.5,
      })),
      error: null,
    });
    mocks.from.mockReturnValue(tarifasQuery);

    const tarifas = await listarTarifasDistrito();

    expect(mocks.from).toHaveBeenCalledWith('distrito');
    expect(tarifasQuery.eq).toHaveBeenCalledWith('estado', 'A');
    expect(tarifas).toHaveLength(14);
    expect(tarifas.find((tarifa) => tarifa.distrito === 'Santiago')).toMatchObject({
      costoBase: 0,
      radioKm: 5,
      recargoKm: 1.5,
    });
  });
});

describe('asignarRepartidor readiness', () => {
  it('rechaza el intento si la transacción indica que la cocina sigue pendiente', async () => {
    mocks.from.mockReturnValue(crearConsulta({
      data: { costo_envio_confirmado: true },
      error: null,
    }));
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'DELIVERY_DISHES_NOT_READY' },
    });

    await expect(asignarRepartidor(21, 8, 'admin')).rejects.toMatchObject({
      code: 'DISHES_NOT_READY',
    });
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });

});

describe('listarRepartidoresDisponibles', () => {
  it('excluye repartidores con entregas pendientes o en ruta', async () => {
    const cargoQuery = crearConsulta({ data: { id_cargo: 4 }, error: null });
    const empleadosQuery = crearConsulta({
      data: [
        { id_empleado: 8, persona: { nombre: 'Ana', ap_paterno: 'Rojas' } },
        { id_empleado: 9, persona: { nombre: 'Luis', ap_paterno: 'Díaz' } },
      ],
      error: null,
    });
    const asignacionesQuery = crearConsulta({ data: [{ id_empleado: 8 }], error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'cargo') return cargoQuery;
      if (table === 'empleado') return empleadosQuery;
      return asignacionesQuery;
    });

    await expect(listarRepartidoresDisponibles()).resolves.toEqual([
      { id: 9, nombre: 'Luis Díaz' },
    ]);
    expect(asignacionesQuery.in).toHaveBeenCalledWith('situacion', ['P', 'R']);
  });
});
