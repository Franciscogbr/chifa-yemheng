import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Code2,
  CircleHelp,
  Download,
  MapPin,
  QrCode,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/login/auth-context';

type ManualId = 'usuario' | 'programador';
type EstadoManual = 'comprobando' | 'disponible' | 'pendiente' | 'error';

const APK_URL = `${import.meta.env.BASE_URL}app-release.apk`;

const MANUALES: Record<ManualId, { titulo: string; url: string; archivo: string }> = {
  usuario: {
    titulo: 'Manual de usuario',
    url: `${import.meta.env.BASE_URL}manual-usuario.pdf`,
    archivo: 'manual-usuario.pdf',
  },
  programador: {
    titulo: 'Manual del programador',
    url: `${import.meta.env.BASE_URL}MANUAL_DEL_PROGRAMADOR_CHIFA_YEMHENG.pdf`,
    archivo: 'MANUAL_DEL_PROGRAMADOR_CHIFA_YEMHENG.pdf',
  },
};

const ESTADO_INICIAL: Record<ManualId, EstadoManual> = {
  usuario: 'pendiente',
  programador: 'pendiente',
};

export function ManualUsuarioHelp({ inline = false }: { inline?: boolean } = {}) {
  const { token: tokenPersonal } = useAuth();
  const { pathname } = useLocation();
  const esRutaCliente = pathname === '/cliente' || pathname.startsWith('/cliente/');
  const esPersonal = Boolean(tokenPersonal) && !esRutaCliente;
  const manualesVisibles: ManualId[] = esPersonal ? ['usuario', 'programador'] : ['usuario'];
  const [abierto, setAbierto] = useState(false);
  const [manualSeleccionado, setManualSeleccionado] = useState<ManualId | null>(null);
  const [estados, setEstados] = useState(ESTADO_INICIAL);

  useEffect(() => {
    if (!abierto) return;

    let vigente = true;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setEstados({ usuario: 'comprobando', programador: 'comprobando' });

    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAbierto(false);
    };
    window.addEventListener('keydown', cerrarConEscape);

    void Promise.all(
      (Object.keys(MANUALES) as ManualId[]).map(async (id) => {
        try {
          const response = await fetch(MANUALES[id].url, { method: 'HEAD', cache: 'no-store' });
          return [id, response.ok ? 'disponible' : response.status === 404 ? 'pendiente' : 'error'] as const;
        } catch {
          return [id, 'error'] as const;
        }
      }),
    ).then((resultados) => {
      if (!vigente) return;
      setEstados(Object.fromEntries(resultados) as Record<ManualId, EstadoManual>);
    });

    return () => {
      vigente = false;
      document.body.style.overflow = overflowAnterior;
      window.removeEventListener('keydown', cerrarConEscape);
    };
  }, [abierto]);

  const abrir = () => {
    setManualSeleccionado(null);
    setEstados({ usuario: 'comprobando', programador: 'comprobando' });
    setAbierto(true);
  };

  const manual = manualSeleccionado ? MANUALES[manualSeleccionado] : null;
  const estadoManual = manualSeleccionado ? estados[manualSeleccionado] : null;
  const estadoManualUsuario = estados.usuario;

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        aria-label="Abrir manuales de ayuda"
        title="Manuales de ayuda"
        className={inline
          ? 'flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#A61E22]/25 bg-white text-[#A61E22] shadow-sm transition hover:bg-[#fff3ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A017] md:fixed md:right-5 md:bottom-5 md:z-[80] md:h-14 md:w-14 md:border-transparent md:bg-[#A61E22] md:text-white md:shadow-[0_8px_24px_rgba(0,0,0,0.28)] md:hover:bg-[#7F1518]'
          : 'fixed right-5 bottom-5 z-[80] flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-[#A61E22] text-white shadow-[0_8px_24px_rgba(0,0,0,0.28)] transition hover:bg-[#7F1518] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4A017]'}
      >
        <CircleHelp size={inline ? 22 : 27} aria-hidden="true" />
      </button>

      {abierto ? createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAbierto(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manuales-title"
            className={`flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${
              esPersonal
                ? manualSeleccionado
                  ? 'h-[min(850px,92dvh)] max-w-6xl'
                  : 'max-h-[92dvh] max-w-4xl'
                : manualSeleccionado
                  ? 'h-[min(850px,92dvh)] max-w-6xl'
                  : 'max-h-[92dvh] max-w-3xl'
            }`}
          >
            <header className="flex items-center justify-between gap-4 bg-[#7F1518] px-5 py-4 text-white sm:px-7">
              <div className="flex min-w-0 items-center gap-3">
                {esPersonal && manualSeleccionado ? (
                  <button
                    type="button"
                    onClick={() => setManualSeleccionado(null)}
                    aria-label="Volver a los manuales"
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/40 transition hover:bg-white/10"
                  >
                    <ArrowLeft size={18} aria-hidden="true" />
                  </button>
                ) : null}
                <div>
                  <p className="text-xs font-semibold tracking-[0.14em] text-white/75 uppercase">Ayuda</p>
                  <h2 id="manuales-title" className="mt-1 font-[Newsreader] text-xl font-semibold sm:text-2xl">
                    {manual?.titulo ?? (esPersonal ? 'Centro de ayuda' : 'Tu guía para disfrutar')}
                  </h2>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {manual && estadoManual === 'disponible' ? (
                  <a
                    href={manual.url}
                    download={manual.archivo}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/40 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span className="hidden sm:inline">Descargar PDF</span>
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => setAbierto(false)}
                  aria-label="Cerrar manuales de ayuda"
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-white/40 text-white transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <X size={19} aria-hidden="true" />
                </button>
              </div>
            </header>

            {!manualSeleccionado && !esPersonal ? (
              <div className="overflow-y-auto">
                <div className="relative overflow-hidden bg-gradient-to-br from-[#fff8ed] via-[#fffdf9] to-[#f8e9da] px-6 py-8 sm:px-10 sm:py-10">
                  <div className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-[#d4a017]/10 blur-2xl" />
                  <div className="relative">
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#ead8b8] bg-white/80 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#7f1518] uppercase">
                      <BookOpen size={14} aria-hidden="true" />
                      Manual para clientes
                    </span>
                    <h3 className="mt-5 max-w-xl font-[Newsreader] text-3xl font-semibold leading-tight text-[#321b18] sm:text-4xl">
                      Todo lo que necesitas para pedir, explicado paso a paso.
                    </h3>
                    <p className="mt-3 max-w-xl text-sm leading-6 text-[#674d43] sm:text-base">
                      Esta guía te acompaña en el uso de Chifa Yemheng: desde elegir cómo disfrutar tu pedido
                      hasta conocer los pasos para completarlo desde tu celular.
                    </p>
                  </div>
                </div>

                <div className="px-6 py-6 sm:px-10 sm:py-8">
                  <p className="text-sm font-semibold text-[#321b18]">En el manual encontrarás ayuda para:</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#f0e5dc] bg-[#fffaf6] p-4">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7e9dc] text-[#9b2528]">
                        <QrCode size={20} aria-hidden="true" />
                      </span>
                      <p className="mt-3 text-sm font-semibold text-[#321b18]">Pedir desde tu mesa</p>
                      <p className="mt-1 text-xs leading-5 text-[#725b52]">Escanea el QR y descubre cómo iniciar tu pedido.</p>
                    </div>
                    <div className="rounded-xl border border-[#f0e5dc] bg-[#fffaf6] p-4">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7e9dc] text-[#9b2528]">
                        <ShoppingBag size={20} aria-hidden="true" />
                      </span>
                      <p className="mt-3 text-sm font-semibold text-[#321b18]">Elegir tus platos</p>
                      <p className="mt-1 text-xs leading-5 text-[#725b52]">Explora la carta y arma tu pedido fácilmente.</p>
                    </div>
                    <div className="rounded-xl border border-[#f0e5dc] bg-[#fffaf6] p-4">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7e9dc] text-[#9b2528]">
                        <MapPin size={20} aria-hidden="true" />
                      </span>
                      <p className="mt-3 text-sm font-semibold text-[#321b18]">Usar las opciones de atención</p>
                      <p className="mt-1 text-xs leading-5 text-[#725b52]">Conoce las indicaciones disponibles para pedir.</p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-col-reverse gap-3 border-t border-[#f0e5dc] pt-5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs leading-5 text-[#725b52]">
                      {estadoManualUsuario === 'pendiente'
                        ? 'La guía todavía no está disponible para consultar.'
                        : estadoManualUsuario === 'error'
                          ? 'No pudimos comprobar la guía. Inténtalo de nuevo más tarde.'
                          : 'Puedes guardar esta guía para consultarla cuando la necesites.'}
                    </p>
                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                      {estadoManualUsuario === 'disponible' ? (
                        <a
                          href={MANUALES.usuario.url}
                          download={MANUALES.usuario.archivo}
                          className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#a61e22]/30 px-4 py-3 text-sm font-semibold text-[#8c1c20] transition hover:bg-[#fff3ef]"
                        >
                          <Download size={17} aria-hidden="true" />
                          Descargar guía
                        </a>
                      ) : null}
                      <a
                        href={APK_URL}
                        download="Chifa-Yemheng.apk"
                        className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#a61e22] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#7f1518]"
                      >
                        <Download size={17} aria-hidden="true" />
                        Descargar app Android
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            ) : !manualSeleccionado ? (
              <div className="overflow-y-auto">
                <div className="bg-gradient-to-br from-[#fff8ed] via-[#fffdf9] to-[#f8e9da] px-6 py-7 sm:px-9 sm:py-8">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#ead8b8] bg-white/80 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#7f1518] uppercase">
                    <BookOpen size={14} aria-hidden="true" />
                    Recursos y documentación
                  </span>
                  <h3 className="mt-4 font-[Newsreader] text-3xl font-semibold leading-tight text-[#321b18] sm:text-4xl">
                    La información que necesitas, en un solo lugar.
                  </h3>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-[#674d43] sm:text-base">
                    Consulta la guía de uso para clientes o revisa la documentación técnica del sistema.
                    Elige un manual para abrirlo aquí o descargarlo.
                  </p>
                </div>

                <div className="grid gap-4 p-6 sm:grid-cols-2 sm:p-8">
                  {manualesVisibles.map((id) => {
                    const estado = estados[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={estado !== 'disponible'}
                        onClick={() => setManualSeleccionado(id)}
                        className="group rounded-2xl border border-[#eee2d8] bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#b8574d] hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:shadow-sm sm:p-6"
                      >
                        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#f8ebe2] text-[#9b2528] transition group-hover:bg-[#a61e22] group-hover:text-white">
                          {id === 'programador'
                            ? <Code2 size={23} aria-hidden="true" />
                            : <BookOpen size={23} aria-hidden="true" />}
                        </span>
                        <span className="mt-4 block text-lg font-semibold text-[#321b18]">{MANUALES[id].titulo}</span>
                        <span className="mt-2 block min-h-10 text-sm leading-5 text-[#725b52]">
                          {id === 'programador'
                            ? 'Información técnica sobre la estructura, las tecnologías y el mantenimiento del sistema.'
                            : 'Orientación para conocer las opciones de la plataforma y realizar pedidos.'}
                        </span>
                        <span className="mt-5 flex items-center justify-between border-t border-[#f0e5dc] pt-4 text-sm font-semibold text-[#8c1c20]">
                          <span>
                            {estado === 'comprobando'
                              ? 'Verificando archivo…'
                              : estado === 'disponible'
                                ? 'Abrir o descargar'
                                : estado === 'pendiente'
                                  ? 'Archivo no disponible'
                                  : 'No se pudo verificar'}
                          </span>
                          {estado === 'disponible' ? <ArrowRight size={17} aria-hidden="true" /> : null}
                        </span>
                      </button>
                    );
                  })}
                  <a
                    href={APK_URL}
                    download="Chifa-Yemheng.apk"
                    className="group rounded-2xl border border-[#eee2d8] bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#b8574d] hover:shadow-lg sm:p-6"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#f8ebe2] text-[#9b2528] transition group-hover:bg-[#a61e22] group-hover:text-white">
                      <Download size={23} aria-hidden="true" />
                    </span>
                    <span className="mt-4 block text-lg font-semibold text-[#321b18]">App Android</span>
                    <span className="mt-2 block min-h-10 text-sm leading-5 text-[#725b52]">
                      Descarga Chifa Yemheng e instálala en tu dispositivo Android.
                    </span>
                    <span className="mt-5 flex items-center justify-between border-t border-[#f0e5dc] pt-4 text-sm font-semibold text-[#8c1c20]">
                      <span>Descargar APK</span>
                      <Download size={17} aria-hidden="true" />
                    </span>
                  </a>
                </div>
              </div>
            ) : estadoManual === 'disponible' && manual ? (
              <iframe
                title={`Presentación del ${manual.titulo.toLowerCase()}`}
                src={manual.url}
                className="min-h-0 flex-1 border-0"
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center">
                <div className="max-w-lg">
                  <CircleHelp size={42} className="mx-auto text-[#A61E22]" aria-hidden="true" />
                  <p className="mt-4 text-lg font-semibold text-[#321b18]">
                    {estadoManual === 'comprobando'
                      ? 'Buscando el manual…'
                      : estadoManual === 'pendiente'
                        ? 'El manual aún no está disponible'
                        : 'No pudimos cargar el manual'}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#5a413e]">
                    {estadoManual === 'pendiente'
                      ? 'El PDF de este manual todavía no está publicado.'
                      : estadoManual === 'error'
                        ? 'Inténtalo de nuevo más tarde. Si el problema continúa, comunícalo al administrador.'
                        : 'Estamos verificando si el PDF está publicado.'}
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
