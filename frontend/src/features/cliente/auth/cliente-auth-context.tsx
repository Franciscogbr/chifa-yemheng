import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CLIENT_TOKEN_KEY } from '../../../lib/auth-session';
import {
  clienteGoogleLogin,
  clienteLogoutRequest,
  clienteSesionRequest,
  guardarSesionCliente,
  leerCliente,
  leerTokenCliente,
} from '../login/cliente-auth-service';
import type { ClienteSesion } from '../login/cliente-auth-service';
import { limpiarModoCliente } from './cliente-mode';

interface ClienteAuthContextValue {
  token: string | null;
  cliente: Omit<ClienteSesion, 'token'> | null;
  establecerSesion: (sesion: ClienteSesion) => void;
  loginCliente: (idToken: string) => Promise<void>;
  logoutCliente: () => Promise<void>;
  refrescarSesion: () => Promise<void>;
}

const ClienteAuthContext = createContext<ClienteAuthContextValue | null>(null);

export function ClienteAuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => leerTokenCliente());
  const [cliente, setCliente] = useState<Omit<ClienteSesion, 'token'> | null>(() => leerCliente());

  const establecerSesion = useCallback((sesion: ClienteSesion) => {
    guardarSesionCliente(sesion);
    setToken(sesion.token);
    setCliente({ id: sesion.id, nombre: sesion.nombre, email: sesion.email });
  }, []);

  const loginCliente = useCallback(async (idToken: string) => {
    const sesion = await clienteGoogleLogin(idToken);
    establecerSesion(sesion);
  }, [establecerSesion]);

  const logoutCliente = useCallback(async () => {
    await clienteLogoutRequest(token);
    setToken(null);
    setCliente(null);
    limpiarModoCliente();
    window.dispatchEvent(new Event('cliente:limpiar-sesion'));
  }, [token]);

  useEffect(() => {
    const cerrarSesionEnEstaPestana = (event: StorageEvent) => {
      if (event.key !== CLIENT_TOKEN_KEY || event.newValue !== null) return;
      setToken(null);
      setCliente(null);
      limpiarModoCliente();
      window.dispatchEvent(new Event('cliente:limpiar-sesion'));
    };
    window.addEventListener('storage', cerrarSesionEnEstaPestana);
    return () => window.removeEventListener('storage', cerrarSesionEnEstaPestana);
  }, []);

  const refrescarSesion = useCallback(async () => {
    if (!token) return;
    const data = await clienteSesionRequest(token);
    if (data) {
      setCliente(data);
    } else {
      setToken(null);
      setCliente(null);
      limpiarModoCliente();
      window.dispatchEvent(new Event('cliente:limpiar-sesion'));
    }
  }, [token]);

  // Valida la sesión guardada contra el backend al arrancar la app.
  // El validateToken de los guards solo revisa expiración, no la firma;
  // así evitamos que un token obsoleto/firmado con otro secreto llegue
  // a los endpoints y dispare CREDENCIALES_INVALIDAS en cada llamada.
  useEffect(() => {
    if (token) {
      void refrescarSesion();
    }
  }, [token, refrescarSesion]);

  const value = useMemo(
    () => ({ token, cliente, establecerSesion, loginCliente, logoutCliente, refrescarSesion }),
    [token, cliente, establecerSesion, loginCliente, logoutCliente, refrescarSesion],
  );
  return <ClienteAuthContext.Provider value={value}>{children}</ClienteAuthContext.Provider>;
}

export function useClienteAuth(): ClienteAuthContextValue {
  const ctx = useContext(ClienteAuthContext);
  if (!ctx) {
    throw new Error('useClienteAuth debe usarse dentro de ClienteAuthProvider');
  }
  return ctx;
}