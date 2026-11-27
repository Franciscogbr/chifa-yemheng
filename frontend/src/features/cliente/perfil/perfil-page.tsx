import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, LogOut, ChevronRight, FileText, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { useClienteAuth } from '../auth/cliente-auth-context';
import {
  clienteActualizarClaveConCodigo,
  clienteSolicitarRestablecimiento,
} from '../login/cliente-auth-service';

export function ClientePerfilPage() {
  const { cliente, logoutCliente } = useClienteAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [modalClaveAbierto, setModalClaveAbierto] = useState(false);
  const [pasoClave, setPasoClave] = useState<'confirmar' | 'codigo' | 'completado'>('confirmar');
  const [codigoClave, setCodigoClave] = useState('');
  const [nuevaClave, setNuevaClave] = useState('');
  const [repetirClave, setRepetirClave] = useState('');
  const [errorClave, setErrorClave] = useState('');
  const [procesandoClave, setProcesandoClave] = useState(false);

  function cerrarPerfil() {
    const state = location.state as { returnTo?: unknown } | null;
    const returnTo = typeof state?.returnTo === 'string' &&
      state.returnTo.startsWith('/cliente/') &&
      state.returnTo !== '/cliente/perfil'
      ? state.returnTo
      : '/cliente/inicio';
    navigate(returnTo, { replace: true });
  }

  function cerrarModalClave() {
    if (procesandoClave) return;
    setModalClaveAbierto(false);
    setPasoClave('confirmar');
    setCodigoClave('');
    setNuevaClave('');
    setRepetirClave('');
    setErrorClave('');
  }

  async function enviarCodigoClave() {
    if (!cliente?.email) {
      setErrorClave('No encontramos un correo asociado a tu cuenta.');
      return;
    }
    setProcesandoClave(true);
    setErrorClave('');
    try {
      await clienteSolicitarRestablecimiento(cliente.email);
      setPasoClave('codigo');
    } catch (error) {
      setErrorClave(error instanceof Error ? error.message : 'No se pudo enviar el código.');
    } finally {
      setProcesandoClave(false);
    }
  }

  async function guardarNuevaClave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorClave('');
    if (nuevaClave.length < 8) {
      setErrorClave('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (nuevaClave !== repetirClave) {
      setErrorClave('Las contraseñas no coinciden.');
      return;
    }

    setProcesandoClave(true);
    try {
      await clienteActualizarClaveConCodigo(cliente?.email ?? '', codigoClave.trim(), nuevaClave);
      setPasoClave('completado');
      setCodigoClave('');
      setNuevaClave('');
      setRepetirClave('');
    } catch (error) {
      setErrorClave(error instanceof Error ? error.message : 'No se pudo restablecer la contraseña.');
    } finally {
      setProcesandoClave(false);
    }
  }

  useEffect(() => {
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflowAnterior;
    };
  }, []);

  useEffect(() => {
    const alPresionarEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalClaveAbierto) {
        cerrarModalClave();
      } else {
        cerrarPerfil();
      }
    };
    window.addEventListener('keydown', alPresionarEscape);
    return () => window.removeEventListener('keydown', alPresionarEscape);
  }, [modalClaveAbierto, procesandoClave, location.state, navigate]);

  return (
    createPortal(
      <>
      <AnimatePresence>
        <motion.div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) cerrarPerfil();
          }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="perfil-title"
            className="y-panel"
            style={{
              width: 'min(500px, 100%)',
              maxHeight: 'min(680px, 90dvh)',
              overflowY: 'auto',
              padding: 0,
              borderRadius: 22,
              boxShadow: '0 24px 80px rgba(0,0,0,.32)',
            }}
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div style={{
              padding: '24px 24px 20px',
              color: '#fff',
              background: 'linear-gradient(130deg, #7d171b 0%, #b4232a 64%, #d04a3f 100%)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', opacity: .8 }}>
                    Tu cuenta
                  </span>
                  <h1 id="perfil-title" className="font-d" style={{ margin: '5px 0 0', fontSize: 28 }}>
                    Mi perfil
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={cerrarPerfil}
                  aria-label="Cerrar perfil"
                  className="y-icon-btn"
                  style={{ width: 36, height: 36, color: '#fff', borderColor: 'rgba(255,255,255,.35)', background: 'rgba(255,255,255,.12)' }}
                >
                  <X size={18} />
                </button>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 14, opacity: .88 }}>
                Administra tu cuenta y tus preferencias.
              </p>
            </div>

            <div style={{ padding: 24 }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                padding: 16,
                borderRadius: 16,
                background: 'var(--surface-2, rgba(127,127,127,.08))',
              }}>
                <div
                  className="y-avatar"
                  aria-hidden="true"
                  style={{ width: 58, height: 58, flex: '0 0 58px', fontSize: 23, background: '#a61e22', color: '#fff' }}
                >
                  {(cliente?.nombre ?? 'C').charAt(0).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <b style={{ display: 'block', fontSize: 18, lineHeight: 1.25 }}>
                    {cliente?.nombre ?? 'Cliente'}
                  </b>
                  <span style={{ display: 'block', marginTop: 4, color: 'var(--muted)', fontSize: 13, overflowWrap: 'anywhere' }}>
                    {cliente?.email ?? '—'}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 10, marginTop: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: '1px solid var(--border, rgba(127,127,127,.2))', borderRadius: 12 }}>
                  <UserRound size={18} color="#a61e22" aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>Nombre</span>
                    <span style={{ display: 'block', marginTop: 2, fontSize: 14, fontWeight: 600 }}>{cliente?.nombre ?? '—'}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: '1px solid var(--border, rgba(127,127,127,.2))', borderRadius: 12 }}>
                  <Mail size={18} color="#a61e22" aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>Correo electrónico</span>
                    <span style={{ display: 'block', marginTop: 2, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{cliente?.email ?? '—'}</span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 10, marginTop: 20 }}>
                <button
                  type="button"
                  onClick={() => { setErrorClave(''); setModalClaveAbierto(true); }}
                  className="y-row"
                  style={{ minHeight: 58, textAlign: 'left', borderRadius: 12 }}
                >
                  <LockKeyhole size={19} color="#a61e22" aria-hidden="true" />
                  <span style={{ flex: 1 }}>
                    <b style={{ display: 'block', fontSize: 14 }}>Cambiar contraseña</b>
                    <small style={{ color: 'var(--muted)', fontSize: 12 }}>Te enviaremos un código a tu correo</small>
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
                <Link to="/cliente/compras" state={{ returnTo: '/cliente/perfil' }} className="y-row" style={{ minHeight: 58, borderRadius: 12 }}>
                  <FileText size={19} color="#a61e22" aria-hidden="true" />
                  <span style={{ flex: 1 }}>
                    <b style={{ display: 'block', fontSize: 14 }}>Historial de boletas</b>
                    <small style={{ color: 'var(--muted)', fontSize: 12 }}>Consulta tus comprobantes de compra</small>
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              </div>

              <button
                type="button"
                onClick={() => void logoutCliente()}
                className="y-btn line"
                style={{ width: '100%', marginTop: 20, minHeight: 44, color: '#a61e22', borderColor: 'rgba(166,30,34,.3)' }}
              >
                <LogOut size={16} aria-hidden="true" />
                Cerrar sesión
              </button>
            </div>
          </motion.section>
        </motion.div>
      </AnimatePresence>
      <AnimatePresence>
        {modalClaveAbierto && (
          <motion.div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
            role="presentation"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) cerrarModalClave();
            }}
          >
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-labelledby="cambiar-clave-title"
              className="y-panel"
              style={{ width: 'min(440px, 100%)', padding: 24 }}
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <h2 id="cambiar-clave-title" className="font-d" style={{ margin: 0, fontSize: 22 }}>
                  {pasoClave === 'confirmar' ? 'Cambiar contraseña' : pasoClave === 'codigo' ? 'Nueva contraseña' : 'Contraseña restablecida'}
                </h2>
                <button type="button" onClick={cerrarModalClave} disabled={procesandoClave} aria-label="Cerrar" className="y-icon-btn" style={{ width: 32, height: 32 }}>
                  <X size={16} />
                </button>
              </div>

              {pasoClave === 'confirmar' && (
                <>
                  <p style={{ margin: '12px 0 20px', color: 'var(--muted)' }}>
                    Enviaremos un código de verificación a <strong>{cliente?.email}</strong>. ¿Deseas continuar?
                  </p>
                  {errorClave && <p role="alert" style={{ color: '#b91c1c', fontSize: 13 }}>{errorClave}</p>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" className="y-btn line" onClick={cerrarModalClave} disabled={procesandoClave}>Cancelar</button>
                    <button type="button" className="y-btn red" onClick={() => void enviarCodigoClave()} disabled={procesandoClave}>
                      {procesandoClave ? 'Enviando…' : 'Enviar código'}
                    </button>
                  </div>
                </>
              )}

              {pasoClave === 'codigo' && (
                <form onSubmit={(event) => void guardarNuevaClave(event)} style={{ display: 'grid', gap: 12, marginTop: 14 }}>
                  <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
                    Si el servicio aceptó el envío, recibirás un código en tu correo. Ingresa el código y define tu nueva contraseña.
                  </p>
                  <label className="label" htmlFor="cliente-reset-code">Código recibido</label>
                  <input
                    id="cliente-reset-code"
                    className="input"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={codigoClave}
                    onChange={(event) => setCodigoClave(event.target.value)}
                    required
                    disabled={procesandoClave}
                  />
                  <label className="label" htmlFor="cliente-new-password">Nueva contraseña</label>
                  <input
                    id="cliente-new-password"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={100}
                    value={nuevaClave}
                    onChange={(event) => setNuevaClave(event.target.value)}
                    required
                    disabled={procesandoClave}
                  />
                  <label className="label" htmlFor="cliente-repeat-password">Repetir nueva contraseña</label>
                  <input
                    id="cliente-repeat-password"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={100}
                    value={repetirClave}
                    onChange={(event) => setRepetirClave(event.target.value)}
                    required
                    disabled={procesandoClave}
                  />
                  {errorClave && <p role="alert" style={{ margin: 0, color: '#b91c1c', fontSize: 13 }}>{errorClave}</p>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                    <button type="button" className="y-btn line" onClick={cerrarModalClave} disabled={procesandoClave}>Cancelar</button>
                    <button type="submit" className="y-btn red" disabled={procesandoClave}>
                      {procesandoClave ? 'Guardando…' : 'Confirmar cambio'}
                    </button>
                  </div>
                </form>
              )}

              {pasoClave === 'completado' && (
                <>
                  <p role="status" style={{ margin: '12px 0 20px', color: 'var(--muted)' }}>
                    Contraseña restablecida correctamente.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="y-btn red" onClick={cerrarModalClave}>Aceptar</button>
                  </div>
                </>
              )}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
      </>,
      document.body,
    )
  );
}