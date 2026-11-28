import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { Stepper } from '@/shared/ui/Stepper';
import { DireccionStep } from './DireccionStep';
import { ConfirmarStep } from './ConfirmarStep';
import { api } from '@/shared/services/api-client';
import { toast } from '@/shared/ui/use-toast';

type Step = 'direccion' | 'confirmar';

interface WizardState {
  step: Step;
  direccion: string;
  distritoId: number | null;
  referencia: string;
  telefono: string;
  costoEnvio: number;
  latCliente?: number;
  lngCliente?: number;
}

interface DeliveryErrorModal {
  code: string;
  description: string;
  status?: number;
  details?: unknown;
}

const STEPS: Step[] = ['direccion', 'confirmar'];
const STEP_LABELS = { direccion: 'Dirección', confirmar: 'Confirmar' };
const WIZARD_SESSION_KEY = 'chifa.cliente.delivery-wizard';

function leerEstadoGuardado(): WizardState {
  const inicial: WizardState = {
    step: 'direccion',
    direccion: '',
    distritoId: null,
    referencia: '',
    telefono: '',
    costoEnvio: 0,
  };
  try {
    const raw = sessionStorage.getItem(WIZARD_SESSION_KEY);
    if (!raw) return inicial;
    const guardado = JSON.parse(raw) as Partial<WizardState>;
    return {
      ...inicial,
      ...guardado,
      step: guardado.step === 'confirmar' ? 'confirmar' : 'direccion',
      distritoId: Number.isSafeInteger(guardado.distritoId) ? Number(guardado.distritoId) : null,
    };
  } catch {
    return inicial;
  }
}

