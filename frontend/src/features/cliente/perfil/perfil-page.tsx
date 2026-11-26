import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, CalendarDays, MapPin, LogOut, ChevronRight, FileText } from 'lucide-react';
import { useClienteAuth } from '../auth/cliente-auth-context';
import {
  clienteActualizarClaveConCodigo,
  clienteSolicitarRestablecimiento,
} from '../login/cliente-auth-service';

export function ClientePerfilPage() {
  const { cliente, logoutCliente } = useClienteAuth();
  const [datosAbiertos, setDatosAbiertos] = useState(false);
  const [modalClaveAbierto, setModalClaveAbierto] = useState(false);
  const [pasoClave, setPasoClave] = useState<'confirmar' | 'codigo' | 'completado'>('confirmar');
  const [codigoClave, setCodigoClave] = useState('');
  const [nuevaClave, setNuevaClave] = useState('');
  const [repetirClave, setRepetirClave] = useState('');
  const [errorClave, setErrorClave] = useState('');
  const [procesandoClave, setProcesandoClave] = useState(false);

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

  return (
    <div className="y-shell">
      <main className="y-cliente-page">
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="perfil-title">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Tu cuenta</span>
            <h1 id="perfil-title" className="y-flow-hero__title">Hola{cliente?.nombre ? `, ${cliente.nombre}` : ''}.</h1>
            <p className="y-flow-hero__description">
              Revisa los datos asociados a tu cuenta y accede a tus pedidos y reservas.
            </p>
          </div>
        </section>
      <div className="y-panel" style={{ padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <h2 className="font-d" style={{ margin: 0, fontSize: 24 }}>Datos de la cuenta</h2>
          <Link to="/cliente/inicio" aria-label="Cerrar" className="y-icon-btn" style={{ width: 32, height: 32 }}>
            <X size={16} />
          </Link>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 16 }}>
          <div className="y-avatar" style={{ width: 56, height: 56, fontSize: 20 }}>
            {(cliente?.nombre ?? 'C').charAt(0).toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 16, display: 'block' }}>{cliente?.nombre ?? 'Cliente'}</b>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{cliente?.email ?? '—'}</span>
          </div>
        </div>

        <button
          onClick={() => setDatosAbiertos((v) => !v)}
          className="y-row y-profile-toggle"
          aria-expanded={datosAbiertos}
        >
          <span>Mis datos</span>
          <ChevronRight size={16} style={{ transform: datosAbiertos ? 'rotate(90deg)' : 'none', transition: '0.2s' }} />
        </button>
        <AnimatePresence>
          {datosAbiertos && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3 }} style={{ overflow: 'hidden' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                <div className="y-panel" style={{ padding: 12 }}>
                  <dt style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', opacity: 0.6 }}>Nombre</dt>
                  <dd style={{ margin: '4px 0 0', fontWeight: 600, fontSize: 13 }}>{cliente?.nombre ?? '—'}</dd>
                </div>
                <div className="y-panel" style={{ padding: 12 }}>
                  <dt style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', opacity: 0.6 }}>Correo</dt>
                  <dd style={{ margin: '4px 0 0', fontWeight: 600, fontSize: 13, wordBreak: 'break-all' }}>{cliente?.email ?? '—'}</dd>
                </div>
              </div>
              <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8, textAlign: 'center' }}>
                Los datos mostrados corresponden a la sesión de tu cuenta.
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={() => { setErrorClave(''); setModalClaveAbierto(true); }} className="y-row" style={{ textAlign: 'left' }}>
            Cambiar contraseña <span className="r">Enviar código al correo <ChevronRight size={14} /></span>
          </button>
          <Link to="/cliente/compras" className="y-row">
            <FileText size={18} /> Historial de boletas <span className="r">Ver boletas y facturas <ChevronRight size={14} /></span>
          </Link>
          <Link to="/cliente/reservas" className="y-row">
            <CalendarDays size={18} /> Mis reservas <span className="r">Ver reservas <ChevronRight size={14} /></span>
          </Link>
          <Link to="/cliente/delivery" className="y-row">
            <MapPin size={18} /> Delivery <span className="r">Hacer un pedido <ChevronRight size={14} /></span>
          </Link>
        </div>

        <button onClick={() => void logoutCliente()} className="y-btn line" style={{ width: '100%', marginTop: 20 }}>
          <LogOut size={14} /> Cerrar sesión
        </button>
      </div>
      </main>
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
    </div>
  );
}