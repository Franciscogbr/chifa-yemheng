import pinoHttp from 'pino-http';
import { logger } from './index.js';
import { loggingConfig } from '../config/logging.js';

const CAMPOS_SENSIBLES = ['clave', 'password', 'token', 'authorization', 'actual', 'nueva'];

export function redactarBodySolicitud(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return body;
  }

  const bodySeguro = { ...body as Record<string, unknown> };
  for (const campo of CAMPOS_SENSIBLES) {
    if (Object.prototype.hasOwnProperty.call(bodySeguro, campo)) {
      bodySeguro[campo] = '[REDACTED]';
    }
  }
  return bodySeguro;
}

export const httpLogger = (pinoHttp as any)({
  logger,
  redactReqBody: ['clave', 'password', 'token', 'authorization', 'actual', 'nueva'],
  redactResBody: ['clave', 'password', 'token'],
  customLogLevel: (res: { statusCode: number }, err?: Error) => {
    if (res.statusCode >= 500 || err) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  customRequestId: (req: { headers: { 'x-request-id'?: string } }) => {
    const existing = req.headers['x-request-id'] as string;
    return existing ?? crypto.randomUUID();
  },
  serializers: {
    req: (req: any) => {
      const headers = req.headers || {};
      const body = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
        ? redactarBodySolicitud(req.body)
        : undefined;
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        headers: {
          'user-agent': headers['user-agent'],
          'content-type': headers['content-type'],
        },
        remoteAddress: req.socket?.remoteAddress,
        remotePort: req.socket?.remotePort,
        body,
        query: req.query,
        params: req.params,
      };
    },
    res: (res: any) => {
      let contentType;
      try {
        contentType = res.getHeaders?.()['content-type'];
      } catch {}
      return {
        statusCode: res.statusCode,
        headers: {
          'content-type': contentType,
        },
      };
    },
    err: (err: any) => ({
      type: err.type,
      message: err.message,
      stack: err.stack,
    }),
  },
  enabled: !loggingConfig.isTest,
});

export default httpLogger;
