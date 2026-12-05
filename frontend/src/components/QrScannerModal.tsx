import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LoaderCircle, MapPin, X } from 'lucide-react';
import jsQR from 'jsqr';
import { codigoQrCanonico } from '../lib/utils';
import { mensajeError } from '../shared/errors';

import { API_URL } from '../lib/api-url';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (mesaId: string, ambiente: string, codigoQr: string) => void;
  beforeOpen?: () => Promise<void>;
}

export function QrScannerModal({ open, onClose, onScan, beforeOpen }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const onScanRef = useRef(onScan);
  const beforeOpenRef = useRef(beforeOpen);
  const reintentarRef = useRef<(() => void) | null>(null);
  const [errorCam, setErrorCam] = useState<string | null>(null);
  const [errorUbicacion, setErrorUbicacion] = useState(false);
  const [estado, setEstado] = useState<'verificando-ubicacion' | 'buscando' | 'validando' | 'invalido'>('buscando');
  const mostrandoModalUbicacion = estado === 'verificando-ubicacion' || errorUbicacion;

  onCloseRef.current = onClose;
  onScanRef.current = onScan;
  beforeOpenRef.current = beforeOpen;

  useEffect(() => {
    if (!open) {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setErrorCam(null);
      setErrorUbicacion(false);
      setEstado('buscando');
      return;
    }

    let cancelado = false;
    let ultimoCodigo: string | null = null;
    setErrorCam(null);
    setErrorUbicacion(false);
    setEstado(beforeOpenRef.current ? 'verificando-ubicacion' : 'buscando');

    function detenerLoop() {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    function marcarInvalido(codigo: string) {
      ultimoCodigo = codigo;
      detenerLoop();
      setEstado('invalido');
    }

    function validar(codigo: string) {
      detenerLoop();
      const canonico = codigoQrCanonico(codigo);
      if (!canonico) {
        marcarInvalido(codigo);
        return;
      }
      setEstado('validando');
      fetch(`${API_URL}/mesas/by-qr?codigo=${encodeURIComponent(canonico)}`)
        .then(async (res) => {
          if (!res.ok) throw new Error('QR_INVALIDO');
          const body = await res.json();
           onScanRef.current(
             String(body.id),
             typeof body?.ambiente === 'string' ? body.ambiente : '',
             typeof body?.qr === 'string' && body.qr ? body.qr : canonico,
           );
        })
        .catch(() => {
          if (!cancelado) marcarInvalido(codigo);
        });
    }

    function escanear() {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (!code?.data || code.data === ultimoCodigo) return;
      validar(code.data);
    }

    function iniciarEscaneo() {
      detenerLoop();
      ultimoCodigo = null;
      setErrorCam(null);
      setErrorUbicacion(false);
      setEstado('buscando');
      intervalRef.current = window.setInterval(escanear, 400);
    }

    async function abrir() {
      try {
        setErrorCam(null);
        setErrorUbicacion(false);
        if (beforeOpenRef.current) {
          setEstado('verificando-ubicacion');
          await beforeOpenRef.current();
          if (cancelado) return;
        }
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error('INSEGURO');
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch (e) {
          if ((e as Error)?.name === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw e;
          }
        }
        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        iniciarEscaneo();
      } catch (e) {
        if (cancelado) return;
        setEstado('buscando');
        const nombre = (e as Error)?.name ?? '';
        const codigo = (e as Error)?.message ?? '';
        if (
          codigo.startsWith('UBICACION_') ||
          codigo === 'FUERA_DE_RANGO_QR' ||
          codigo === 'RADIO_PEDIDO_QR_NO_CONFIGURADO'
        ) {
          setErrorUbicacion(true);
          setErrorCam(codigo);
          setEstado('buscando');
          reintentarRef.current = () => void abrir();
        } else if (codigo === 'INSEGURO') {
          setErrorUbicacion(false);
          setErrorCam('No se pudo abrir la cámara aquí (se requiere HTTPS o localhost). Usa la cámara de tu celular apuntando al QR.');
        } else if (nombre === 'NotAllowedError') {
          setErrorUbicacion(false);
          setErrorCam('Permiso de cámara denegado. Actívalo en el navegador para escanear.');
        } else if (nombre === 'NotFoundError' || nombre === 'OverconstrainedError') {
          setErrorUbicacion(false);
          setErrorCam('No se encontró cámara disponible en este dispositivo.');
        } else {
          setErrorUbicacion(false);
          setErrorCam('No se pudo abrir la cámara en este momento.');
        }
      }
    }

    reintentarRef.current = () => void abrir();
    void abrir();

    function alEscape(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onCloseRef.current();
    }
    window.addEventListener('keydown', alEscape);
    return () => {
      cancelado = true;
      reintentarRef.current = null;
      window.removeEventListener('keydown', alEscape);
      detenerLoop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mostrandoModalUbicacion ? 'Verificando ubicación' : 'Cámara para escanear QR'}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={() => onCloseRef.current()}
    >
      <div
        className={`w-full max-w-sm space-y-3 rounded-2xl p-4 shadow-2xl ${
          mostrandoModalUbicacion
            ? 'bg-white ring-1 ring-gray-200'
            : 'bg-[#1e0a08] ring-1 ring-[#d97707]/40'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {mostrandoModalUbicacion ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-bold text-[#3d1715]">
                <MapPin size={18} className="text-[#7F1518]" aria-hidden="true" />
                Verificando tu ubicación
              </p>
              <button
                type="button"
                autoFocus
                aria-label="Cerrar"
                onClick={() => onCloseRef.current()}
                className="rounded-lg p-1.5 text-gray-500 outline-none hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-[#7F1518]/50"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {errorCam ? (
              <div className="space-y-3">
                <p role="alert" aria-live="polite" className="rounded-xl bg-amber-50 px-3 py-3 text-xs leading-relaxed text-amber-900">
                  {mensajeError(errorCam)}
                </p>
                <button
                  type="button"
                  onClick={() => reintentarRef.current?.()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F2C94C] px-4 py-3 text-xs font-bold tracking-wider text-[#7F1518] uppercase"
                >
                  <span className="material-symbols-outlined text-base">refresh</span>
                  {errorCam === 'UBICACION_PERMISO_DENEGADO' ||
                  errorCam === 'UBICACION_NO_DISPONIBLE' ||
                  errorCam === 'UBICACION_TIMEOUT'
                    ? 'Activar ubicación y reintentar'
                    : 'Reintentar verificación'}
                </button>
              </div>
            ) : (
              <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 rounded-xl bg-gray-50 px-3 py-6 text-center text-xs leading-relaxed text-gray-700">
                <LoaderCircle size={30} className="animate-spin text-[#A61E22]" aria-hidden="true" />
                <span>Comprobando la ubicación y la cercanía al local antes de abrir la cámara.</span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs font-bold tracking-wider text-white uppercase">
                <span className="material-symbols-outlined text-base text-[#F2C94C]">qr_code_scanner</span>
                Apunta al QR de tu mesa
              </p>
              <button
                type="button"
                autoFocus
                aria-label="Cerrar cámara"
                onClick={() => onCloseRef.current()}
                className="rounded-lg p-1.5 text-white/80 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>
            {errorCam ? (
              <p className="rounded-xl bg-black/30 px-3 py-3 text-xs leading-relaxed text-[#ffdcc3]">
                {errorCam}
              </p>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-[3/4] w-full rounded-xl bg-black object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
              </>
            )}

            {!errorCam && estado === 'buscando' && (
              <p className="text-center text-[11px] text-[#e4beb9]/70">
                Apunta al QR de tu mesa — se detecta automáticamente.
              </p>
            )}
            {!errorCam && estado === 'validando' && (
              <p className="text-center text-[11px] text-[#F2C94C] font-bold">QR detectado, validando…</p>
            )}
            {!errorCam && estado === 'invalido' && (
              <div className="space-y-3">
                <p aria-live="assertive" className="rounded-xl bg-black/30 px-3 py-3 text-xs leading-relaxed text-[#ffdcc3]">
                  QR inválido o de otra mesa. Acércalo al recuadro e inténtalo de nuevo.
                </p>
                <button
                  type="button"
                  autoFocus
                  onClick={() => reintentarRef.current?.()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F2C94C] px-4 py-3 text-xs font-bold tracking-wider text-[#7F1518] uppercase"
                >
                  <span className="material-symbols-outlined text-base">refresh</span>
                  Reintentar
                </button>
              </div>
            )}

            {!errorCam && (
              <button
                type="button"
                onClick={() => onCloseRef.current()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F2C94C] px-4 py-3 text-xs font-bold tracking-wider text-[#7F1518] uppercase"
              >
                Cerrar
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}