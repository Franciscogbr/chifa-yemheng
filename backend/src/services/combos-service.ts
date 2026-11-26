import type { ComboCreate } from '../schemas/combo.js';
import {
  cambiarEstadoCombo,
  desactivarCombosVencidos,
  guardarCombo,
  listarCombos,
  listarCombosActivos,
} from '../repositories/combos-repository.js';

export function listarCombosService() {
  return listarCombos();
}

export function listarCombosActivosService() {
  return listarCombosActivos();
}

export function guardarComboService(id: number | null, input: ComboCreate) {
  return guardarCombo(id, input);
}

export function cambiarEstadoComboService(id: number, estado: 'A' | 'I') {
  return cambiarEstadoCombo(id, estado);
}

export function desactivarCombosVencidosService() {
  return desactivarCombosVencidos();
}
