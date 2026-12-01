import { API_URL } from '../../../lib/api-url';
import { leerToken } from '../../auth/login/auth-service';

export interface ComboComponenteInput {
  productoId: number;
  cantidad: number;
}

export interface Combo {
  id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  imagenUrl: string | null;
  nota: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  estado: 'A' | 'I';
  componentes: Array<{
    idProducto: number;
    producto: string;
    cantidad: number;
  }>;
}

export interface ComboInput {
  nombre: string;
  descripcion: string | null;
  precio: number;
  imagenUrl: string | null;
  nota: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  estado: 'A' | 'I';
  componentes: ComboComponenteInput[];
}

function headers() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${leerToken() ?? ''}`,
  };
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errorBody = body as {
      error?: string;
      details?: { formErrors?: string[]; fieldErrors?: Record<string, string[]> };
    };
    const validationMessages = [
      ...(errorBody.details?.formErrors ?? []),
      ...Object.values(errorBody.details?.fieldErrors ?? {}).flat(),
    ];
    throw new Error(validationMessages[0] ?? errorBody.error ?? 'COMBO_REQUEST_FAIL');
  }
  return body as T;
}

export function listarCombosAdmin() {
  return request<Combo[]>(`${API_URL}/admin/combos`, { headers: headers() });
}

export function guardarComboAdmin(input: ComboInput, id?: number) {
  return request<Combo>(`${API_URL}/admin/combos${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: headers(),
    body: JSON.stringify(input),
  });
}

export function cambiarEstadoComboAdmin(id: number, estado: 'A' | 'I') {
  return request<{ ok: boolean }>(`${API_URL}/admin/combos/${id}/estado`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ estado }),
  });
}
