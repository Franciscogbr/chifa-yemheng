import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileText, RefreshCw, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { Empty, Loading } from '../../../components/ui';
import { fmtDate, fmtPEN } from '../../../lib/format';
import { API_URL } from '../../../lib/api-url';
import { useClienteAuth } from '../auth/cliente-auth-context';

const POR_PAGINA = 20;

interface CompraHistorialItem {
  idVenta: number;
  fecha: string;
  tipoDocumento: '01' | '03';
  serie: string;
  numero: string;
  total: number;
  anulada: boolean;
}

interface PaginaCompras {
  data: CompraHistorialItem[];
  total: number;
}

export function HistorialComprasPage() {
  const { token } = useClienteAuth();
  const navigate = useNavigate();
  const [pagina, setPagina] = useState(0);
  const [resultado, setResultado] = useState<PaginaCompras | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actualizacion, setActualizacion] = useState(0);

  useEffect(() => {
    let vigente = true;
    setLoading(true);
    setError(null);
    if (!token) {
      setLoading(false);
      setError('Inicia sesión para consultar tus compras.');
      return () => { vigente = false; };
    }

    fetch(`${API_URL}/cliente/pedidos/compras?offset=${pagina * POR_PAGINA}&limit=${POR_PAGINA}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? 'No se pudo cargar el historial de compras.');
        }
        return res.json() as Promise<PaginaCompras>;
      })
      .then((data) => {
        if (vigente) setResultado(data);
      })
      .catch((err: unknown) => {
        if (vigente) setError(err instanceof Error ? err.message : 'No se pudo cargar el historial de compras.');
      })
      .finally(() => {
        if (vigente) setLoading(false);
      });

    return () => { vigente = false; };
  }, [actualizacion, pagina, token]);

  const totalPaginas = Math.max(1, Math.ceil((resultado?.total ?? 0) / POR_PAGINA));

  useEffect(() => {
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const alPresionarEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        navigate('/cliente/perfil', { state: { returnTo: '/cliente/inicio' } });
      }
    };
    window.addEventListener('keydown', alPresionarEscape);
    return () => {
      document.body.style.overflow = overflowAnterior;
      window.removeEventListener('keydown', alPresionarEscape);
    };
  }, [navigate]);

  return (
    createPortal(
      <motion.div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-6"
        role="presentation"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            navigate('/cliente/perfil', { state: { returnTo: '/cliente/inicio' } });
          }
        }}
      >
        <motion.section
          role="dialog"
          aria-modal="true"
          aria-labelledby="compras-title"
          className="y-panel"
          style={{
            width: 'min(1120px, 100%)',
            height: 'min(820px, 92dvh)',
            overflowY: 'auto',
            padding: 0,
            borderRadius: 22,
            boxShadow: '0 24px 80px rgba(0,0,0,.32)',
          }}
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onMouseDown={(event) => event.stopPropagation()}
        >
        <div style={{
          position: 'sticky',
          top: 0,
          zIndex: 1,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 16,
          padding: '22px 26px',
          color: '#fff',
          background: 'linear-gradient(130deg, #7d171b 0%, #b4232a 64%, #d04a3f 100%)',
        }}>
          <div>
            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase', opacity: .8 }}>
              Tus comprobantes
            </span>
            <h1 id="compras-title" className="font-d" style={{ margin: '5px 0 0', fontSize: 28 }}>
              Historial de boletas
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: 14, opacity: .88 }}>
              Consulta tus boletas y facturas asociadas a esta cuenta.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="y-btn line"
            onClick={() => setActualizacion((value) => value + 1)}
            disabled={loading}
            aria-label="Actualizar historial de boletas"
            style={{ color: '#fff', borderColor: 'rgba(255,255,255,.4)', background: 'rgba(255,255,255,.1)' }}
          >
            <RefreshCw size={16} /> <span className="hidden sm:inline">Actualizar</span>
          </button>
          <button
            type="button"
            className="y-icon-btn"
            aria-label="Cerrar historial de boletas"
            onClick={() => navigate('/cliente/perfil', { state: { returnTo: '/cliente/inicio' } })}
            style={{ width: 38, height: 38, color: '#fff', borderColor: 'rgba(255,255,255,.4)', background: 'rgba(255,255,255,.1)' }}
          >
            <X size={18} />
          </button>
        </div>
        </div>

        <div style={{ padding: 26 }}>
        {loading ? (
          <Loading text="Cargando historial de compras…" />
        ) : error ? (
          <div className="y-panel y-cliente-empty" role="alert">
            <b>No pudimos cargar tus compras</b>
            <p>{error}</p>
            {!token && <Link className="y-btn red sm" to="/cliente/login">Iniciar sesión</Link>}
          </div>
        ) : !resultado?.data.length ? (
          <Empty title="No hay compras registradas" sub="Las boletas y facturas asociadas a tu cuenta aparecerán aquí." />
        ) : (
          <section className="y-panel" aria-label="Comprobantes de compras" style={{ padding: 18 }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: 680, borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>
                    <th scope="col" style={{ padding: 10 }}>Fecha</th>
                    <th scope="col" style={{ padding: 10 }}>Comprobante</th>
                    <th scope="col" style={{ padding: 10, textAlign: 'right' }}>Total</th>
                    <th scope="col" style={{ padding: 10 }}>Estado</th>
                    <th scope="col" style={{ padding: 10, textAlign: 'center' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {resultado.data.map((compra) => (
                    <tr key={compra.idVenta} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: 10, whiteSpace: 'nowrap' }}>{fmtDate(compra.fecha)}</td>
                      <td style={{ padding: 10 }}>
                        <b>{compra.tipoDocumento === '01' ? 'Factura' : 'Boleta'}</b>
                        <span style={{ display: 'block', color: 'var(--text-muted)', marginTop: 2 }}>
                          {compra.serie}-{compra.numero}
                        </span>
                      </td>
                      <td style={{ padding: 10, textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700 }}>{fmtPEN(compra.total)}</td>
                      <td style={{ padding: 10 }}>
                        <span className={`y-chip ${compra.anulada ? 'bad' : 'ok'}`}>
                          {compra.anulada ? 'Anulada' : 'Emitida'}
                        </span>
                      </td>
                      <td style={{ padding: 10, textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                          <Link
                            to={`/cliente/comprobante/${compra.idVenta}`}
                            className="y-btn line sm"
                            aria-label={`Ver ${compra.tipoDocumento === '01' ? 'factura' : 'boleta'} ${compra.serie}-${compra.numero}`}
                          >
                            <FileText size={14} /> Ver
                          </Link>
                          <Link
                            to={`/cliente/comprobante/${compra.idVenta}?descargar=1`}
                            className="y-btn line sm"
                            aria-label={`Descargar ${compra.tipoDocumento === '01' ? 'factura' : 'boleta'} ${compra.serie}-${compra.numero}`}
                          >
                            <Download size={14} /> Descargar
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 14 }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                {resultado.total} comprobantes · Página {pagina + 1} de {totalPaginas}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="y-btn line sm" disabled={pagina === 0} onClick={() => setPagina((actual) => Math.max(0, actual - 1))}>
                  Anterior
                </button>
                <button className="y-btn line sm" disabled={pagina + 1 >= totalPaginas} onClick={() => setPagina((actual) => actual + 1)}>
                  Siguiente
                </button>
              </div>
            </div>
          </section>
        )}
        </div>
        </motion.section>
      </motion.div>,
      document.body,
    )
  );
}
