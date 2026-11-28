import { describe, expect, it } from 'vitest';
import { redactarBodySolicitud } from './pino-http.js';

describe('redactarBodySolicitud', () => {
  it('redacts sensitive values without adding fields absent from the request', () => {
    expect(redactarBodySolicitud({
      nombre: 'MOZO',
      password: 'secret',
    })).toEqual({
      nombre: 'MOZO',
      password: '[REDACTED]',
    });
  });

  it('preserves non-object request bodies', () => {
    expect(redactarBodySolicitud(undefined)).toBeUndefined();
    expect(redactarBodySolicitud(['secret'])).toEqual(['secret']);
  });
});
