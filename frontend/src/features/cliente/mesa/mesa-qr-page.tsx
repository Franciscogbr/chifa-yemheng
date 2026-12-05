import { useCallback, useEffect, useState } from 'react';
import { ChefHat, ClipboardCheck, ScanLine, ShoppingCart, Smile } from 'lucide-react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useCart } from '../../../contexts/CartContext';
import { Loading } from '../../../components/ui';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { useClienteAuth } from '../auth/cliente-auth-context';
import {
  guardarModoCliente,
  limpiarModoCliente,
  limpiarQrValidado,
  marcarQrValidado,
} from '../auth/cliente-mode';
import { guardarQrMesa, limpiarVisitaSesion } from '../consumo/visita-session';
import { prepararEscaneoPedidoQr, verificarUbicacionPedidoQr } from './qr-order-location';
import { mensajeError } from '../../../shared/errors';

import { API_URL } from '../../../lib/api-url';

interface MesaInfo {
  id: number;
  numero: string;
  ambiente: string;
  capacidad: number;
  estadoOperativo: string;
  qr: string | null;
  comensales?: number;
  tieneReservaActivaHoy?: boolean;
}

type EstadoAtencion =
  | 'ESPERANDO_MOZO'
  | 'PEDIDO_TOMADO'
  | 'RESERVA_CANCELADA'
  | 'ATENCION_NO_DISPONIBLE';

interface RespuestaAtencion {
  error?: string;
  reservaId?: number | null;
  canal?: 'QR' | 'MOZO';
  mesaId?: number;
  estado?: EstadoAtencion;
  pedidoId?: number | null;
}

