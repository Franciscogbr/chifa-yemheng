import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import { Loading } from '../../../components/ui';
import { ComprobanteFactura } from '../../staff/caja/ComprobanteFactura';
import { ComprobanteTicket } from '../../staff/caja/ComprobanteTicket';
import type { ComprobanteData } from '../../../shared/types/comprobante';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { API_URL } from '../../../lib/api-url';

export function ClienteComprobantePage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { token } = useClienteAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<ComprobanteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo === '/cliente/mi-consumo'
    ? '/cliente/mi-consumo'
    : '/cliente/compras';

  useEffect(() => {
    if (!token || !id) return;
    let vigente = true;
    setLoading(true);
    setData(null);
    setError(null);
    fetch(`${API_URL}/cliente/pedidos/${id}/comprobante`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? 'No se pudo cargar el comprobante.');
        }
        return res.json() as Promise<ComprobanteData>;
      })
      .then((comprobante) => {
        if (vigente) setData(comprobante);
      })
      .catch((e: unknown) => {
        if (vigente) setError(e instanceof Error ? e.message : 'No se pudo cargar el comprobante.');
      })
      .finally(() => {
        if (vigente) setLoading(false);
      });

    return () => {
      vigente = false;
    };
  }, [token, id]);

  if (loading) {
    return <div className="y-shell" style={{ padding: 24 }}><Loading text="Cargando comprobante…" /></div>;
  }

  if (error || !data) {
    return (
      <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 480, margin: '0 auto' }}>
        <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
          <Receipt size={32} style={{ marginBottom: 12 }} />
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>Comprobante no disponible</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>
            {error || 'No se encontró el comprobante.'}
          </p>
          <Link className="y-btn line" to="/cliente/compras" style={{ marginTop: 16, display: 'inline-flex' }}>
            Volver a mis comprobantes
          </Link>
        </div>
      </div>
    );
  }

  const onClose = () => navigate(returnTo);
  const autoDownload = searchParams.get('descargar') === '1';
  return data.venta?.['tipodocumento'] === '01' ? (
    <ComprobanteFactura data={data} onClose={onClose} autoDownload={autoDownload} />
  ) : (
    <ComprobanteTicket data={data} onClose={onClose} autoDownload={autoDownload} />
  );
}
