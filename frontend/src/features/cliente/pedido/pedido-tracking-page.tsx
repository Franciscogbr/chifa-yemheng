import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowRight, Ban, CheckCircle2, Clock3, ReceiptText } from 'lucide-react';
import { Loading } from '../../../components/ui';
import DishImg from '../../../components/DishImg';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { useRealtimePedido } from '../../../shared/hooks/useRealtimePedido';

import { API_URL } from '../../../lib/api-url';

interface DetalleDTO {
  id: number;
  producto: string;
  cantidad: number;
  estadoPreparacion: 'P' | 'L' | 'A';
  estadoRegistro: 'A' | 'I';
  precioUnitario: number;
  subTotal: number;
  fechaAtencion: string | null;
  pedidoComboId?: number | null;
  comboId?: number | null;
  nombreComboSnapshot?: string | null;
  comboNumeroUnidad?: number | null;
  comboImagenUrl?: string | null;
}

interface PedidoDTO {
  id: number;
  numero: string;
  mesaId: number | null;
  mesaEstado: string | null;
  estado: string;
  estadoComandaDerivado: string;
  total: number;
  facturado: 'S' | 'N';
  anulado: 'S' | 'N';
  detalles: DetalleDTO[];
}

type FilaSeguimiento =
  | { tipo: 'plato'; detalle: DetalleDTO }
  | {
    tipo: 'combo';
    id: number;
    unidad: number;
    totalUnidades: number;
    nombre: string;
    imagenUrl: string | null;
    componentesListos: number;
    totalComponentes: number;
    fechaAtencion: string | null;
  };

function crearFilasSeguimiento(detalles: DetalleDTO[]): FilaSeguimiento[] {
  const activos = detalles.filter(
    (detalle) => detalle.estadoRegistro === 'A' && detalle.estadoPreparacion !== 'A',
  );
  const componentesPorCombo = new Map<number, DetalleDTO[]>();
  for (const detalle of detalles) {
    if (detalle.pedidoComboId == null) continue;
    const componentes = componentesPorCombo.get(detalle.pedidoComboId) ?? [];
    componentes.push(detalle);
    componentesPorCombo.set(detalle.pedidoComboId, componentes);
  }

  const filas: FilaSeguimiento[] = [];
  const combosAgregados = new Set<string>();
  for (const detalle of activos) {
    if (detalle.pedidoComboId == null) {
      filas.push({ tipo: 'plato', detalle });
      continue;
    }
    const numeroUnidad = detalle.comboNumeroUnidad ?? 1;
    const clave = `${detalle.pedidoComboId}-${numeroUnidad}`;
    if (combosAgregados.has(clave)) continue;
    combosAgregados.add(clave);

    const componentes = (componentesPorCombo.get(detalle.pedidoComboId) ?? [detalle])
      .filter((componente) =>
        (componente.comboNumeroUnidad ?? 1) === numeroUnidad &&
        componente.estadoRegistro === 'A' &&
        componente.estadoPreparacion !== 'A',
      );
    const componentesListos = componentes.filter(
      (componente) => componente.estadoPreparacion === 'L',
    ).length;
    const totalUnidades = new Set(
      (componentesPorCombo.get(detalle.pedidoComboId) ?? [detalle])
        .filter((componente) => componente.estadoRegistro === 'A')
        .map((componente) => componente.comboNumeroUnidad ?? 1),
    ).size || 1;
    const fechasListas = componentes
      .filter((componente) => componente.estadoPreparacion === 'L' && componente.fechaAtencion)
      .map((componente) => componente.fechaAtencion as string)
      .sort((a, b) => Date.parse(b) - Date.parse(a));

    filas.push({
      tipo: 'combo',
      id: detalle.pedidoComboId,
      unidad: numeroUnidad,
      totalUnidades,
      nombre: detalle.nombreComboSnapshot ?? `Combo ${detalle.comboId ?? ''}`.trim(),
      imagenUrl: detalle.comboImagenUrl ?? null,
      componentesListos,
      totalComponentes: componentes.length,
      fechaAtencion: componentesListos === componentes.length && componentes.length > 0
        ? fechasListas[0] ?? null
        : null,
    });
  }
  return filas;
}

