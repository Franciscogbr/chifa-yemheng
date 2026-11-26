import { Button } from '@/shared/ui/Button';
import { MapPin, Phone, ReceiptText } from 'lucide-react';

interface ConfirmarStepProps {
  items: Array<{ productoId: number; cantidad: number; precioUnit: number; nombre?: string; nota?: string }>;
  combos?: Array<{
    comboId: number;
    nombre: string;
    precio: number;
    cantidad: number;
    componentes: Array<{ idProducto: number; producto: string; cantidad: number; nota: string | null }>;
  }>;
  direccion: string;
  referencia: string;
  telefono: string;
  costoEnvio: number;
  onSubmit: () => void;
  onPrev: () => void;
  loading: boolean;
}

export function ConfirmarStep({
  items,
  combos = [],
  direccion,
  referencia,
  telefono,
  costoEnvio,
  onSubmit,
  onPrev,
  loading,
}: ConfirmarStepProps) {
  const bruto = items.reduce((sum, item) => sum + item.precioUnit * item.cantidad, 0)
    + combos.reduce((sum, combo) => sum + combo.precio * combo.cantidad, 0);
  const total = bruto + costoEnvio;

  return (
    <div className="y-delivery-confirm">
      <div className="y-delivery-step-heading">
        <div>
          <span className="y-cliente-kicker">Paso 2 de 2</span>
          <h2>Revisa tu pedido</h2>
          <p>Confirma que los platos y los datos de entrega estén correctos.</p>
        </div>
        <ReceiptText size={25} aria-hidden="true" />
      </div>

      <div className="y-delivery-confirm__grid">
        <section className="y-delivery-section">
          <div className="y-delivery-section__heading">
            <div>
              <span className="y-cliente-kicker">Tu selección</span>
              <h3>Platos del pedido</h3>
            </div>
          </div>
          <div className="y-delivery-confirm__items">
            {items.map((item, index) => {
              const importe = item.precioUnit * item.cantidad;
              return (
                <div key={`${item.productoId}-${index}`} className="y-delivery-confirm__item">
                  <span>
                    <b>{item.cantidad}×</b> {item.nombre ?? `Producto #${item.productoId}`}
                  </span>
                  <strong>
                    S/ {importe.toFixed(2)}
                  </strong>
                </div>
              );
            })}
            {combos.map((combo) => (
              <div key={`combo-${combo.comboId}`} className="y-delivery-confirm__item">
                <span>
                  <b>{combo.cantidad}×</b> {combo.nombre}
                  <small className="block text-gray-500">
                    {combo.componentes.map((item) => `${item.cantidad}× ${item.producto}`).join(' · ')}
                  </small>
                </span>
                <strong>S/ {(combo.precio * combo.cantidad).toFixed(2)}</strong>
              </div>
            ))}
          </div>

          <div className="y-delivery-total">
            <div><span>Subtotal</span><strong>S/ {bruto.toFixed(2)}</strong></div>
            <div><span>Envío estimado</span><strong>S/ {costoEnvio.toFixed(2)}</strong></div>
            <div className="y-delivery-total__grand"><span>Total estimado</span><strong>S/ {total.toFixed(2)}</strong></div>
          </div>
        </section>

        <section className="y-delivery-section y-delivery-address-summary">
          <div className="y-delivery-section__heading">
            <div>
              <span className="y-cliente-kicker">Entrega</span>
              <h3>¿Dónde lo llevamos?</h3>
            </div>
            <MapPin size={20} aria-hidden="true" />
          </div>
          <div className="y-delivery-address-summary__content">
            <div className="y-delivery-address-summary__row">
              <span className="y-delivery-address-summary__icon" aria-hidden="true">
                <MapPin size={16} />
              </span>
              <div>
                <span className="y-delivery-address-summary__label">Dirección</span>
                <p className="y-delivery-address-summary__address">{direccion}</p>
              </div>
            </div>
            {referencia && (
              <div className="y-delivery-address-summary__row y-delivery-address-summary__row--reference">
                <span className="y-delivery-address-summary__label">Referencia</span>
                <p className="y-delivery-address-summary__detail">{referencia}</p>
              </div>
            )}
            <div className="y-delivery-address-summary__row y-delivery-address-summary__row--compact">
              <span className="y-delivery-address-summary__icon" aria-hidden="true">
                <Phone size={15} />
              </span>
              <div>
                <span className="y-delivery-address-summary__label">Teléfono</span>
                <p className="y-delivery-address-summary__detail y-delivery-address-summary__phone">{telefono}</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="y-delivery-confirm__notice" role="note">
        <strong>El envío es estimado</strong>
        <p>
          Esta solicitud no realiza un cobro. El equipo confirmará el costo final del envío antes de preparar tu pedido; el pago se coordinará al momento de la entrega.
        </p>
      </div>

      <div className="y-delivery-step-actions">
        <Button type="button" variant="secondary" onClick={onPrev} size="lg">Volver a dirección</Button>
        <Button type="button" onClick={onSubmit} loading={loading} size="lg" className="y-delivery-primary-button">
          {loading ? 'Enviando solicitud…' : 'Confirmar pedido'}
        </Button>
      </div>
    </div>
  );
}