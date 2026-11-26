import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loading } from '../../../components/ui';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { useCart } from '../../../contexts/CartContext';
import { API_URL } from '../../../lib/api-url';

export function ClienteMiMesaPage() {
  const { mesaId } = useCart();
  const { token, logoutCliente } = useClienteAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;

    if (!mesaId || !token) {
      navigate('/cliente/mi-consumo', { replace: true });
      return () => { cancelado = true; };
    }

    const cargarSeguimiento = async () => {
      try {
        const response = await fetch(
          `${API_URL}/cliente/pedidos/comanda?mesaId=${Number(mesaId)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (response.status === 401) {
          if (!cancelado) void logoutCliente();
          return;
        }
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? 'No se pudo consultar la comanda de la mesa.');
        }

        const comanda: unknown = await response.json();
        const pedidoId = typeof comanda === 'object' && comanda !== null && 'id' in comanda
          ? comanda.id
          : null;
        if (cancelado) return;

        if (typeof pedidoId === 'number' && Number.isSafeInteger(pedidoId) && pedidoId > 0) {
          navigate(`/cliente/pedido/${pedidoId}`, { replace: true });
        } else {
          navigate('/cliente/mi-consumo', { replace: true });
        }
      } catch (requestError) {
        if (!cancelado) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'No se pudo consultar el seguimiento de la mesa.',
          );
        }
      } finally {
        if (!cancelado) setLoading(false);
      }
    };

    void cargarSeguimiento();
    return () => { cancelado = true; };
  }, [mesaId, token, logoutCliente, navigate]);

  if (loading) {
    return <div className="y-shell" style={{ padding: 24 }}><Loading text="Buscando tu pedido…" /></div>;
  }

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 480, margin: '0 auto' }}>
      <section className="y-panel" style={{ padding: 24, textAlign: 'center' }} role="alert">
        <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>No se pudo abrir el seguimiento</h1>
        <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>{error}</p>
        <Link className="y-btn line" to="/cliente/mi-consumo">Ver cuenta</Link>
      </section>
    </div>
  );
}
