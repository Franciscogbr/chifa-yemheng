import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
  order: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  supabase: { from: mocks.from },
}));

import { listarEmpleadosSinUsuario } from './seguridad-repository.js';

describe('listarEmpleadosSinUsuario', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('only queries active employees without an associated user', async () => {
    const query = {
      select: mocks.select,
      eq: mocks.eq,
      is: mocks.is,
      order: mocks.order,
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({
          data: [{
            id_empleado: 12,
            persona: { nombre: 'Ana', ap_paterno: 'Flores' },
          }],
          error: null,
        }).then(resolve, reject),
    };
    mocks.from.mockReturnValue(query);
    mocks.select.mockReturnValue(query);
    mocks.eq.mockReturnValue(query);
    mocks.is.mockReturnValue(query);
    mocks.order.mockReturnValue(query);

    await expect(listarEmpleadosSinUsuario()).resolves.toEqual([{
      id: 12,
      nombres: 'Ana',
      apPaterno: 'Flores',
      estado: 'A',
    }]);

    expect(mocks.from).toHaveBeenCalledWith('empleado');
    expect(mocks.select).toHaveBeenCalledWith(
      'id_empleado, persona(nombre, ap_paterno), usuario:usuario!fk_usuario_empleado(id_usuario)',
    );
    expect(mocks.eq).toHaveBeenCalledWith('estado', 'A');
    expect(mocks.is).toHaveBeenCalledWith('usuario', null);
  });
});
