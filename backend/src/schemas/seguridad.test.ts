import { describe, expect, it } from 'vitest';
import { usuarioMotivoSchema, usuarioUpdateSchema } from './seguridad.js';

describe('esquemas de acciones de usuarios', () => {
  it('permite editar tipo y estado sin cambiar empleado ni clave', () => {
    expect(usuarioUpdateSchema.safeParse({
      tipo: 'MOZO',
      estado: 'A',
      motivo: 'Ajuste autorizado de acceso',
    }).success).toBe(true);
  });

  it.each(['empleadoId', 'clave'])('rechaza %s en la edición de usuario', (campo) => {
    const body = {
      tipo: 'MOZO',
      motivo: 'Ajuste autorizado de acceso',
      [campo]: campo === 'empleadoId' ? 23 : 'ClaveTemporal123',
    };
    expect(usuarioUpdateSchema.safeParse(body).success).toBe(false);
  });

  it('exige un motivo de al menos ocho caracteres para acciones de seguridad', () => {
    expect(usuarioMotivoSchema.safeParse({ motivo: 'corto' }).success).toBe(false);
    expect(usuarioMotivoSchema.safeParse({ motivo: 'Bloqueo solicitado' }).success).toBe(true);
  });
});