export function MesaQrGuide() {
  const pasos = [
    { numero: '01', icono: ScanLine, titulo: 'Escanea la mesa', texto: 'Cada mesa tiene un código QR. Escanéalo con la cámara de tu celular.' },
    { numero: '02', icono: ClipboardCheck, titulo: 'Elige tus platos', texto: 'Consulta la carta, combina productos o agrega un combo disponible.' },
    { numero: '03', icono: ShoppingCart, titulo: 'Envía el pedido', texto: 'Revisa tu selección e inicia sesión para que la comanda llegue a cocina.' },
    { numero: '04', icono: ChefHat, titulo: 'Cocina tu pedido', texto: 'El equipo prepara lo solicitado y lo entrega en tu mesa.' },
    { numero: '05', icono: Smile, titulo: 'Disfruta', texto: 'Puedes seguir el estado de tu comanda y solicitar la cuenta cuando termines.' },
  ];

  return (
    <div className="y-shell">
      <main className="y-cliente-page">
        <section className="y-flow-hero y-cliente-flow-hero" aria-labelledby="qr-guide-title">
          <div className="y-flow-hero__body">
            <div className="y-flow-hero__content">
              <span className="y-flow-hero__eyebrow"><ScanLine size={14} /> Pedido en mesa</span>
              <h1 id="qr-guide-title" className="y-flow-hero__title">Escanea, elige y disfruta.</h1>
              <p className="y-flow-hero__description">
                Así funciona el pedido desde la mesa.
              </p>
            </div>
          </div>
        </section>
        <section className="y-guest-content" aria-label="Proceso para pedir desde el QR">
          <div className="y-guest-section-heading">
            <span className="y-cliente-kicker">Cómo pedir</span>
            <h2>El proceso completo</h2>
            <p>El QR identifica tu mesa. Iniciar sesión se solicita únicamente cuando vas a agregar o enviar un pedido.</p>
          </div>
          <div className="y-guest-steps y-qr-guide-steps">
            {pasos.map((paso) => {
              const Icono = paso.icono;
              return (
                <article key={paso.numero} className="y-panel y-guest-step">
                  <span className="y-guest-step__icon"><Icono size={23} /></span>
                  <span className="y-guest-step__number">{paso.numero}</span>
                  <h2>{paso.titulo}</h2>
                  <p>{paso.texto}</p>
                </article>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}

export default function MesaQrPage() {
  const { id } = useParams();
  const { setMesaId, setReservaId } = useCart();
  const { cliente, token } = useClienteAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const reservaAtencionId = Number(searchParams.get('reserva'));
  const reservaAtencionValida = Number.isSafeInteger(reservaAtencionId) && reservaAtencionId > 0;
  const [mesa, setMesa] = useState<MesaInfo | null>(null);
  const [err, setErr] = useState<string>('');
  const [errorUbicacionQr, setErrorUbicacionQr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ubicacionQrValidada, setUbicacionQrValidada] = useState(false);
  const [reintentarUbicacion, setReintentarUbicacion] = useState(0);
  const [mesaReservada, setMesaReservada] = useState(false);
  const [mensajeMesaReservada, setMensajeMesaReservada] = useState<string | null>(null);
  const [scannerMesaAbierto, setScannerMesaAbierto] = useState(false);
  const [errorAtencion, setErrorAtencion] = useState<string | null>(null);
  const [estadoAtencion, setEstadoAtencion] = useState<EstadoAtencion>('ESPERANDO_MOZO');
  const [mesaAtencionId, setMesaAtencionId] = useState<number | null>(null);
  const [cargandoAtencion, setCargandoAtencion] = useState(false);
  const [reintentoAtencion, setReintentoAtencion] = useState(0);

  const abrirMenuMesa = useCallback((mesaEscaneada: MesaInfo, reservaSeleccionada: number | null = null) => {
    if (!cliente || !token) {
      navigate(`/cliente/login?mesa=${encodeURIComponent(id ?? '')}`);
      return;
    }

    limpiarVisitaSesion(cliente?.id);
    if (mesaEscaneada.qr) {
      guardarQrMesa(cliente.id, String(mesaEscaneada.id), mesaEscaneada.qr);
    }
    setMesaId(String(mesaEscaneada.id));
    setReservaId(reservaSeleccionada);
    marcarQrValidado();
    guardarModoCliente('local');
    navigate('/cliente/menu');
  }, [cliente?.id, id, navigate, setMesaId, setReservaId, token]);

  useEffect(() => {
    if (!id) {
      setErr('Mesa no especificada.');
      setLoading(false);
      return;
    }
    let cancelado = false;
    setLoading(true);
    setErr('');
    setErrorUbicacionQr(false);
    setUbicacionQrValidada(false);
    setMesaReservada(false);
    setMensajeMesaReservada(null);

    fetch(`${API_URL}/mesas/by-qr?codigo=${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error('QR Error ' + res.status + ': ' + errBody);
        }
        const data = await res.json();

        if (cancelado) return;

        const ubicacionQr = cliente && token
          ? await verificarUbicacionPedidoQr(token)
          : undefined;
        if (cancelado) return;
        setUbicacionQrValidada(Boolean(ubicacionQr));
        setMesa(data);

        if (reservaAtencionValida) {
          limpiarVisitaSesion(cliente?.id);
          setMesaId(String(data.id));
          marcarQrValidado();
          guardarModoCliente('local');
        } else if (data.tieneReservaActivaHoy === true) {
          if (!cliente || !token) {
            setMesaId('');
            limpiarModoCliente();
            limpiarQrValidado();
            setMensajeMesaReservada('Inicia sesión para unirte a la comanda de esta reserva.');
            setMesaReservada(true);
          } else {
            const unirseComanda = async () => {
              if (!ubicacionQr) throw new Error('UBICACION_REQUERIDA');
              const joinResponse = await fetch(`${API_URL}/cliente/pedidos/reserva/unirse-qr`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ mesaId: data.id, ubicacion: ubicacionQr }),
              });
              const joinBody = await joinResponse.json().catch(() => ({})) as {
                error?: string;
                reservaId?: number;
              };
              if (cancelado) return;
              if (!joinResponse.ok || !joinBody.reservaId) {
                if (
                  joinBody.error === 'RESERVA_COMANDA_NO_DISPONIBLE' &&
                  data.estadoOperativo === 'LIBRE'
                ) {
                  abrirMenuMesa(data);
                  return;
                }
                setMesaId('');
                limpiarModoCliente();
                limpiarQrValidado();
                setMensajeMesaReservada(
                  joinBody.error === 'RESERVA_COMANDA_NO_DISPONIBLE'
                    ? 'Si esta es tu reserva, entra desde “Mis reservas” para continuar. Si quieres usar otra mesa, escanea su código QR.'
                    : 'No pudimos unirte a la comanda. Vuelve a intentarlo o pide ayuda al personal.',
                );
                setMesaReservada(true);
                return;
              }
              abrirMenuMesa(data, joinBody.reservaId);
            };

            const reservasResponse = await fetch(`${API_URL}/cliente/reservas`, {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            });
            if (cancelado) return;
            const reservasBody = reservasResponse.ok
              ? await reservasResponse.json() as
                | { data?: Array<{
                    id_reserva: number;
                    id_mesa?: number | null;
                    situacion?: string | null;
                    canal_atencion?: string | null;
                    pedido_id?: number | null;
                    pedido_cerrado?: boolean;
                  }> }
                | Array<{
                    id_reserva: number;
                    id_mesa?: number | null;
                    situacion?: string | null;
                    canal_atencion?: string | null;
                    pedido_id?: number | null;
                    pedido_cerrado?: boolean;
                  }>
              : [];
            const reservas = Array.isArray(reservasBody) ? reservasBody : (reservasBody.data ?? []);
            const reservaPropia = reservas.find((reserva) =>
              Number(reserva.id_mesa) === Number(data.id) &&
              ['C', 'A'].includes(String(reserva.situacion)) &&
              reserva.pedido_cerrado !== true,
            );
            if (!reservaPropia) {
              await unirseComanda();
            } else if (reservaPropia.canal_atencion === 'QR' && reservaPropia.pedido_id) {
              await unirseComanda();
            } else {
              const atencionResponse = await fetch(`${API_URL}/cliente/pedidos/reserva/atencion`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  mesaId: data.id,
                  reservaId: reservaPropia.id_reserva,
                  canal: 'QR',
                  ubicacion: ubicacionQr,
                }),
              });
              const atencionBody = await atencionResponse.json().catch(() => ({})) as RespuestaAtencion;
              if (cancelado) return;
              if (!atencionResponse.ok || !atencionBody.reservaId) {
                setMesaId('');
                limpiarModoCliente();
                limpiarQrValidado();
                setMensajeMesaReservada(
                  atencionBody.error === 'RESERVA_CANAL_YA_ELEGIDO'
                    ? 'Esta reserva ya tiene otro canal de atención seleccionado. Continúa desde Mis reservas o consulta al personal.'
                    : atencionBody.error === 'MESA_OCUPADA'
                      ? 'La mesa asignada está ocupada. Continúa desde Mis reservas para elegir otra mesa.'
                    : 'No se pudo continuar con esta reserva. Consulta a nuestro personal.',
                );
                setMesaReservada(true);
                return;
              }
              abrirMenuMesa(data, atencionBody.reservaId);
            }
          }
        } else {
          abrirMenuMesa(data);
        }
      })
      .catch((error: unknown) => {
        const codigo = error instanceof Error ? error.message : '';
        const ubicacionRequerida = codigo.startsWith('UBICACION_')
          || codigo === 'FUERA_DE_RANGO_QR'
          || codigo === 'RADIO_PEDIDO_QR_NO_CONFIGURADO';
        setErrorUbicacionQr(ubicacionRequerida);
        setErr(ubicacionRequerida
          ? mensajeError(codigo)
          : 'Error al cargar la mesa. Inténtalo de nuevo.');
      })
      .finally(() => {
        if (!cancelado) setLoading(false);
      });
    return () => {
      cancelado = true;
    };
  }, [abrirMenuMesa, id, cliente, navigate, reintentarUbicacion, reservaAtencionValida, setMesaId, setReservaId, token]);

  useEffect(() => {
    if (!reservaAtencionValida) return;
    if (!cliente || !token) {
      setErrorAtencion('Inicia sesión con la cuenta asociada a esta reserva para consultar la solicitud.');
      return;
    }
    if (!ubicacionQrValidada) return;

    let cancelado = false;
    let temporizador: number | undefined;

    const consultar = async () => {
      setCargandoAtencion(true);
      try {
        const response = await fetch(
          `${API_URL}/cliente/pedidos/reserva/${reservaAtencionId}/atencion`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const body = await response.json().catch(() => ({})) as RespuestaAtencion;
        if (!response.ok) {
          if (response.status < 500) {
            if (!cancelado) {
              setEstadoAtencion('ATENCION_NO_DISPONIBLE');
              setErrorAtencion('No encontramos una solicitud activa para esta reserva.');
            }
            return;
          }
          throw new Error(body.error ?? 'No se pudo consultar la solicitud al mozo.');
        }
        if (cancelado) return;

        setEstadoAtencion(body.estado ?? 'ATENCION_NO_DISPONIBLE');
        setMesaAtencionId(body.mesaId ?? null);
        setErrorAtencion(null);

        if (body.estado === 'PEDIDO_TOMADO' && body.pedidoId) {
          navigate(`/cliente/pedido/${body.pedidoId}`, { replace: true });
          return;
        }
        if (body.estado !== 'ESPERANDO_MOZO') return;
      } catch (error) {
        if (!cancelado) {
          setErrorAtencion(
            error instanceof Error ? error.message : 'No se pudo consultar la solicitud al mozo.',
          );
        }
      } finally {
        if (!cancelado) setCargandoAtencion(false);
      }

      if (!cancelado) {
        temporizador = window.setTimeout(() => void consultar(), 5000);
      }
    };

    void consultar();
    return () => {
      cancelado = true;
      if (temporizador !== undefined) window.clearTimeout(temporizador);
    };
  }, [cliente, navigate, reintentoAtencion, reservaAtencionId, reservaAtencionValida, token, ubicacionQrValidada]);

  if (loading) {
    return <Loading text="Verificando la mesa y tu cercanía al local…" />;
  }
  if (errorUbicacionQr) {
    return (
      <div style={{ padding: 24, maxWidth: 420, margin: '0 auto' }}>
        <div style={{ padding: 24, textAlign: 'center' }}>
          <p role="alert" style={{ color: '#b42318', fontWeight: 600 }}>{err}</p>
          <button
            type="button"
            onClick={() => setReintentarUbicacion((value) => value + 1)}
            style={{ marginTop: 16 }}
          >
            Reintentar verificación
          </button>
        </div>
      </div>
    );
  }
  if (reservaAtencionValida) {
    return (
      <div style={{padding: '24px 16px 140px', maxWidth: 420, margin: '0 auto'}}>
        <div role="status" style={{padding: 26, textAlign: 'center', background: 'var(--surface-lowest)'}}>
          <h1 style={{fontSize: 28, margin: '0 0 12px'}}>Solicitud al mozo</h1>
          <p style={{color: 'var(--muted)', fontSize: 14}}>
            Mesa {mesa?.numero ?? mesaAtencionId ?? 'asignada a tu reserva'}
          </p>
          {estadoAtencion === 'ESPERANDO_MOZO' ? (
            <p>Esperando que un mozo tome tu pedido. Esta pantalla se actualizará automáticamente.</p>
          ) : estadoAtencion === 'RESERVA_CANCELADA' ? (
            <p>La reserva fue cancelada. Contacta al personal para recibir ayuda.</p>
          ) : (
            <p>Ya no podemos continuar esta solicitud. Contacta al personal para recibir ayuda.</p>
          )}
          {cargandoAtencion && <p aria-live="polite">Actualizando solicitud…</p>}
          {errorAtencion && <p role="alert" style={{color: '#b42318'}}>{errorAtencion}</p>}
          {errorAtencion && (
            <button
              type="button"
              onClick={() => setReintentoAtencion((value) => value + 1)}
              className="mt-3 rounded-lg border px-4 py-2"
            >
              Volver a intentar
            </button>
          )}
          <p style={{color: 'var(--muted)', fontSize: 12, marginTop: 16}}>
            Cuando el mozo abra la comanda, te llevaremos al seguimiento del pedido.
          </p>
        </div>
      </div>
    );
  }
  if (err || !mesa) {
    return (
      <div style={{padding: 24, maxWidth: 420, margin: '0 auto'}}>
        <div style={{padding: 24, textAlign: 'center'}}>
          <p style={{color: 'var(--rose-soft, #ffb4ab)', fontWeight: 600}}>{err || 'Mesa no encontrada.'}</p>
          <Link to="/cliente/login" style={{marginTop: 16, display: 'inline-block'}}>Volver al login</Link>
        </div>
      </div>
    );
  }

  if (mesaReservada) {
    return (
      <>
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="mesa-reservada-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl"
          >
            <h1 id="mesa-reservada-title" className="font-d text-2xl font-bold text-[#7F1518]">
              Mesa {mesa.numero} reservada
            </h1>
            <p className="my-4 text-sm text-gray-600">
              {mensajeMesaReservada ?? 'Si esta es tu reserva, entra desde “Mis reservas” para continuar. Para usar otra mesa, escanea su código QR.'}
            </p>
            <div className="flex flex-col justify-center gap-2 sm:flex-row">
              <Link
                to="/cliente/reservas"
                className="rounded-lg bg-[#7F1518] px-4 py-2 font-semibold text-white"
              >
                Ir a mis reservas
              </Link>
              <button
                type="button"
                className="rounded-lg border border-gray-300 px-4 py-2 font-semibold text-gray-700"
                onClick={() => setScannerMesaAbierto(true)}
              >
                Escanear otra mesa
              </button>
            </div>
          </section>
        </div>
        <QrScannerModal
          open={scannerMesaAbierto}
          onClose={() => setScannerMesaAbierto(false)}
          beforeOpen={() => prepararEscaneoPedidoQr(token)}
          onScan={(_mesaId, _ambiente, codigoQr) => {
            setScannerMesaAbierto(false);
            navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
          }}
        />
      </>
    );
  }

  return (
    <div style={{padding: '24px 16px 140px', maxWidth: 420, margin: '0 auto'}}>
      <div style={{padding: 26, textAlign: 'center', background: 'radial-gradient(300px 200px at 50% 0,rgba(166,30,34,0.12),transparent),var(--surface-lowest)'}}>
        <h1 style={{fontSize: 24, margin: '0 0 8px'}}>Abriendo el menú de {mesa.numero}…</h1>
        <p role="status" style={{color: 'var(--muted)', fontSize: 13, margin: 0}}>
          Ya identificamos tu mesa.
        </p>
      </div>
    </div>
  );
}
