import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { CalendarDays, LoaderCircle, MapPin, QrCode, Truck, UtensilsCrossed, X } from 'lucide-react';
import { PageHero } from '../../../components/PageHero';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { useCart } from '../../../contexts/CartContext';
import { useClienteAuth } from '../auth/cliente-auth-context';
import { guardarModoCliente, useModoCliente } from '../auth/cliente-mode';
import { verificarUbicacionPedidoQr } from '../mesa/qr-order-location';
import { mensajeError } from '../../../shared/errors';

function limpiarQrValidado(): void {
  sessionStorage.removeItem('chifa.cliente.mesa.qr-validado');
}

export function ClienteHubPage() {
  const { mesaId, setMesaId, clear } = useCart();
  const navigate = useNavigate();
  const { token } = useClienteAuth();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [modalUbicacionOpen, setModalUbicacionOpen] = useState(false);
  const [verificandoUbicacion, setVerificandoUbicacion] = useState(false);
  const [errorUbicacion, setErrorUbicacion] = useState<string | null>(null);
  const modo = useModoCliente();
  const modalLocalMostrado = useRef(false);

  function elegirCasa() {
    setMesaId('');
    clear();
    limpiarQrValidado();
    guardarModoCliente('casa');
  }

  /**
   * "Estoy en el local": SIEMPRE se exige escaneo QR. Nunca se entra directo,
   * aunque ya haya una mesa guardada de una sesión previa.
   */
  function elegirLocal() {
    setMesaId('');
    clear();
    modalLocalMostrado.current = true;
    setErrorUbicacion(null);
    setModalUbicacionOpen(true);
    void verificarUbicacionYContinuar();
  }

  /**
   * Si ya hay modo 'local' pero no hay mesaId (restaurado de sessionStorage
   * sin escaneo en esta sesión), se abre el scanner automáticamente.
   */
  useEffect(() => {
    if (modo === 'local' && !mesaId && !modalLocalMostrado.current) {
      modalLocalMostrado.current = true;
      setModalUbicacionOpen(true);
      void verificarUbicacionYContinuar();
    }
  }, [modo, mesaId]);

  useEffect(() => {
    if (!modalUbicacionOpen) return;
    const alEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !verificandoUbicacion) {
        setModalUbicacionOpen(false);
        setErrorUbicacion(null);
      }
    };
    window.addEventListener('keydown', alEscape);
    return () => window.removeEventListener('keydown', alEscape);
  }, [modalUbicacionOpen, verificandoUbicacion]);

  async function verificarUbicacionYContinuar() {
    setErrorUbicacion(null);
    setVerificandoUbicacion(true);
    try {
      if (!token) throw new Error('UBICACION_VALIDACION_FALLIDA');
      await verificarUbicacionPedidoQr(token);
      setModalUbicacionOpen(false);
      setScannerOpen(true);
    } catch (error) {
      setErrorUbicacion(error instanceof Error ? error.message : 'UBICACION_VALIDACION_FALLIDA');
    } finally {
      setVerificandoUbicacion(false);
    }
  }

  function cerrarModalUbicacion() {
    if (verificandoUbicacion) return;
    setModalUbicacionOpen(false);
    setErrorUbicacion(null);
  }

  const requiereActivarUbicacion = [
    'UBICACION_PERMISO_DENEGADO',
    'UBICACION_NO_DISPONIBLE',
    'UBICACION_TIMEOUT',
  ].includes(errorUbicacion ?? '');

  return (
    <div className="y-shell">
      <main className={`y-cliente-page${!modo ? ' y-cliente-page--selector' : ''}`}>
        {modo && (
          <PageHero
            className="y-cliente-flow-hero"
            titleId="cliente-home-title"
            eyebrow="Chifa Yemheng"
            title={
              modo === 'local'
                ? (mesaId ? `Mesa ${mesaId} identificada` : 'Estoy en el local')
                : 'No estoy en el local'
            }
            description={
              modo === 'local'
                ? mesaId
                  ? 'Consulta el menú, arma tu pedido y revisa la comanda de esta mesa.'
                  : 'Escanea el QR de tu mesa para continuar.'
                : 'Pide delivery desde casa o consulta tus reservas.'
            }
          />
        )}

        {!modo && (
          <section className="y-cliente-selector" aria-labelledby="cliente-secciones-title">
            <PageHero
              className="y-cliente-flow-hero"
              image="/img/fachada-yemheng.webp"
              titleId="cliente-secciones-title"
              eyebrow="Elige tu experiencia"
              title="¿Dónde estás hoy?"
              description="Cuéntanos si estás en el local o en casa y te mostramos lo que puedes hacer."
            />
            <div className="y-tiles y-cliente-tiles y-cliente-selector__tiles">
              <button
                type="button"
                className="y-tile y-cliente-selector__tile"
                onClick={elegirLocal}
                style={{ color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
              >
                <div className="ic"><QrCode size={20} /></div>
                <b>Estoy en el local</b>
                <span>
                  Acércate al local y escanea el QR de tu mesa para ver el menú y hacer tu pedido.
                </span>
              </button>
              <button
                type="button"
                className="y-tile y-cliente-selector__tile"
                onClick={elegirCasa}
                style={{ color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
              >
                <div className="ic"><MapPin size={20} /></div>
                <b>No estoy en el local</b>
                <span>
                  Pide delivery desde casa o consulta tus reservas.
                </span>
              </button>
            </div>
          </section>
        )}

        {modo === 'local' && (
          <section aria-label="Opciones en el local">
            <div className="y-tiles y-cliente-tiles">
              {mesaId ? (
                <Link to="/cliente/menu" className="y-tile">
                  <div className="ic"><UtensilsCrossed size={20} /></div>
                  <b>Ver menú</b>
                  <span>Elige platos para agregar a la comanda.</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className="y-tile"
                  onClick={elegirLocal}
                  style={{ color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                >
                  <div className="ic"><QrCode size={20} /></div>
                  <b>Escanear QR de mesa</b>
                  <span>Acércate al local. Primero comprobaremos tu ubicación y luego podrás escanear tu mesa.</span>
                </button>
              )}
              {mesaId && (
                <Link to="/cliente/mi-consumo" className="y-tile">
                  <div className="ic"><QrCode size={20} /></div>
                  <b>Mi comanda</b>
                  <span>Consulta los platos y el estado de tu consumo.</span>
                </Link>
              )}
            </div>
          </section>
        )}

        {modo === 'casa' && (
          <section aria-labelledby="cliente-casa-title">
            <div className="y-cliente-section-heading" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                <span className="y-cliente-kicker">Chifa Yemheng</span>
                <h2 id="cliente-casa-title" className="font-d">
                  ¡Qué gusto tenerte por aquí!
                </h2>
              </div>
            </div>
            <p>Disfruta el sabor de Yemheng desde casa o ven a compartir con nosotros. ¿Cómo te gustaría disfrutarlo hoy?</p>
            <div className="y-tiles y-cliente-tiles y-cliente-casa-options" aria-label="Opciones disponibles">
              <Link to="/cliente/delivery" className="y-tile y-cliente-info-card y-cliente-home-info-card y-cliente-home-info-card--delivery">
                <div className="ic"><Truck size={20} /></div>
                <b>Delivery a tu ritmo</b>
                <span>Explora la carta, elige tus platos favoritos y recibe tu pedido en la dirección que indiques.</span>
                <small>El estado de tu pedido estará disponible para seguimiento.</small>
              </Link>
              <Link to="/cliente/reservas" className="y-tile y-cliente-info-card y-cliente-home-info-card y-cliente-home-info-card--reservation">
                <div className="ic"><CalendarDays size={20} /></div>
                <b>Tu próxima visita</b>
                <span>Consulta las reservas asociadas a tu cuenta y revisa el estado de tu visita.</span>
                <small>Consulta y gestiona tus reservas desde aquí.</small>
              </Link>
            </div>
          </section>
        )}
      </main>

      {/* El scanner es el ÚNICO camino para entrar al modo local */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(_mesaId, _ambiente, codigoQr) => {
          clear();
          setScannerOpen(false);
          navigate(`/cliente/mesa/${encodeURIComponent(codigoQr)}`);
        }}
      />
      {modalUbicacionOpen && createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) cerrarModalUbicacion();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cliente-ubicacion-qr-title"
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-[#7F1518]">
                <MapPin size={28} aria-hidden="true" />
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={cerrarModalUbicacion}
                disabled={verificandoUbicacion}
                className="rounded-full p-2 text-gray-500 transition hover:bg-gray-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>
            <h2 id="cliente-ubicacion-qr-title" className="text-2xl font-bold text-[#3d1715]">
              {errorUbicacion === 'FUERA_DE_RANGO_QR'
                ? 'Acércate al local para continuar'
                : verificandoUbicacion
                  ? 'Comprobando tu ubicación'
                  : errorUbicacion
                    ? requiereActivarUbicacion
                      ? 'Activa tu ubicación para continuar'
                      : 'No pudimos verificar tu ubicación'
                    : 'Verificando proximidad al local'}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">
              {errorUbicacion === 'FUERA_DE_RANGO_QR'
                ? 'Parece que todavía estás lejos de Chifa Yemheng. Ven al local y vuelve a verificar tu ubicación para escanear el QR de tu mesa.'
                : verificandoUbicacion
                  ? 'Estamos comprobando si la ubicación está disponible y si estás cerca de Chifa Yemheng. Si todo está correcto, podrás escanear directamente; si no, te indicaremos cómo continuar.'
                  : errorUbicacion
                    ? requiereActivarUbicacion
                      ? 'Activa la ubicación del teléfono y permite el acceso cuando el navegador lo solicite. La cámara seguirá bloqueada hasta confirmar que estás dentro del radio permitido.'
                      : `${mensajeError(errorUbicacion)} La cámara seguirá bloqueada hasta confirmar tu ubicación.`
                    : 'La cámara solo se habilitará después de confirmar que estás dentro del radio permitido.'}
            </p>
            {errorUbicacion && errorUbicacion !== 'FUERA_DE_RANGO_QR' && (
              <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                {errorUbicacion === 'UBICACION_PERMISO_DENEGADO'
                  ? 'Debes permitir el acceso a tu ubicación en los ajustes del navegador o del teléfono y volver a intentarlo.'
                  : mensajeError(errorUbicacion)}
              </p>
            )}
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={cerrarModalUbicacion}
                disabled={verificandoUbicacion}
                className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
              >
                Ahora no
              </button>
              {errorUbicacion && (
                <button
                  type="button"
                  onClick={() => void verificarUbicacionYContinuar()}
                  disabled={verificandoUbicacion}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#7F1518] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#641013] disabled:cursor-wait disabled:opacity-70"
                >
                  {verificandoUbicacion ? (
                    <>
                      <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                      Verificando ubicación…
                    </>
                  ) : (
                    <>
                      <MapPin size={18} aria-hidden="true" />
                      {requiereActivarUbicacion ? 'Activar ubicación y reintentar' : 'Reintentar verificación'}
                    </>
                  )}
                </button>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
