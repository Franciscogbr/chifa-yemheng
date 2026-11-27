import { ArrowLeft, ArrowRight, Minus, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCart } from '../../../contexts/CartContext';

export function DeliveryComandaReview() {
  const { items, comboItems, setQty, setComboQty, remove, removeCombo, total, count } = useCart();
  const subtotal = total / 1.18;
  const igv = total - subtotal;
  const hasItems = items.length > 0 || comboItems.length > 0;

  return (
    <div className="y-shell">
      <main className="y-cliente-page y-delivery-comanda">
        <header className="y-flow-hero y-comanda-page-hero">
          <div className="y-flow-hero__content">
            <span className="y-flow-hero__eyebrow">Pedido para delivery</span>
            <h1 className="y-flow-hero__title">Revisa tu comanda</h1>
            <p className="y-flow-hero__description">
              Confirma los platos y combos que agregaste antes de indicar dónde recibirlos.
            </p>
            {hasItems && (
              <div className="y-cliente-hero__details">
                <span className="y-cliente-hero__detail">
                  {count} {count === 1 ? 'producto en tu pedido' : 'productos en tu pedido'}
                </span>
              </div>
            )}
          </div>
        </header>

        {hasItems ? (
          <div className="y-comanda-body y-delivery-comanda__body">
            <section className="y-comanda-items" aria-label="Productos de tu pedido">
              {items.map(({ producto, cantidad, nota }) => (
                <article className="y-comanda-item" key={`producto-${producto.id_producto}`}>
                  <div className="y-comanda-img-wrap">
                    {producto.imagen ? (
                      <img className="y-comanda-img" src={producto.imagen} alt="" />
                    ) : (
                      <span className="y-delivery-comanda__placeholder" aria-hidden="true">🍽️</span>
                    )}
                  </div>
                  <div className="y-comanda-info">
                    <h2 className="y-comanda-name">{producto.n_producto}</h2>
                    {nota && <span className="y-comanda-note">{nota}</span>}
                    <span className="y-delivery-comanda__unit-price">
                      S/ {Number(producto.precio).toFixed(2)} c/u
                    </span>
                    <div className="y-qty-hero" aria-label={`Cantidad de ${producto.n_producto}`}>
                      <button
                        type="button"
                        aria-label={`Quitar una unidad de ${producto.n_producto}`}
                        onClick={() => setQty(producto.id_producto, cantidad - 1)}
                      >
                        <Minus size={16} aria-hidden="true" />
                      </button>
                      <b>{cantidad}</b>
                      <button
                        type="button"
                        aria-label={`Agregar una unidad de ${producto.n_producto}`}
                        onClick={() => setQty(producto.id_producto, cantidad + 1)}
                      >
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <span className="y-comanda-subtotal">
                    S/ {(cantidad * Number(producto.precio)).toFixed(2)}
                  </span>
                  <button
                    className="y-comanda-remove"
                    type="button"
                    aria-label={`Eliminar ${producto.n_producto} del pedido`}
                    onClick={() => remove(producto.id_producto)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </article>
              ))}

              {comboItems.map((combo) => (
                <article className="y-comanda-item" key={`combo-${combo.id}`}>
                  <div className="y-comanda-img-wrap">
                    {combo.imagenUrl ? (
                      <img className="y-comanda-img" src={combo.imagenUrl} alt={combo.nombre} />
                    ) : (
                      <span className="y-delivery-comanda__placeholder" aria-hidden="true">🥡</span>
                    )}
                  </div>
                  <div className="y-comanda-info">
                    <h2 className="y-comanda-name">{combo.nombre}</h2>
                    {combo.descripcion && <span className="y-comanda-note">{combo.descripcion}</span>}
                    <span className="y-delivery-comanda__unit-price">
                      S/ {Number(combo.precio).toFixed(2)} c/u
                    </span>
                    <div className="y-qty-hero" aria-label={`Cantidad de ${combo.nombre}`}>
                      <button
                        type="button"
                        aria-label={`Quitar una unidad de ${combo.nombre}`}
                        onClick={() => setComboQty(combo.id, combo.cantidad - 1)}
                      >
                        <Minus size={16} aria-hidden="true" />
                      </button>
                      <b>{combo.cantidad}</b>
                      <button
                        type="button"
                        aria-label={`Agregar una unidad de ${combo.nombre}`}
                        onClick={() => setComboQty(combo.id, combo.cantidad + 1)}
                      >
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <span className="y-comanda-subtotal">
                    S/ {(combo.cantidad * Number(combo.precio)).toFixed(2)}
                  </span>
                  <button
                    className="y-comanda-remove"
                    type="button"
                    aria-label={`Eliminar ${combo.nombre} del pedido`}
                    onClick={() => removeCombo(combo.id)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </article>
              ))}
            </section>

            <aside className="y-comanda-totals" aria-label="Resumen del pedido">
              <div className="y-totals">
                <div className="y-totals-row">
                  <span>Subtotal</span>
                  <b>S/ {subtotal.toFixed(2)}</b>
                </div>
                <div className="y-totals-row">
                  <span>IGV (18%)</span>
                  <b>S/ {igv.toFixed(2)}</b>
                </div>
                <div className="y-totals-row y-totals-total">
                  <span>Total de productos</span>
                  <b>S/ {total.toFixed(2)}</b>
                </div>
              </div>
              <p className="y-delivery-comanda__delivery-note">
                El costo de delivery se calculará al registrar tu dirección.
              </p>
            </aside>
          </div>
        ) : (
          <section className="y-panel y-delivery-comanda__empty" role="status">
            <h2>Tu comanda está vacía</h2>
            <p>Vuelve a la carta y agrega los platos o combos que quieras pedir.</p>
          </section>
        )}

        <nav className="y-delivery-comanda__actions" aria-label="Continuar con tu pedido">
          <Link className="y-btn-hero-secondary" to="/cliente/menu">
            <ArrowLeft size={18} aria-hidden="true" />
            Volver a la carta
          </Link>
          {hasItems ? (
            <Link className="y-btn-hero" to="/cliente/delivery" state={{ desdeComanda: true }}>
              Continuar a dirección
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          ) : (
            <button className="y-btn-hero" type="button" disabled>
              Continuar a dirección
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
        </nav>
      </main>
    </div>
  );
}
