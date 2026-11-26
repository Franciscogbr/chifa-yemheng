import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Producto } from '../types/db';

const IGV_RATE = 0.18;
const MESA_SESSION_KEY = 'chifa.cliente.mesa';
const RESERVA_SESSION_KEY = 'chifa.cliente.reserva';
const ITEMS_SESSION_KEY = 'chifa.cliente.items';
const COMBO_ITEMS_SESSION_KEY = 'chifa.cliente.combo-items';

export interface ComboCartItem {
  id: number;
  nombre: string;
  precio: number;
  cantidad: number;
  imagenUrl?: string | null;
  descripcion: string | null;
  componentes: Array<{ idProducto: number; producto: string; cantidad: number; nota: string | null }>;
}

export interface CartItem { producto: Producto; cantidad: number; nota: string; }
interface CartState {
  items: CartItem[];
  comboItems: ComboCartItem[];
  mesaId: string;
  reservaId: number | null;
  setMesaId: (v: string) => void;
  setReservaId: (v: number | null) => void;
  add: (p: Producto, cantidad?: number, nota?: string) => void;
  remove: (id: number) => void;
  setQty: (id: number, q: number) => void;
  setNota: (id: number, n: string) => void;
  clear: () => void;
  addCombo: (combo: Omit<ComboCartItem, 'cantidad'>, cantidad?: number) => void;
  actualizarImagenCombo: (id: number, imagenUrl: string | null) => void;
  removeCombo: (id: number) => void;
  setComboQty: (id: number, cantidad: number) => void;
  subtotal: number;
  igv: number;
  total: number;
  count: number;
}
const Ctx = createContext<CartState>({} as CartState);
export const useCart = () => useContext(Ctx);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = sessionStorage.getItem(ITEMS_SESSION_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [comboItems, setComboItems] = useState<ComboCartItem[]>(() => {
    try {
      const raw = sessionStorage.getItem(COMBO_ITEMS_SESSION_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [mesaId, setMesaIdState] = useState(() => sessionStorage.getItem(MESA_SESSION_KEY) ?? '');
  const [reservaId, setReservaIdState] = useState<number | null>(() => {
    const raw = sessionStorage.getItem(RESERVA_SESSION_KEY);
    const value = Number(raw);
    return raw && Number.isSafeInteger(value) && value > 0 ? value : null;
  });
  useEffect(() => {
    const limpiarSesion = () => {
      setItems([]);
      setMesaIdState('');
      setReservaIdState(null);
      sessionStorage.removeItem(MESA_SESSION_KEY);
      sessionStorage.removeItem(RESERVA_SESSION_KEY);
      sessionStorage.removeItem(ITEMS_SESSION_KEY);
      sessionStorage.removeItem(COMBO_ITEMS_SESSION_KEY);
      sessionStorage.removeItem('chifa.cliente.delivery-wizard');
      sessionStorage.removeItem('chifa.cliente.delivery-activo');
    };
    window.addEventListener('cliente:limpiar-sesion', limpiarSesion);
    return () => window.removeEventListener('cliente:limpiar-sesion', limpiarSesion);
  }, []);
  // Persistir items cada vez que cambien
  useEffect(() => {
    sessionStorage.setItem(ITEMS_SESSION_KEY, JSON.stringify(items));
  }, [items]);
  useEffect(() => {
    sessionStorage.setItem(COMBO_ITEMS_SESSION_KEY, JSON.stringify(comboItems));
  }, [comboItems]);
  const setMesaId = useCallback((value: string) => {
    const mesa = value.trim();
    setMesaIdState(mesa);
    setReservaIdState(null);
    sessionStorage.removeItem(RESERVA_SESSION_KEY);
    if (mesa) {
      sessionStorage.setItem(MESA_SESSION_KEY, mesa);
    } else {
      sessionStorage.removeItem(MESA_SESSION_KEY);
    }
  }, []);
  const setReservaId = useCallback((value: number | null) => {
    setReservaIdState(value);
    if (value == null) {
      sessionStorage.removeItem(RESERVA_SESSION_KEY);
    } else {
      sessionStorage.setItem(RESERVA_SESSION_KEY, String(value));
    }
  }, []);
  const add: CartState['add'] = useCallback((p, cantidad = 1, nota = '') => {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.producto.id_producto === p.id_producto);
      if (i >= 0) {
        const c = [...prev];
        c[i] = { ...c[i], cantidad: c[i].cantidad + cantidad, nota: nota || c[i].nota };
        return c;
      }
      return [...prev, { producto: p, cantidad, nota }];
    });
  }, []);
  const remove: CartState['remove'] = (id) => setItems((p) => p.filter((x) => x.producto.id_producto !== id));
  const setQty: CartState['setQty'] = (id, q) => {
    setItems((p) => {
      if (q <= 0) return p.filter((x) => x.producto.id_producto !== id);
      return p.map((x) => (x.producto.id_producto === id ? { ...x, cantidad: q } : x));
    });
  };
  const setNota: CartState['setNota'] = (id, n) => {
    setItems((p) => p.map((x) => (x.producto.id_producto === id ? { ...x, nota: n } : x)));
  };
  const clear = useCallback(() => {
    setItems([]);
    setComboItems([]);
    setReservaIdState(null);
    sessionStorage.removeItem(RESERVA_SESSION_KEY);
    sessionStorage.removeItem(ITEMS_SESSION_KEY);
    sessionStorage.removeItem(COMBO_ITEMS_SESSION_KEY);
  }, []);
  const addCombo: CartState['addCombo'] = useCallback((combo, cantidad = 1) => {
    setComboItems((prev) => {
      const found = prev.findIndex((item) => item.id === combo.id);
      if (found >= 0) {
        const next = [...prev];
        next[found] = { ...next[found], cantidad: next[found].cantidad + cantidad };
        return next;
      }
      return [...prev, { ...combo, cantidad }];
    });
  }, []);
  const actualizarImagenCombo: CartState['actualizarImagenCombo'] = useCallback((id, imagenUrl) => {
    setComboItems((prev) => {
      const index = prev.findIndex((item) => item.id === id);
      if (index < 0 || prev[index].imagenUrl === imagenUrl) return prev;
      const next = [...prev];
      next[index] = { ...next[index], imagenUrl };
      return next;
    });
  }, []);
  const removeCombo: CartState['removeCombo'] = (id) => {
    setComboItems((prev) => prev.filter((item) => item.id !== id));
  };
  const setComboQty: CartState['setComboQty'] = (id, cantidad) => {
    setComboItems((prev) => cantidad <= 0
      ? prev.filter((item) => item.id !== id)
      : prev.map((item) => item.id === id ? { ...item, cantidad } : item));
  };
  const { subtotal, igv, total, count } = useMemo(() => {
    const productosTotal = items.reduce((s, x) => s + x.cantidad * Number(x.producto.precio), 0);
    const combosTotal = comboItems.reduce((s, x) => s + x.cantidad * Number(x.precio), 0);
    const total = productosTotal + combosTotal;
    const subtotal = total / (1 + IGV_RATE);
    const igv = total - subtotal;
    const count = items.reduce((s, x) => s + x.cantidad, 0)
      + comboItems.reduce((s, x) => s + x.cantidad, 0);
    return { subtotal, igv, total, count };
  }, [items, comboItems]);
  return <Ctx.Provider value={{ items, comboItems, mesaId, reservaId, setMesaId, setReservaId, add, remove, setQty, setNota, clear, addCombo, actualizarImagenCombo, removeCombo, setComboQty, subtotal, igv, total, count }}>{children}</Ctx.Provider>;
}
