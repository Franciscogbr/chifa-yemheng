import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthRequestError, cambiarClaveRequest } from './auth-service';
import { useAuth } from './auth-context';

export function CambioClaveObligatorioPage() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetir, setRepetir] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [resultadoIncierto, setResultadoIncierto] = useState(false);

  async function guardar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (nueva.length < 8 || nueva.length > 100) {
      setError('La nueva contraseña debe tener entre 8 y 100 caracteres.');
      return;
    }
    if (nueva === actual) {
      setError('La nueva contraseña debe ser distinta de la temporal.');
      return;
    }
    if (nueva !== repetir) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }

    setGuardando(true);
    try {
      await cambiarClaveRequest(actual, nueva);
      logout();
      navigate('/auth/login?clave_actualizada=1', { replace: true });
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      if (cause instanceof AuthRequestError) {
        setResultadoIncierto(true);
        setError(
          code === 'REQUEST_TIMEOUT'
            ? `El servidor no respondió en 20 segundos. La actualización podría seguir procesándose; no la reenvíes todavía. Espera y luego comprueba el acceso. Referencia: ${cause.requestId}`
            : `No se pudo confirmar el resultado. No reenvíes todavía; comprueba el acceso antes de intentarlo otra vez. Referencia: ${cause.requestId}`,
        );
        return;
      }
      setError(
        code === 'ACTUAL_INCORRECTA'
          ? 'La contraseña temporal es incorrecta.'
          : code === 'BLOQUEADO'
            ? 'La cuenta está bloqueada. Contacta al administrador.'
            : 'No se pudo actualizar la contraseña. Inténtalo nuevamente.',
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#F7F1EC] p-4">
      <form onSubmit={(event) => void guardar(event)} className="y-panel grid w-full max-w-md gap-4 p-6">
        <div>
          <h1 className="text-2xl font-bold">Actualiza tu contraseña</h1>
          <p className="mt-2 text-sm text-[#333]/70">
            Se te asignó una clave temporal. Cámbiala para continuar usando el sistema.
          </p>
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</p>}
        <label className="grid gap-1 text-sm">
          Contraseña temporal actual
          <input
            type="password"
            autoComplete="current-password"
            required
            maxLength={100}
            className="rounded-lg border border-[#D9D9D9] bg-white px-3 py-2 text-sm"
            value={actual}
            onChange={(event) => setActual(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Nueva contraseña (8 a 100 caracteres)
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={100}
            className="rounded-lg border border-[#D9D9D9] bg-white px-3 py-2 text-sm"
            value={nueva}
            onChange={(event) => setNueva(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Repetir nueva contraseña
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={100}
            className="rounded-lg border border-[#D9D9D9] bg-white px-3 py-2 text-sm"
            value={repetir}
            onChange={(event) => setRepetir(event.target.value)}
          />
        </label>
        <button type="submit" disabled={guardando || resultadoIncierto} className="rounded-lg bg-[#A61E22] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {guardando ? 'Actualizando…' : resultadoIncierto ? 'Comprueba el resultado antes de continuar' : 'Guardar contraseña y continuar'}
        </button>
        {resultadoIncierto && (
          <button type="button" onClick={() => { logout(); navigate('/auth/login', { replace: true }); }} className="text-sm font-semibold text-[#A61E22] underline">
            Volver al inicio de sesión
          </button>
        )}
      </form>
    </main>
  );
}
