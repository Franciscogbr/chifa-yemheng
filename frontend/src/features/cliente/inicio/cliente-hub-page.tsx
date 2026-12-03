import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, MapPin, QrCode, Truck, UtensilsCrossed } from 'lucide-react';
import { PageHero } from '../../../components/PageHero';
import { QrScannerModal } from '../../../components/QrScannerModal';
import { useCart } from '../../../contexts/CartContext';
import { guardarModoCliente, useModoCliente } from '../auth/cliente-mode';

function limpiarQrValidado(): void {
  sessionStorage.removeItem('chifa.cliente.mesa.qr-validado');
}

export function ClienteHubPage() {
  const { mesaId, setMesaId, clear } = useCart();
  const navigate = useNavigate();
  const [scannerOpen, setScannerOpen] = useState(false);
  const modo = useModoCliente();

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
    setScannerOpen(true);
  }

  /**
   * Si ya hay modo 'local' pero no hay mesaId (restaurado de sessionStorage
   * sin escaneo en esta sesión), se abre el scanner automáticamente.
   */
  useEffect(() => {
    if (modo === 'local' && !mesaId && !scannerOpen) {
      setScannerOpen(true);
    }
  }, [modo, mesaId, scannerOpen]);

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
                  Escanea el QR de tu mesa para ver el menú, hacer tu pedido y consultar tu comanda.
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
                  <div className="ic"><UtensilsCrossed size={20} /></div>
                  <b>Escanear QR de mesa</b>
                  <span>Valida la mesa para continuar con tu pedido.</span>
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
    </div>
  );
}
