import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { LoginResponse } from '../models/auth.js';
import { ClaveError, LoginError } from '../models/auth.js';
import { logger } from '../loggers/index.js';
import {
  leerEstadoUsuario,
  leerEstadoSesion,
  rpcCambiarClave,
  rpcCompletarCambioClaveTemporal,
  rpcLogin,
  rpcPermisos,
  sincronizarClaveAuthPersonal,
} from '../repositories/auth-repository.js';
import type { ClaveInput, LoginInput } from '../schemas/auth.js';

const RUTA_POR_TIPO: Record<string, string> = {
  ADMINISTRADOR: '/admin',
  SUPERVISOR: '/admin',
  CAJERO: '/admin/caja',
  MOZO: '/admin/mozo',
  COCINA: '/admin/cocina',
  DELIVERY: '/repartidor/mis-entregas',
  ALMACENERO: '/admin/inventario',
  ALMACEN: '/admin/inventario',
};

/** Jerarquía para multi-rol: mayor privilegio manda (login.md). */
const ORDEN_TIPO = [
  'ADMINISTRADOR',
  'SUPERVISOR',
  'CAJERO',
  'MOZO',
  'COCINA',
  'DELIVERY',
  'ALMACENERO',
  'ALMACEN',
];

function normalizarTipo(tipo: string | null | undefined): string {
  const normalizado = (tipo ?? '').trim().toUpperCase();
  return normalizado === 'REPARTIDOR' ? 'DELIVERY' : normalizado;
}

function rutaInicial(tipo: string): string {
  const normalized = normalizarTipo(tipo);
  if (RUTA_POR_TIPO[normalized]) {
    return RUTA_POR_TIPO[normalized] as string;
  }
  return '/admin';
}

export function tipoPrincipal(tipos: string[]): string {
  const tiposNormalizados = new Set(tipos.map(normalizarTipo));
  for (const t of ORDEN_TIPO) {
    if (tiposNormalizados.has(t)) {
      return t;
    }
  }
  return normalizarTipo(tipos[0]) || 'MOZO';
}

export async function loginService(input: LoginInput): Promise<LoginResponse> {
  const fn = await rpcLogin(input.logeo, input.clave);

  if (!fn.ok || !fn.id_usuario || !fn.logeo) {
    const mensaje = (fn.mensaje ?? '').toLowerCase();
    if (mensaje.includes('bloqueado')) {
      throw new LoginError('BLOQUEADO');
    }
    if (mensaje.includes('inexistente')) {
      const estado = await leerEstadoUsuario(input.logeo);
      if (estado.existe && (estado.bloqueado || estado.inactivo)) {
        throw new LoginError(estado.inactivo && !estado.bloqueado ? 'INACTIVO' : 'BLOQUEADO');
      }
      throw new LoginError('CREDENCIALES_INVALIDAS');
    }
    throw new LoginError('CREDENCIALES_INVALIDAS');
  }

  const permisos = await rpcPermisos(fn.id_usuario);
  const estadoSesion = await leerEstadoSesion(fn.id_usuario);
  if (
    !estadoSesion ||
    estadoSesion.estado !== 'A' ||
    estadoSesion.bloqueado !== 'N' ||
    estadoSesion.empleado?.estado !== 'A' ||
    (estadoSesion.empleado.f_cese !== null &&
      estadoSesion.empleado.f_cese <= new Date().toISOString().slice(0, 10))
  ) {
    throw new LoginError('INACTIVO');
  }
  const debeCambiarClave = estadoSesion.debeCambiarClave;
  const tipo = normalizarTipo(fn.tipo_usuario) || 'MOZO';
  const payload = {
    sub: fn.id_usuario,
    logeo: fn.logeo,
    tipo,
    roles: [tipo],
    permisos: permisos.map((p) => p.clave),
    authVersion: estadoSesion.authVersion,
    debeCambiarClave,
  };
  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: '12h' });

  return {
    token,
    usuario: {
      id: fn.id_usuario,
      logeo: fn.logeo,
      tipo,
      empleado: fn.empleado ?? '',
      cargo: fn.cargo ?? '',
    },
    roles: [tipo],
    permisos: permisos.map((p) => p.clave),
    rutaInicial: debeCambiarClave ? '/auth/cambiar-clave' : rutaInicial(tipo),
  };
}

export async function misPermisosService(idUsuario: number) {
  return rpcPermisos(idUsuario);
}

export async function cambiarClaveService(
  idUsuario: number,
  input: ClaveInput,
  actorLogeo: string,
  debeCambiarClave: boolean,
  reqId: string,
): Promise<void> {
  if (input.nueva.length < 8 || input.nueva.length > 100) {
    throw new ClaveError('VALIDATION_ERROR');
  }
  if (input.nueva === input.actual) {
    throw new ClaveError('VALIDATION_ERROR');
  }
  if (debeCambiarClave) {
    logger.info({ reqId, userId: idUsuario, stage: 'database_update', outcome: 'started' }, 'Password change stage');
    const databaseStartedAt = Date.now();
    const res = await rpcCompletarCambioClaveTemporal(idUsuario, input.actual, input.nueva, actorLogeo);
    logger.info({
      reqId,
      userId: idUsuario,
      stage: 'database_update',
      outcome: res.ok ? 'completed' : 'rejected',
      durationMs: Date.now() - databaseStartedAt,
    }, 'Password change stage');
    if (res.ok) {
      logger.info({ reqId, userId: idUsuario, stage: 'auth_sync', outcome: 'started' }, 'Password change stage');
      const authSyncStartedAt = Date.now();
      await sincronizarClaveAuthPersonal(idUsuario, input.nueva);
      logger.info({
        reqId,
        userId: idUsuario,
        stage: 'auth_sync',
        outcome: 'completed',
        durationMs: Date.now() - authSyncStartedAt,
      }, 'Password change stage');
      return;
    }
    const msg = (res.mensaje ?? '').toLowerCase();
    if (msg.includes('incorrecta')) throw new ClaveError('ACTUAL_INCORRECTA');
    if (msg.includes('bloqueado')) throw new ClaveError('BLOQUEADO');
    throw new ClaveError('INACTIVO');
  }
  logger.info({ reqId, userId: idUsuario, stage: 'database_update', outcome: 'started' }, 'Password change stage');
  const databaseStartedAt = Date.now();
  const res = await rpcCambiarClave(idUsuario, input.actual, input.nueva);
  logger.info({
    reqId,
    userId: idUsuario,
    stage: 'database_update',
    outcome: res.ok ? 'completed' : 'rejected',
    durationMs: Date.now() - databaseStartedAt,
  }, 'Password change stage');
  if (res.ok) {
    logger.info({ reqId, userId: idUsuario, stage: 'auth_sync', outcome: 'started' }, 'Password change stage');
    const authSyncStartedAt = Date.now();
    await sincronizarClaveAuthPersonal(idUsuario, input.nueva);
    logger.info({
      reqId,
      userId: idUsuario,
      stage: 'auth_sync',
      outcome: 'completed',
      durationMs: Date.now() - authSyncStartedAt,
    }, 'Password change stage');
    return;
  }
  const msg = (res.mensaje ?? '').toLowerCase();
  if (msg.includes('incorrecta')) {
    throw new ClaveError('ACTUAL_INCORRECTA');
  }
  if (msg.includes('bloqueado')) {
    throw new ClaveError('BLOQUEADO');
  }
  throw new ClaveError('INACTIVO');
}