export function DeliveryWizard({
  onCreated,
  onActiveExists,
  onBack,
}: {
  onCreated?: (idPedidoDelivery: number) => void;
  onActiveExists?: () => void;
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const { items: cartItems, comboItems, clear } = useCart();
  const [state, setState] = useState<WizardState>(leerEstadoGuardado);
  const [loading, setLoading] = useState(false);
  const [errorModal, setErrorModal] = useState<DeliveryErrorModal | null>(null);
  const items = cartItems.map(({ producto, cantidad, nota }) => ({
    productoId: producto.id_producto,
    cantidad,
    precioUnit: Number(producto.precio),
    nombre: producto.n_producto,
    nota,
  }));
  const currentIndex = STEPS.indexOf(state.step);

  const updateState = (updates: Partial<WizardState>) => {
    setState(prev => {
      const siguiente = { ...prev, ...updates };
      sessionStorage.setItem(WIZARD_SESSION_KEY, JSON.stringify(siguiente));
      return siguiente;
    });
  };

  const nextStep = () => {
    if (currentIndex < STEPS.length - 1) {
      updateState({ step: STEPS[currentIndex + 1] });
    }
  };

  const prevStep = () => {
    if (currentIndex > 0) {
      updateState({ step: STEPS[currentIndex - 1] });
    }
  };

  const handleSubmit = async () => {
    setErrorModal(null);
    if (items.length === 0 && comboItems.length === 0) {
      setErrorModal({
        code: 'EMPTY_ORDER',
        description: 'Agrega al menos un producto o combo antes de continuar.',
      });
      return;
    }
    if (!state.direccion || !state.distritoId) {
      setErrorModal({
        code: 'DELIVERY_ADDRESS_REQUIRED',
        description: 'Completa la dirección y selecciona un distrito.',
      });
      return;
    }

    setLoading(true);
    try {
      const result = await api.crearDelivery({
        items: items.map(({ productoId, cantidad, nota }) => ({ productoId, cantidad, nota })),
        combos: comboItems.map((combo) => ({
          comboId: combo.id,
          cantidad: combo.cantidad,
          nota: '',
        })),
        direccion: state.direccion,
        distritoId: state.distritoId,
        referencia: state.referencia,
        telefono: state.telefono,
        latCliente: state.latCliente,
        lngCliente: state.lngCliente,
      });
      toast({
        title: 'Solicitud recibida',
        description: `Pedido #${result.idPedidoDelivery} registrado. El equipo confirmará el costo de envío.`,
      });
      clear();
      sessionStorage.removeItem(WIZARD_SESSION_KEY);
      if (onCreated) onCreated(result.idPedidoDelivery);
      else navigate(`/cliente/pedido/${result.idPedidoDelivery}`, { replace: true });
    } catch (error: unknown) {
      const failure = error instanceof Error
        ? error as Error & { error?: unknown; status?: unknown; details?: unknown }
        : null;
      const code = typeof failure?.error === 'string'
        ? failure.error
        : failure?.message ?? 'UNKNOWN_ERROR';
      const messages: Record<string, string> = {
        FUERA_DE_COBERTURA: 'La dirección está fuera de la cobertura del restaurante.',
        DELIVERY_ACTIVE_EXISTS: 'Ya tienes un delivery activo. Puedes revisar su estado y el historial en esta página.',
        PRODUCTO_NO_DISPONIBLE: 'Uno de los productos ya no está disponible. Actualiza tu pedido.',
        DISTRITO_NOT_FOUND: 'El distrito seleccionado no está disponible. Selecciónalo nuevamente.',
        CLIENTE_NOT_FOUND: 'No encontramos tu cuenta. Inicia sesión nuevamente.',
        DELIVERY_CREATE_FAIL: 'No se pudo registrar el pedido. Inténtalo nuevamente en unos minutos.',
        VALIDATION_ERROR: 'Revisa la dirección, el teléfono y los productos del pedido.',
        DELIVERY_VALIDATION_ERROR: 'Revisa la dirección, el teléfono y la ubicación ingresados.',
        DELIVERY_ITEMS_INVALID: 'El pedido no contiene productos válidos. Verifica los platos o combos seleccionados.',
        DELIVERY_COMBOS_INVALID: 'Uno o más combos tienen datos inválidos.',
      };
      if (code === 'DELIVERY_ACTIVE_EXISTS') onActiveExists?.();
      setErrorModal({
        code,
        description: messages[code] ?? 'Ocurrió un error inesperado. Inténtalo nuevamente.',
        ...(typeof failure?.status === 'number' ? { status: failure.status } : {}),
        ...(failure?.details === undefined ? {} : { details: failure.details }),
      });
    } finally {
      setLoading(false);
    }
  };

  const renderStep = () => {
    switch (state.step) {
      case 'direccion':
        return <DireccionStep
          direccion={state.direccion}
          distritoId={state.distritoId}
          referencia={state.referencia}
          telefono={state.telefono}
          costoEnvio={state.costoEnvio}
          onDireccionChange={direccion => updateState({ direccion })}
          onDistritoChange={distritoId => updateState({ distritoId })}
          onReferenciaChange={referencia => updateState({ referencia })}
          onTelefonoChange={telefono => updateState({ telefono })}
          onCostoChange={costoEnvio => updateState({ costoEnvio })}
          onGpsChange={(lat, lng) => updateState({ latCliente: lat, lngCliente: lng })}
          onNext={nextStep}
          onPrev={onBack}
        />;
      case 'confirmar':
        return <ConfirmarStep
          items={items}
          combos={comboItems.map((combo) => ({
            comboId: combo.id,
            nombre: combo.nombre,
            precio: combo.precio,
            cantidad: combo.cantidad,
            componentes: combo.componentes,
          }))}
          direccion={state.direccion}
          referencia={state.referencia}
          telefono={state.telefono}
          costoEnvio={state.costoEnvio}
          onSubmit={handleSubmit}
          onPrev={prevStep}
          loading={loading}
        />;
    }
  };

  if (items.length === 0 && comboItems.length === 0) {
    return (
      <section className="y-delivery-empty-cart" aria-labelledby="delivery-empty-title">
        <span className="y-delivery-empty-cart__icon"><ShoppingBag size={26} aria-hidden="true" /></span>
        <span className="y-cliente-kicker">Tu pedido empieza en la carta</span>
        <h2 id="delivery-empty-title">Aún no agregaste platos</h2>
        <p>Explora la carta, agrega tus favoritos y vuelve aquí para indicar dónde los entregamos.</p>
        <Link to="/cliente/menu" className="y-btn red y-delivery-empty-cart__link">
          Ir a la carta <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </section>
    );
  }

  return (
    <div className="y-delivery-wizard">
      <Stepper
        steps={STEPS.map(s => ({ key: s, label: STEP_LABELS[s] }))}
        currentStep={currentIndex}
        className="y-delivery-stepper"
      />
      <div className="y-delivery-wizard__content">{renderStep()}</div>
      {errorModal && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setErrorModal(null);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delivery-error-title"
            aria-describedby="delivery-error-description"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 id="delivery-error-title" className="text-xl font-bold text-[#7F1518]">
              No se pudo procesar el pedido
            </h2>
            <p id="delivery-error-description" className="mt-2 text-sm text-gray-700">
              {errorModal.description}
            </p>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-lg bg-gray-50 p-3 text-sm">
              <dt className="font-semibold text-gray-600">Código</dt>
              <dd className="break-all font-mono text-gray-900">{errorModal.code}</dd>
              {errorModal.status !== undefined && (
                <>
                  <dt className="font-semibold text-gray-600">HTTP</dt>
                  <dd className="text-gray-900">{errorModal.status}</dd>
                </>
              )}
            </dl>
            {errorModal.details !== undefined && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-gray-700">
                  Detalles de validación
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                  {JSON.stringify(errorModal.details, null, 2)}
                </pre>
              </details>
            )}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                autoFocus
                onClick={() => setErrorModal(null)}
                className="rounded-xl bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1518]"
              >
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}