function EstadoPlato({
  estado,
  fechaAtencion,
}: {
  estado: DetalleDTO['estadoPreparacion'];
  fechaAtencion: string | null;
}) {
  const config = {
    P: { etiqueta: 'Pendiente', Icono: Clock3, color: '#925500', fondo: '#FFF7E6', borde: '#F3D69A' },
    L: { etiqueta: 'Listo', Icono: CheckCircle2, color: '#167A3D', fondo: '#EAF8EE', borde: '#BDE6C8' },
    A: { etiqueta: 'Anulado', Icono: Ban, color: '#B42318', fondo: '#FEF0EF', borde: '#F5C2BC' },
  }[estado];
  const tooltip = estado === 'L' && fechaAtencion
    ? `Listo · ${new Date(fechaAtencion).toLocaleTimeString()}`
    : config.etiqueta;

  return (
    <span
      title={tooltip}
      aria-label={`Estado del plato: ${config.etiqueta}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        padding: '6px 10px',
        border: `1px solid ${config.borde}`,
        borderRadius: 9999,
        color: config.color,
        background: config.fondo,
        fontSize: 12,
        fontWeight: 700,
        lineHeight: 1,
        whiteSpace: 'nowrap',
      }}
    >
      <config.Icono size={15} strokeWidth={2.5} aria-hidden="true" />
      {config.etiqueta}
    </span>
  );
}

export function ClientePedidoTrackingPage() {
  const { id } = useParams();
  const { token, logoutCliente } = useClienteAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [pedido, setPedido] = useState<PedidoDTO | null>(null);
  const [modalAnuladoAbierto, setModalAnuladoAbierto] = useState(false);

  const cargar = useCallback(async () => {
    if (!token || !id) return;
    try {
      const res = await fetch(`${API_URL}/cliente/pedidos/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          void logoutCliente();
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setErr(body.error ?? 'NETWORK_ERROR');
        return;
      }
      const data = (await res.json()) as PedidoDTO;
      setPedido(data);
    } finally {
      setLoading(false);
    }
  }, [id, token, logoutCliente]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (pedido?.anulado === 'S') {
      setModalAnuladoAbierto(true);
    }
  }, [pedido]);

  useRealtimePedido(pedido ? Number(id) : null, () => void cargar());

  if (loading) return <div className="y-shell" style={{ padding: 24 }}><Loading text="Cargando tu pedido…" /></div>;

  if (err || !pedido) {
    return (
      <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 480, margin: '0 auto' }}>
        <div className="y-panel" style={{ padding: 24, textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>No se encontró tu pedido</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>{err === 'NO_PARTICIPANTE' ? 'No participas de esta comanda.' : err ?? 'Inténtalo de nuevo.'}</p>
          <Link className="y-btn line" to="/cliente/inicio" style={{ marginTop: 16, display: 'inline-flex' }}>Volver</Link>
        </div>
      </div>
    );
  }

  const activos = pedido.detalles.filter((d) => d.estadoRegistro === 'A' && d.estadoPreparacion !== 'A');
  const filasSeguimiento = crearFilasSeguimiento(pedido.detalles);

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 480, margin: '0 auto' }}>
      <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="pedido-hero-title">
        <div className="y-flow-hero__content">
          <span className="y-flow-hero__eyebrow">
            {pedido.mesaId ? `Mesa ${pedido.mesaId}` : 'Seguimiento de pedido'}
          </span>
          <h1 id="pedido-hero-title" className="y-flow-hero__title">Mis pedidos</h1>
          <p className="y-flow-hero__description">
            Consulta el estado de cada plato y sigue tu pedido en tiempo real.
          </p>
        </div>
      </section>
      <div className="y-panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
          <h2 className="font-d" style={{ margin: 0, fontSize: 20 }}>Detalle de tu pedido</h2>
        </div>

        {pedido.anulado === 'S' && (
          <div className="y-banner" style={{ marginBottom: 12, background: '#FEF0EF', color: '#B42318', borderColor: '#F5C2BC' }}>
            Tu pedido fue anulado.
          </div>
        )}

        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
             {filasSeguimiento.map((fila) => fila.tipo === 'plato' ? (
               <div
                 key={fila.detalle.id}
                 className="y-line"
                 style={{
                   alignItems: 'center',
                   gap: 12,
                   padding: '10px 12px',
                   border: '1px solid var(--line2)',
                   borderRadius: 14,
                   background: 'var(--surface-lowest)',
                 }}
               >
                 <DishImg alt={fila.detalle.producto} style={{ width: 44, height: 44, borderRadius: 10 }} />
                 <div style={{ flex: 1 }}>
                   <b style={{ fontSize: 13 }}>{fila.detalle.producto}</b>
                   <div style={{ fontSize: 11, color: 'var(--muted)' }}>x{fila.detalle.cantidad}</div>
                 </div>
                 <EstadoPlato
                   estado={fila.detalle.estadoPreparacion}
                   fechaAtencion={fila.detalle.fechaAtencion}
                 />
               </div>
             ) : (
               <div
                 key={`combo-${fila.id}-${fila.unidad}`}
                 className="y-line"
                 style={{
                   alignItems: 'center',
                   gap: 12,
                   padding: '10px 12px',
                   border: '1px solid var(--line2)',
                   borderRadius: 14,
                   background: 'var(--surface-lowest)',
                 }}
               >
                 <DishImg
                   src={fila.imagenUrl}
                   alt={fila.nombre}
                   style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover' }}
                 />
                 <div style={{ flex: 1 }}>
                   <b style={{ fontSize: 13 }}>{fila.nombre}</b>
                   <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                     {fila.totalUnidades > 1 && `Unidad ${fila.unidad} de ${fila.totalUnidades} · `}
                     {fila.componentesListos} de {fila.totalComponentes} productos listos
                   </div>
                 </div>
                 <EstadoPlato
                   estado={fila.componentesListos === fila.totalComponentes ? 'L' : 'P'}
                   fechaAtencion={fila.fechaAtencion}
                 />
               </div>
             ))}
            {activos.length === 0 && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Sin platos pendientes de servir.</div>}
          </div>
        </div>

      </div>
      {pedido.mesaId != null && (
        <Link className="y-cliente-cart-next" to="/cliente/mi-consumo">
          <ReceiptText size={19} aria-hidden="true" />
          <span>Ver cuenta</span>
          <ArrowRight size={20} aria-hidden="true" />
        </Link>
      )}

      {modalAnuladoAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="anulado-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(20, 16, 15, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            zIndex: 1000,
          }}
        >
          <div
            className="y-panel"
            style={{
              width: '100%',
              maxWidth: 360,
              padding: 24,
              textAlign: 'center',
              background: 'var(--surface-lowest)',
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: '#FEF0EF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
                color: '#B42318',
              }}
              aria-hidden="true"
            >
              <Ban size={28} strokeWidth={2} />
            </div>
            <h2 id="anulado-modal-title" style={{ margin: '0 0 8px', fontSize: 18 }}>
              Pedido anulado
            </h2>
            <p style={{ margin: '0 0 24px', color: 'var(--muted)', fontSize: 14 }}>
              Tu pedido de la mesa fue anulado. Puedes volver a iniciar una reserva.
            </p>
            <button
              type="button"
              className="y-btn y-btn-hero"
              style={{ width: '100%' }}
              onClick={() => {
                setModalAnuladoAbierto(false);
                navigate('/cliente/inicio', { replace: true });
              }}
            >
              Aceptar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
