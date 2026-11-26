import { useCallback, useEffect, useState } from 'react';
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
  const [loading, setLoading] = useState(true);
  const [mesaReservada, setMesaReservada] = useState(false);
  const [mensajeMesaReservada, setMensajeMesaReservada] = useState<string | null>(null);
  const [scannerMesaAbierto, setScannerMesaAbierto] = useState(false);
  const [errorAtencion, setErrorAtencion] = useState<string | null>(null);
  const [estadoAtencion, setEstadoAtencion] = useState<EstadoAtencion>('ESPERANDO_MOZO');
  const [mesaAtencionId, setMesaAtencionId] = useState<number | null>(null);
  const [cargandoAtencion, setCargandoAtencion] = useState(false);
  const [reintentoAtencion, setReintentoAtencion] = useState(0);

  const abrirMenuMesa = useCallback((mesaEscaneada: MesaInfo, reservaSeleccionada: number | null = null) => {
    limpiarVisitaSesion(cliente?.id);
    if (cliente?.id != null && mesaEscaneada.qr) {
      guardarQrMesa(cliente.id, String(mesaEscaneada.id), mesaEscaneada.qr);
    }
    setMesaId(String(mesaEscaneada.id));
    setReservaId(reservaSeleccionada);
    marcarQrValidado();
    guardarModoCliente('local');
    navigate('/cliente/menu');
  }, [cliente?.id, navigate, setMesaId, setReservaId]);

  useEffect(() => {
    if (!id) {
      setErr('Mesa no especificada.');
      setLoading(false);
      return;
    }
    let cancelado = false;
    setLoading(true);
    setErr('');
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
              const joinResponse = await fetch(`${API_URL}/cliente/pedidos/reserva/unirse-qr`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ mesaId: data.id }),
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
            } else if (reservaPropia.situacion === 'C') {
              setMesaId('');
              limpiarModoCliente();
              limpiarQrValidado();
              setMensajeMesaReservada('El personal debe registrar tu llegada antes de continuar. Luego vuelve a escanear el QR.');
              setMesaReservada(true);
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
      .catch((err) => {
        setErr(mensajeError(err.error) || 'Error al cargar la mesa. Inténtalo de nuevo.');
      })
      .finally(() => {
        if (!cancelado) setLoading(false);
      });
    return () => {
      cancelado = true;
    };
  }, [abrirMenuMesa, id, cliente, navigate, reservaAtencionValida, setMesaId, setReservaId, token]);

  useEffect(() => {
    if (!reservaAtencionValida) return;
    if (!cliente || !token) {
      setErrorAtencion('Inicia sesión con la cuenta asociada a esta reserva para consultar la solicitud.');
      return;
    }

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
  }, [cliente, navigate, reintentoAtencion, reservaAtencionId, reservaAtencionValida, token]);

  if (loading) {
    return <Loading text="Identificando tu mesa…" />;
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
