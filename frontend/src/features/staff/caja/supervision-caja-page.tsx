import { useCallback, useEffect, useState } from 'react';
import { ErrorBox, Loading } from '../../../components/ui';
import { PageHero } from '../../../components/PageHero';
import { fmtPEN } from '../../../lib/format';
import { useToast } from '../../../shared/ui/use-toast';
import { useAuth } from '../../auth/login/auth-context';
import { StaffFeedbackModal, type StaffFeedback } from '../staff-feedback-modal';
import { CajaActa } from './CajaActa';
import { CajaIncidencias } from './CajaIncidencias';
import {
  confirmarCierreCaja,
  listarCierresPendientes,
  type CierrePendiente,
} from '../staff-service';

export function SupervisionCajaPage() {
  const { usuario } = useAuth();
  const puedeValidar = ['ADMINISTRADOR', 'SUPERVISOR'].includes((usuario?.tipo ?? '').toUpperCase());
  const [cierres, setCierres] = useState<CierrePendiente[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [validandoCierre, setValidandoCierre] = useState<number | null>(null);
  const [actaAbierta, setActaAbierta] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<StaffFeedback | null>(null);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    if (!puedeValidar) return;
    try {
      setCierres(await listarCierresPendientes());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los cierres pendientes.');
    }
  }, [puedeValidar]);

  useEffect(() => {
    void cargar();
    const timer = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(timer);
  }, [cargar]);

  useEffect(() => {
    if (actaAbierta === null) return;
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActaAbierta(null);
    };
    window.addEventListener('keydown', cerrarConEscape);
    return () => window.removeEventListener('keydown', cerrarConEscape);
  }, [actaAbierta]);

  const validarCierre = async (cierre: CierrePendiente) => {
    setValidandoCierre(cierre.id);
    try {
      const resultado = await confirmarCierreCaja(cierre.id);
      toast({
        title: 'Cierre validado',
        description: `Cierre de ${cierre.cajaNombre} validado: ${resultado.resultado.toLowerCase()}.`,
        variant: 'success',
      });
      await cargar();
    } catch (e) {
      setFeedback({
        kind: 'error',
        title: 'No se pudo validar el cierre',
        description: e instanceof Error ? e.message : 'Inténtalo nuevamente.',
      });
    } finally {
      setValidandoCierre(null);
    }
  };

  if (!puedeValidar) {
    return (
      <div className="y-panel" role="alert" style={{ margin: 24, padding: 24 }}>
        Tu cuenta no tiene permiso para supervisar cierres de caja.
      </div>
    );
  }

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <PageHero
        titleId="supervision-caja-title"
        eyebrow="Operación"
        title="Supervisión de caja"
        description="Revisa arqueos, valida cierres y atiende incidencias sin interrumpir el flujo de cobro."
        actions={<button className="y-btn line" onClick={() => void cargar()}>Actualizar</button>}
      />

      {error && <ErrorBox msg={error} retry={cargar} />}
      {mensaje && <p className="caja-feedback" role="status">{mensaje}</p>}
      {cierres === null && !error && <Loading text="Cargando cierres pendientes..." />}

      {cierres && (
        <section className="y-section" aria-label="Cierres pendientes de validación">
          <div className="y-section-header">
            <span className="y-section-eyebrow">Arqueos</span>
            <h2 className="y-section-title">Cierres por validar</h2>
          </div>
          <div className="card" style={{ padding: 20, border: '1px solid var(--border)' }}>
            {cierres.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '24px 0', margin: 0 }}>
                No hay cierres pendientes de aprobación.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {cierres.map((cierre) => (
                  <article key={cierre.id} style={{ padding: 16, border: '1px solid var(--border)', borderRadius: 8, background: '#fff', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <b style={{ color: 'var(--text)' }}>{cierre.cajaNombre}</b>
                        <span style={{ color: 'var(--text-muted)', fontSize: 13, display: 'block', marginTop: 2 }}>
                          Cajero: {cierre.cajero} · {new Date(cierre.fechaSolicitud).toLocaleString('es-PE')}
                        </span>
                        {cierre.observacion && (
                          <small style={{ color: 'var(--text-muted)', display: 'block', marginTop: 4 }}>{cierre.observacion}</small>
                        )}
                      </div>
                      <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtPEN(cierre.diferencia)}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Sistema</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Declarado</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Diferencia</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{fmtPEN(cierre.montoSistema)}</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{fmtPEN(cierre.montoDeclarado)}</div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: cierre.diferencia >= 0 ? 'var(--success)' : '#dc2626' }}>{fmtPEN(cierre.diferencia)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button
                        className="btn btn-gold"
                        disabled={validandoCierre !== null}
                        onClick={() => void validarCierre(cierre)}
                        style={{ flex: 1, padding: 10, fontWeight: 600 }}
                      >
                        {validandoCierre === cierre.id ? 'Validando…' : 'Validar y cerrar'}
                      </button>
                      <button className="btn btn-ghost" onClick={() => setActaAbierta(cierre.id)} style={{ padding: 10 }}>
                        Ver acta Z
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="y-section" aria-label="Incidencias de caja">
        <div className="y-section-header">
          <span className="y-section-eyebrow">Seguimiento</span>
          <h2 className="y-section-title">Incidencias de caja</h2>
        </div>
        <CajaIncidencias
          puedeValidar
          onChanged={(msg) => {
            setMensaje(msg);
            void cargar();
          }}
        />
      </section>

      {actaAbierta !== null && (
        <div
          className="ys-veil"
          style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.45)' }}
          onClick={() => setActaAbierta(null)}
        >
          <section
            className="card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="acta-z-modal-title"
            style={{ width: 'min(520px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20 }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h2 id="acta-z-modal-title" style={{ margin: 0 }}>Acta Z · turno {actaAbierta}</h2>
              <button className="btn btn-ghost" onClick={() => setActaAbierta(null)}>Cerrar</button>
            </div>
            <CajaActa aperturaId={actaAbierta} onClose={() => setActaAbierta(null)} />
          </section>
        </div>
      )}
      {feedback && <StaffFeedbackModal feedback={feedback} onClose={() => setFeedback(null)} />}
    </div>
  );
}
