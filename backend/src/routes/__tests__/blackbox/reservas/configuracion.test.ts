import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, authHeader, makeTestToken } from '../shared/helpers.js';

describe('Reservas - Configuración (caja negra)', () => {
  it('PUT /configuracion rechaza usuarios sin RES_REPROGRAMAR', async () => {
    const token = makeTestToken({ permisos: ['RES_VER'] });
    const res = await request(app)
      .put('/api/v1/reservas/configuracion')
      .set(authHeader(token))
      .send({ toleranciaLlegadaMinutos: 15 });

    expect([401, 403]).toContain(res.status);
    if (res.status === 403) expect(res.body.error).toBe('FORBIDDEN');
  });

  it('PUT /configuracion valida el cuerpo después del permiso', async () => {
    const token = makeTestToken({ permisos: ['RES_REPROGRAMAR'] });
    const res = await request(app)
      .put('/api/v1/reservas/configuracion')
      .set(authHeader(token))
      .send({ toleranciaLlegadaMinutos: 61 });

    expect([400, 401]).toContain(res.status);
    if (res.status === 400) expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});
