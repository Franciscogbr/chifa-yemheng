import { useEffect, useMemo, useState } from 'react';
import { NumericInput } from '../../../components/numeric-input';
import { api } from '@/shared/services/api-client';
import { leerPermisos } from '@/features/auth/login/auth-service';
import { useToast } from '@/shared/ui/use-toast';
import { fmtDate, fmtPEN } from '@/lib/format';
import type { PedidoPendienteRendicion, RepartidorRendicion } from '@/shared/types/rendicion';

const POR_PAGINA = 10;
const MAX_PEDIDOS = 100;

/**
 * Registro de rendición de repartidor: grilla paginable de pedidos pendientes con
 * selección (uno a uno o en bloque) y confirmación del efectivo recibido.
 */
export function RendicionRegistro({ onChange }: { onChange?: () => void } = {}) {
  const { toast } = useToast();
  const [repartidores, setRepartidores] = useState<RepartidorRendicion[]>([]);
  const [repartidorId, setRepartidorId] = useState('');
  const [pendientesId, setPendientesId] = useState<number | null>(null);
  const [pedidos, setPedidos] = useState<PedidoPendienteRendicion[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actualizado, setActualizado] = useState<Date | null>(null);
  const [seleccionados, setSeleccionados] = useState<number[]>([]);
  const [multiConfirmado, setMultiConfirmado] = useState(false);
  const [confirmacion, setConfirmacion] = useState<number[] | null>(null);
  const [monto, setMonto] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [pagina, setPagina] = useState(1);
  const [enviando, setEnviando] = useState(false);
  const [noRendidoTarget, setNoRendidoTarget] = useState<PedidoPendienteRendicion | null>(null);
  const [noRendidoMotivo, setNoRendidoMotivo] = useState('');
  const [marcando, setMarcando] = useState(false);
  const permisos = useMemo(() => leerPermisos(), []);
  const puedeRegistrar = permisos.includes('REN_REGISTRAR');

  const totalPaginas = Math.max(1, Math.ceil(pedidos.length / POR_PAGINA));
  const paginaSegura = Math.min(pagina, totalPaginas);
  const filas = pedidos.slice((paginaSegura - 1) * POR_PAGINA, paginaSegura * POR_PAGINA);

  const seleccionadosP = useMemo(
    () => pedidos.filter((p) => seleccionados.includes(p.pedidoId)),
    [pedidos, seleccionados],
  );
  const esperado = seleccionadosP.reduce((suma, p) => suma + p.total, 0);
  const entregado = monto === '' ? 0 : Number(monto);
  const diferencia = Number((entregado - esperado).toFixed(2));
  const todosIncluidos = pedidos.length > 0 && seleccionados.length === pedidos.length;
  const todosPagina = filas.length > 0 && filas.every((f) => seleccionados.includes(f.pedidoId));

  useEffect(() => {
    let active = true;
    api.getRepartidoresRendicion()
      .then((staff) => { if (active) setRepartidores(staff); })
      .catch((e: unknown) => {
        if (active) {
          toast({ title: 'No se pudo cargar la rendición', description: (e as Error).message, variant: 'destructive' });
        }
      });
    return () => { active = false; };
  }, [toast]);

  // El monto se autocompleta con la suma de lo incluido; el cajero puede editarlo.
  useEffect(() => {
    setMonto(seleccionados.length > 0 ? esperado.toFixed(2) : '');
  }, [seleccionados, esperado]);

  // Si la selección vuelve a uno o cero, se permite volver a confirmar el modo múltiple.
  useEffect(() => {
    if (seleccionados.length <= 1) setMultiConfirmado(false);
  }, [seleccionados]);

  useEffect(() => {
    const id = pendientesId;
    if (id === null) return;
    let active = true;
    let initial = true;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      if (initial) setCargando(true);
      try {
        const rows = await api.getPendientesRendicion(id);
        if (!active) return;
        setPedidos(rows);
        setError(null);
        setActualizado(new Date());
      } catch (e) {
        if (active) setError((e as Error).message || 'No se pudieron actualizar los pedidos.');
      } finally {
        if (active && initial) { initial = false; setCargando(false); }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [pendientesId, reloadKey]);

  const cambiarRepartidor = (value: string) => {
    setRepartidorId(value);
    setPendientesId(value ? Number(value) : null);
    setPedidos([]);
    setSeleccionados([]);
    setMultiConfirmado(false);
    setMonto('');
    setObservaciones('');
    setError(null);
    setActualizado(null);
    setPagina(1);
  };

  const aplicarSeleccion = (ids: number[]) => {
    if (ids.length > MAX_PEDIDOS) {
      toast({ title: `Máximo ${MAX_PEDIDOS} pedidos por rendición`, variant: 'destructive' });
      return;
    }
    if (ids.length > 1 && !multiConfirmado) {
      setConfirmacion(ids);
      return;
    }
    setSeleccionados(ids);
  };

  const togglePedido = (pedidoId: number) => {
    if (seleccionados.includes(pedidoId)) {
      setSeleccionados(seleccionados.filter((id) => id !== pedidoId));
      return;
    }
    aplicarSeleccion([...seleccionados, pedidoId]);
  };

  const togglePagina = () => {
    if (todosPagina) {
      setSeleccionados(seleccionados.filter((id) => !filas.some((f) => f.pedidoId === id)));
      return;
    }
    aplicarSeleccion(Array.from(new Set([...seleccionados, ...filas.map((f) => f.pedidoId)])));
  };

  const toggleTodos = () => {
    if (todosIncluidos) { setSeleccionados([]); return; }
    aplicarSeleccion(pedidos.map((p) => p.pedidoId));
  };

  const registrar = async () => {
    if (!puedeRegistrar || !repartidorId || seleccionados.length === 0) {
      toast({ title: 'Selecciona un repartidor y al menos un pedido', variant: 'destructive' });
      return;
    }
    const valor = Number(monto);
    if (monto === '' || !Number.isFinite(valor) || valor < 0) {
      toast({ title: 'Ingresa un monto válido', variant: 'destructive' });
      return;
    }
    if (diferencia !== 0 && !observaciones.trim()) {
      toast({ title: 'La diferencia requiere una observación', variant: 'destructive' });
      return;
    }
    setEnviando(true);
    try {
      const resultado = await api.registrarRendicion({
        repartidorId: Number(repartidorId),
        pedidoIds: seleccionadosP.map((p) => p.pedidoId),
        montoEntregado: Number(valor.toFixed(2)),
        ...(observaciones.trim() ? { observaciones: observaciones.trim() } : {}),
      });
      toast({
        title: `Rendición #${resultado.id} registrada`,
        description: `Esperado ${fmtPEN(resultado.totalEsperado)} · diferencia ${fmtPEN(resultado.diferencia)}.`,
        variant: 'success',
      });
      setSeleccionados([]);
      setMultiConfirmado(false);
      setObservaciones('');
      setReloadKey((k) => k + 1);
      onChange?.();
    } catch (e) {
      toast({ title: 'No se pudo registrar la rendición', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setEnviando(false);
    }
  };

  const confirmarNoRendido = async () => {
    if (!noRendidoTarget || !puedeRegistrar) return;
    setMarcando(true);
    try {
      const { marcados } = await api.marcarNoRendido({
        repartidorId: Number(repartidorId),
        pedidoDeliveryIds: [noRendidoTarget.idPedidoDelivery],
        ...(noRendidoMotivo.trim() ? { motivo: noRendidoMotivo.trim() } : {}),
      });
      toast({
        title: `Pedido #${noRendidoTarget.pedidoId} marcado como no rendido`,
        description: marcados === 1 ? 'El repartidor verá el cambio de estado.' : `${marcados} registros actualizados.`,
        variant: 'success',
      });
      setSeleccionados((ids) => ids.filter((id) => id !== noRendidoTarget.pedidoId));
      setNoRendidoTarget(null);
      setNoRendidoMotivo('');
      setReloadKey((k) => k + 1);
      onChange?.();
    } catch (e) {
      toast({ title: 'No se pudo marcar como no rendido', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setMarcando(false);
    }
  };

  const totalPendiente = pedidos.reduce((suma, p) => suma + p.total, 0);

  return (
    <div className="rendicion">
      <p className="rendicion__intro">
        Incluye los pedidos entregados en efectivo, cuenta el dinero recibido y confirma el monto en caja.
      </p>

      <div className="rendicion__toolbar">
        <label className="rendicion__field">
          <span>Repartidor</span>
          <select value={repartidorId} onChange={(e) => cambiarRepartidor(e.target.value)}>
            <option value="">Selecciona un repartidor</option>
            {repartidores.map((r) => (
              <option key={r.id} value={r.id}>{r.nombre} (#{r.id})</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="y-btn line"
          onClick={() => setReloadKey((k) => k + 1)}
          disabled={cargando || !repartidorId}
        >
          {cargando ? 'Actualizando…' : 'Actualizar pedidos'}
        </button>
      </div>

      {repartidorId && (
        <div className="rendicion__stats">
          <div className="rendicion__stat">
            <small>Pendientes</small>
            <strong>{pedidos.length}</strong>
          </div>
          <div className="rendicion__stat">
            <small>Incluidos</small>
            <strong className="is-accent">{seleccionados.length}</strong>
          </div>
          <div className="rendicion__stat">
            <small>Total pendiente</small>
            <strong>{fmtPEN(totalPendiente)}</strong>
          </div>
          <div className="rendicion__stat">
            <small>Total incluido</small>
            <strong className="is-accent">{fmtPEN(esperado)}</strong>
          </div>
        </div>
      )}

      {error && <p className="rendicion__alert" role="alert">{error}</p>}
      {pendientesId !== null && actualizado && !error && (
        <p className="rendicion__hint" role="status">
          Sincronizado automáticamente · última actualización {actualizado.toLocaleTimeString('es-PE')}.
        </p>
      )}

      <div className="rendicion__table-wrap">
        <table className="rendicion__table">
          <thead>
            <tr>
              <th className="rendicion__th-check">
                <label className="rendicion__check">
                  <input
                    type="checkbox"
                    checked={todosIncluidos}
                    ref={(el) => { if (el) el.indeterminate = seleccionados.length > 0 && !todosIncluidos; }}
                    onChange={toggleTodos}
                    disabled={pedidos.length === 0}
                    aria-label="Incluir todos los pedidos"
                  />
                  <span>Incluir</span>
                </label>
              </th>
              <th>Pedido</th>
              <th>Cliente / dirección</th>
              <th>Método</th>
              <th>Entrega</th>
              <th>Acción</th>
              <th className="is-right">Esperado</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((pedido) => {
              const activo = seleccionados.includes(pedido.pedidoId);
              return (
                <tr key={pedido.idPedidoDelivery} className={activo ? 'is-selected' : undefined}>
                  <td className="rendicion__td-check">
                    <input
                      type="checkbox"
                      checked={activo}
                      onChange={() => togglePedido(pedido.pedidoId)}
                      aria-label={`Incluir pedido ${pedido.pedidoId}`}
                    />
                  </td>
                  <td className="rendicion__td-id">#{pedido.pedidoId}</td>
                  <td>
                    <div className="rendicion__cliente">{pedido.cliente}</div>
                    <div className="rendicion__direccion">{pedido.direccion}</div>
                  </td>
                  <td><span className="rendicion__metodo">{pedido.metodoPago}</span></td>
                  <td className="rendicion__muted">{pedido.fechaEntrega ? fmtDate(pedido.fechaEntrega) : '—'}</td>
                  <td>
                    {puedeRegistrar ? (
                      <button
                        type="button"
                        className="y-btn ghost sm"
                        onClick={() => { setNoRendidoTarget(pedido); setNoRendidoMotivo(''); }}
                        aria-label={`Marcar como no rendido el pedido ${pedido.pedidoId}`}
                      >
                        No rindió
                      </button>
                    ) : (
                      <span className="rendicion__muted">—</span>
                    )}
                  </td>
                  <td className="is-right rendicion__td-monto">{fmtPEN(pedido.total)}</td>
                </tr>
              );
            })}
            {filas.length === 0 && (
              <tr>
                <td colSpan={7} className="rendicion__empty">
                  {cargando
                    ? 'Cargando pedidos…'
                    : repartidorId
                      ? 'Este repartidor no tiene pedidos en efectivo pendientes de rendir.'
                      : 'Selecciona un repartidor para ver sus pedidos pendientes.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pedidos.length > 0 && (
        <div className="rendicion__pager">
          <div className="rendicion__pager-info">
            Mostrando {filas.length} de {pedidos.length} · {seleccionados.length} incluido(s)
          </div>
          <div className="rendicion__pager-actions">
            <button type="button" className="y-btn line sm" disabled={paginaSegura <= 1} onClick={() => setPagina(paginaSegura - 1)}>Anterior</button>
            <span>Página {paginaSegura} de {totalPaginas}</span>
            <button type="button" className="y-btn line sm" disabled={paginaSegura >= totalPaginas} onClick={() => setPagina(paginaSegura + 1)}>Siguiente</button>
            {filas.length > 0 && (
              <button type="button" className="y-btn ghost sm" onClick={togglePagina}>
                {todosPagina ? 'Quitar página' : 'Incluir página'}
              </button>
            )}
          </div>
        </div>
      )}

      {puedeRegistrar && seleccionados.length > 0 && (
        <div className="rendicion__confirm">
          <div className="rendicion__resumen">
            <div className="rendicion__resumen-card">
              <small>Esperado</small>
              <strong>{fmtPEN(esperado)}</strong>
            </div>
            <div className="rendicion__resumen-card is-ok">
              <small>Entregado</small>
              <strong>{fmtPEN(entregado)}</strong>
            </div>
            <div className={`rendicion__resumen-card ${diferencia === 0 ? 'is-ok' : diferencia > 0 ? 'is-info' : 'is-danger'}`}>
              <small>{diferencia === 0 ? 'Cuadrado' : diferencia > 0 ? 'Sobrante' : 'Faltante'}</small>
              <strong>{fmtPEN(diferencia)}</strong>
            </div>
          </div>
          <div className="rendicion__form">
            <label className="rendicion__field">
              <span>Monto recibido (S/)</span>
              <NumericInput min="0" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} />
            </label>
            <label className="rendicion__field">
              <span>
                Observación {diferencia !== 0 && <em>· obligatoria si hay diferencia</em>}
              </span>
              <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={500} rows={2} />
            </label>
            <button type="button" className="y-btn primary rendicion__submit" onClick={() => void registrar()} disabled={enviando}>
              {enviando ? 'Procesando…' : `Confirmar recepción de ${seleccionados.length} pedido(s)`}
            </button>
          </div>
        </div>
      )}

      {confirmacion && (
        <div className="rendicion-modal-veil" style={{ zIndex: 90 }} onClick={() => setConfirmacion(null)}>
          <section className="card" role="dialog" aria-modal="true" aria-labelledby="rendicion-confirm-title"
            style={{ width: 'min(460px, 100%)', padding: 24 }} onClick={(e) => e.stopPropagation()}>
            <h2 id="rendicion-confirm-title" style={{ margin: 0, fontSize: 18, color: 'var(--primary)' }}>Incluir varios pedidos</h2>
            <p style={{ margin: '10px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
              Vas a incluir <strong style={{ color: 'var(--text)' }}>{confirmacion.length}</strong> pedidos en una sola rendición.
              Se agruparán en un único monto y observación.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="y-btn line" onClick={() => setConfirmacion(null)}>Cancelar</button>
              <button type="button" className="y-btn primary" onClick={() => { setSeleccionados(confirmacion); setMultiConfirmado(true); setConfirmacion(null); }}>
                Aceptar todo
              </button>
            </div>
          </section>
        </div>
      )}

      {noRendidoTarget && (
        <div className="rendicion-modal-veil" style={{ zIndex: 91 }} onClick={() => { if (!marcando) setNoRendidoTarget(null); }}>
          <section className="card" role="dialog" aria-modal="true" aria-labelledby="rendicion-no-rendido-title"
            style={{ width: 'min(480px, 100%)', padding: 24 }} onClick={(e) => e.stopPropagation()}>
            <h2 id="rendicion-no-rendido-title" style={{ margin: 0, fontSize: 18, color: 'var(--primary)' }}>
              Marcar como no rendido
            </h2>
            <p style={{ margin: '10px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
              El pedido <strong style={{ color: 'var(--text)' }}>#{noRendidoTarget.pedidoId}</strong> de {noRendidoTarget.cliente} por{' '}
              <strong style={{ color: 'var(--text)' }}>{fmtPEN(noRendidoTarget.total)}</strong> quedará como <strong style={{ color: 'var(--text)' }}>No rindió</strong>.
              El repartidor verá el nuevo estado.
            </p>
            <label className="rendicion__field" style={{ marginTop: 16 }}>
              <span>Motivo (opcional)</span>
              <textarea value={noRendidoMotivo} onChange={(e) => setNoRendidoMotivo(e.target.value)} maxLength={500} rows={2} placeholder="Ej. el repartidor no entregó el efectivo" />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="y-btn line" onClick={() => setNoRendidoTarget(null)} disabled={marcando}>Cancelar</button>
              <button type="button" className="y-btn primary" onClick={() => void confirmarNoRendido()} disabled={marcando}>
                {marcando ? 'Procesando…' : 'Confirmar'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
