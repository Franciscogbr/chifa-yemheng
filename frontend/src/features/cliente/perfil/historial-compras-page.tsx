import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, FileText, RefreshCw } from 'lucide-react';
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

  return (
    <div className="y-shell">
      <main className="y-cliente-page">
        <div className="y-head">
          <Link to="/cliente/perfil" className="y-icon-btn" aria-label="Volver al perfil"><ArrowLeft size={18} /></Link>
          <h2 className="font-d" style={{ margin: 0, fontSize: 22 }}>Historial de boletas</h2>
          <button
            type="button"
            className="y-btn line sm"
            onClick={() => setActualizacion((value) => value + 1)}
            disabled={loading}
            aria-label="Actualizar historial de boletas"
          >
            <RefreshCw size={14} /> Actualizar
          </button>
        </div>
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="compras-title">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Tus comprobantes</span>
            <h1 id="compras-title" className="y-flow-hero__title">Historial de boletas.</h1>
            <p className="y-flow-hero__description">Consulta tus boletas y facturas asociadas a esta cuenta.</p>
          </div>
        </section>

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
          <section className="y-panel" aria-label="Comprobantes de compras" style={{ padding: 16 }}>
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
      </main>
    </div>
  );
}
