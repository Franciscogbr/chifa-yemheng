import type {
  PendienteRendicionItem,
  RendicionHistorialFiltros,
  RendicionHistorialPagina,
  RendicionRegistrarInput,
  RendicionResultado,
} from '../repositories/rendicion-repository.js';
import {
  listarPendientesRendicion,
  listarRepartidoresRendicion,
  listarRendiciones,
  registrarRendicion,
  validarRendicion,
  observarRendicion,
  marcarNoRendido,
  getRendicionPdf,
} from '../repositories/rendicion-repository.js';

export async function listarPendientesRendicionService(repartidorId: number): Promise<PendienteRendicionItem[]> {
  return listarPendientesRendicion(repartidorId);
}

export async function listarRepartidoresRendicionService(): Promise<Array<{ id: number; nombre: string }>> {
  return listarRepartidoresRendicion();
}

export async function listarRendicionesService(
  filtros: RendicionHistorialFiltros,
): Promise<RendicionHistorialPagina> {
  return listarRendiciones(filtros);
}

export async function registrarRendicionService(
  input: RendicionRegistrarInput,
  usuarioId: number,
  logeo: string,
  pc?: string,
): Promise<RendicionResultado> {
  return registrarRendicion(input, usuarioId, logeo, pc);
}

export async function validarRendicionService(
  id: number,
  usuarioId: number,
  logeo: string,
  pc?: string,
): Promise<void> {
  return validarRendicion(id, usuarioId, logeo, pc);
}

export async function observarRendicionService(
  id: number,
  motivo: string,
  logeo: string,
  pc?: string,
): Promise<void> {
  return observarRendicion(id, motivo, logeo, pc);
}

export async function marcarNoRendidoService(
  repartidorId: number,
  idsDelivery: number[],
  motivo: string | undefined,
  usuarioId: number,
  logeo: string,
  pc?: string,
): Promise<number> {
  return marcarNoRendido(repartidorId, idsDelivery, motivo, usuarioId, logeo, pc);
}

export async function getRendicionPdfService(id: number) {
  return getRendicionPdf(id);
}