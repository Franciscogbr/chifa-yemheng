import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  clienteGoogleLogin,
  clientePasswordLogin,
  clienteRegistrarCorreo,
  clienteSolicitarRestablecimiento,
} from '../../cliente/login/cliente-auth-service';
import { completarRecuperacionClave, solicitarRecuperacionClave } from './auth-service';
import { useClienteAuth } from '../../cliente/auth/cliente-auth-context';
import { useAuth } from './auth-context';

const HERO_DESKTOP =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuDdpvRbBfy9QhGlE5hQWpJITIEoFiEVY6whR9KXIepyL3PstSuC1J8sN7_wzB-SjBUMt80himR-Cg7zNCpWUt59HFL_SDh214mySl_pokZNwUNCJ2dsgjBteFWuC_R2YIEPzKRGkV5J9aaz-xcwZONMmLtmk7z75sYRY-sTqZC8wKPV72LBlATQGwKiJSTqTzrxJJS6_JfUPHQOAq6TnIHYajt6XZqfdNGeKXFjNWcf8lJ3QTymJxfccw';
const HERO_MOBILE =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuAnFRgUItmocmQX1af2vV0ApyS6y_yVcbk5bqyy9BLb0YTZziFKFsHn3z_ad6iw3eIV2qelnH4cgIT-nX7qGKpr_mRGMukhT4dBFHsK3jPkQZ8tYtt1pmuHgVhG7SCJwrNzkPwIGERbGHdxqrrhKvNEgTBCoRPE3vjvNh3BF3zMVLDCbfxaj0LS_QISVxnSlh4qlboFt_6nqwTlTQgv5dv3v3vYIOUJ5CfuP5cCm6vSPfVvNfFvU9p8yEuw';
const SELLO = '/img/sello-yemheng.svg';
const EMAIL_CONFIRMATION_CHANNEL = 'chifa:cliente:email-confirmed';
const EMAIL_CONFIRMATION_STORAGE_KEY = 'chifa:cliente:email-confirmed';

type GoogleCredentialResponse = { credential?: string };
type GoogleCredentialCallback = (resp: GoogleCredentialResponse) => void;

let googleClienteClientIdInicializado: string | null = null;
let googleClienteCallbackActual: GoogleCredentialCallback | null = null;

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: { client_id: string; callback: (r: { credential?: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
          prompt: () => void;
        };
      };
    };
  }
}

function ocultarSiFalla(e: React.SyntheticEvent<HTMLImageElement>) {
  (e.target as HTMLImageElement).style.display = 'none';
}

/**
 * /auth/login y /cliente/login — Login unificado autodetectable.
 * El usuario ingresa usuario/correo y contraseña. El sistema intenta
 * autenticar como personal primero; si falla, intenta como cliente.
 * Según el resultado, redirige al área correspondiente.
 * - Personal: solo login (sin registro). Se registra desde /admin/personal.
 * - Cliente: login + registro (nombre, correo, clave) + Google.
 */
export function UnifiedLoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login: loginPersonal } = useAuth();
  const { establecerSesion } = useClienteAuth();
  const [verClave, setVerClave] = useState(false);
  const [errorGoogle, setErrorGoogle] = useState<string | null>(null);
  const [cargandoGoogle, setCargandoGoogle] = useState(false);
  const [modoCorreo, setModoCorreo] = useState<'login' | 'registro'>('login');
  const [nombreCorreo, setNombreCorreo] = useState('');
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [repetirClaveRegistro, setRepetirClaveRegistro] = useState('');
  const [errorCorreo, setErrorCorreo] = useState<string | null>(null);
  const [mensajeCorreo, setMensajeCorreo] = useState<string | null>(null);
  const [cargandoCorreo, setCargandoCorreo] = useState(false);
  const [recuperacionPersonal, setRecuperacionPersonal] = useState(false);
  const [codigoRecuperacion, setCodigoRecuperacion] = useState('');
  const [nuevaClaveRecuperacion, setNuevaClaveRecuperacion] = useState('');
  const [repetirClaveRecuperacion, setRepetirClaveRecuperacion] = useState('');
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const confirmarEnEstaPestana = () => {
      setModoCorreo('login');
      setErrorCorreo(null);
      setMensajeCorreo('Correo confirmado. Ya puedes iniciar sesión en esta pestaña.');
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === EMAIL_CONFIRMATION_STORAGE_KEY && event.newValue) {
        confirmarEnEstaPestana();
      }
    };
    const channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(EMAIL_CONFIRMATION_CHANNEL)
      : null;
    const onBroadcast = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'email-confirmed') confirmarEnEstaPestana();
    };

    channel?.addEventListener('message', onBroadcast);
    window.addEventListener('storage', onStorage);
    return () => {
      channel?.removeEventListener('message', onBroadcast);
      channel?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (params.get('clave_actualizada') === '1') {
      setMensajeCorreo('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
    }
    if (params.get('email_confirmed') === '1') {
      setModoCorreo('login');
      setMensajeCorreo('Correo verificado. Puedes volver a la pestaña de inicio de sesión.');
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(EMAIL_CONFIRMATION_CHANNEL);
        channel.postMessage({ type: 'email-confirmed' });
        channel.close();
      } else {
        try {
          localStorage.setItem(EMAIL_CONFIRMATION_STORAGE_KEY, `${Date.now()}-${Math.random()}`);
        } catch {
          setMensajeCorreo('Correo verificado. Vuelve a la pestaña donde iniciaste el registro para iniciar sesión.');
        }
      }
    }
    if (window.location.hash.includes('access_token=')) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  }, [params]);

  /** Redirige según el tipo de usuario autenticado. */
  function redirigirPorTipo(destinoCliente?: string) {
    if (destinoCliente) {
      navigate(destinoCliente);
      return;
    }
    const retorno = params.get('returnTo');
    if (retorno && retorno.startsWith('/cliente/') && !retorno.startsWith('//')) {
      navigate(retorno, { replace: true });
      return;
    }
    const mesaParam = params.get('mesa');
    if (params.get('redirect') === 'comanda') {
      navigate('/cliente/comanda');
      return;
    }
    const modoAtencion = params.get('modo');
    if (mesaParam && modoAtencion) {
      navigate(`/cliente/mesa/${encodeURIComponent(mesaParam)}`);
      return;
    }
    const destino = mesaParam
      ? `/cliente/inicio?mesa=${encodeURIComponent(mesaParam)}`
      : '/cliente/inicio';
    navigate(destino);
  }

  /** Intenta login de personal; si falla, intenta login de cliente. */
  async function enviarLoginUnificado(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCorreo(null);
    setMensajeCorreo(null);
    setCargandoCorreo(true);
    const identificador = correo.trim();
    const password = clave;
    try {
      if (identificador.includes('@')) {
        const session = await clientePasswordLogin(identificador.toLowerCase(), password);
        establecerSesion(session);
        redirigirPorTipo();
      } else {
        const destino = await loginPersonal({ logeo: identificador, clave: password });
        navigate(destino || '/admin', { replace: true });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'No se pudo completar la solicitud.';
      if (msg === 'NETWORK_ERROR') {
        setErrorCorreo('No fue posible conectar con el servidor. Reintente.');
      } else if (identificador.includes('@')) {
        setErrorCorreo(msg);
      } else if (msg === 'BLOQUEADO') {
        setErrorCorreo('La cuenta está bloqueada. Pide al administrador que genere una nueva clave temporal.');
      } else if (msg === 'INACTIVO') {
        setErrorCorreo('La cuenta o el empleado están inactivos. Contacta al administrador.');
      } else if (msg === 'CREDENCIALES_INVALIDAS') {
        setErrorCorreo('Usuario o clave temporal incorrectos. Usa el nombre de usuario asignado, no el correo, y copia la clave temporal completa.');
      } else {
        setErrorCorreo(
          'Usuario o contraseña incorrectos. Verifica tus credenciales asignadas por administración.',
        );
      }
    } finally {
      setCargandoCorreo(false);
    }
  }

  async function enviarRegistroCliente(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCorreo(null);
    setMensajeCorreo(null);
    setCargandoCorreo(true);
    const email = correo.trim().toLowerCase();
    try {
      const nombre = nombreCorreo.trim();
      if (nombre.length < 2) throw new Error('Ingresa tu nombre para crear la cuenta.');
      if (clave.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
      if (clave !== repetirClaveRegistro) throw new Error('Las contraseñas no coinciden.');
      await clienteRegistrarCorreo(email, clave, nombre);
      setMensajeCorreo('Te enviamos un correo para verificar tu cuenta. Revisa también la carpeta de spam.');
      setModoCorreo('login');
      setRepetirClaveRegistro('');
    } catch (error) {
      setErrorCorreo(error instanceof Error ? error.message : 'No se pudo completar la solicitud. Inténtalo nuevamente.');
    } finally {
      setCargandoCorreo(false);
    }
  }

  async function solicitarCambioClave() {
    setErrorCorreo(null);
    setMensajeCorreo(null);
    const identificador = correo.trim();
    if (!identificador) {
      setErrorCorreo('Escribe tu usuario o correo para solicitar el código.');
      return;
    }
    setCargandoCorreo(true);
    try {
      if (identificador.includes('@')) {
        const email = identificador.toLowerCase();
        await clienteSolicitarRestablecimiento(email);
        navigate(`/cliente/restablecer?email=${encodeURIComponent(email)}`);
      } else {
        await solicitarRecuperacionClave(identificador);
        setRecuperacionPersonal(true);
        setMensajeCorreo('Si la cuenta tiene un correo válido, recibirás un código de verificación.');
      }
    } catch (error) {
      setErrorCorreo(error instanceof Error ? error.message : 'No se pudo solicitar el cambio de contraseña.');
    } finally {
      setCargandoCorreo(false);
    }
  }

  async function guardarRecuperacionPersonal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCorreo(null);
    setMensajeCorreo(null);
    if (nuevaClaveRecuperacion.length < 8) {
      setErrorCorreo('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (!codigoRecuperacion.trim()) {
      setErrorCorreo('Ingresa el código recibido por correo.');
      return;
    }
    if (nuevaClaveRecuperacion !== repetirClaveRecuperacion) {
      setErrorCorreo('Las contraseñas no coinciden.');
      return;
    }
    setCargandoCorreo(true);
    try {
      await completarRecuperacionClave(correo.trim(), codigoRecuperacion.trim(), nuevaClaveRecuperacion);
      setRecuperacionPersonal(false);
      setCodigoRecuperacion('');
      setNuevaClaveRecuperacion('');
      setRepetirClaveRecuperacion('');
      setClave('');
      setMensajeCorreo('Contraseña actualizada. Ya puedes iniciar sesión.');
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      setErrorCorreo(code === 'INVALID_CODE' ? 'El código es incorrecto o venció.' : 'No se pudo cambiar la contraseña. Inténtalo nuevamente.');
    } finally {
      setCargandoCorreo(false);
    }
  }

  // Google Sign-In (cliente)
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
    if (!clientId) return;
    let cancelado = false;
    let anchoBotonGoogle = 0;
    let observadorBotonGoogle: ResizeObserver | null = null;
    googleClienteCallbackActual = async (resp) => {
      if (!resp.credential) {
        setErrorGoogle('No se pudo obtener la credencial de Google.');
        return;
      }
      setCargandoGoogle(true);
      setErrorGoogle(null);
      try {
        const sesion = await clienteGoogleLogin(resp.credential);
        establecerSesion(sesion);
        redirigirPorTipo();
      } catch (e) {
        setErrorGoogle((e as Error)?.message ?? 'No fue posible validar con Google. Reintente.');
      } finally {
        setCargandoGoogle(false);
      }
    };

    function renderizarBotonGoogle() {
      const contenedor = googleBtnRef.current;
      if (cancelado || !window.google?.accounts?.id || !contenedor) return;
      const anchoContenedor = Math.floor(contenedor.getBoundingClientRect().width);
      if (anchoContenedor < 1) return;
      const ancho = Math.max(120, Math.min(400, anchoContenedor));
      if (ancho === anchoBotonGoogle && contenedor.childElementCount > 0) return;
      anchoBotonGoogle = ancho;
      contenedor.replaceChildren();
      window.google.accounts.id.renderButton(contenedor, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: ancho,
      });
    }

    function init() {
      if (cancelado || !window.google?.accounts?.id || !googleBtnRef.current) return;
      if (googleClienteClientIdInicializado !== clientId) {
        window.google.accounts.id.initialize({
          client_id: clientId!,
          callback: async (resp: GoogleCredentialResponse) => {
            if (!googleClienteCallbackActual) return;
            await googleClienteCallbackActual(resp);
          },
        });
        googleClienteClientIdInicializado = clientId!;
      }
      renderizarBotonGoogle();
      if (!observadorBotonGoogle && typeof ResizeObserver !== 'undefined') {
        observadorBotonGoogle = new ResizeObserver(renderizarBotonGoogle);
        observadorBotonGoogle.observe(googleBtnRef.current);
      }
    }

    if (window.google?.accounts?.id) {
      init();
    } else {
      const existente = document.querySelector<HTMLScriptElement>('script[data-google-gsi]');
      if (existente) {
        existente.addEventListener('load', init, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleGsi = 'true';
        script.onload = init;
        document.head.appendChild(script);
      }
    }
    return () => {
      cancelado = true;
      observadorBotonGoogle?.disconnect();
      googleClienteCallbackActual = null;
    };
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-[#0e0705] font-[Plus_Jakarta_Sans] text-[#ffdf9a] antialiased selection:bg-[#b91c1c] selection:text-white">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-br from-[#120806] via-[#1b0808] to-[#0b0504]">
        <picture>
          <source media="(min-width: 1024px)" srcSet={HERO_DESKTOP} />
          <img
            alt="Cocina Chifa Yemheng"
            src={HERO_MOBILE}
            className="h-full w-full scale-105 object-cover object-center brightness-[0.78] contrast-[1.08] saturate-[1.12] lg:object-[45%_35%]"
            onError={ocultarSiFalla}
          />
        </picture>
        <div className="absolute inset-0 bg-gradient-to-b from-[#0a0502]/85 via-[#120902]/60 to-[#0a0502]/95 lg:bg-gradient-to-r lg:from-[#0d0504]/95 lg:via-[#190606]/65 lg:to-[#090302]/95" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0e0604] via-transparent to-[#1a0707]/75" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(185,28,28,0.22)_0%,_transparent_70%)]" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col justify-between px-5 py-5 select-none lg:max-w-7xl lg:px-14 lg:py-8">
        <header className="flex w-full items-center justify-between gap-3 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-[#1e0a08]/80 p-0.5 shadow-[0_0_20px_rgba(217,119,7,0.3)] ring-2 ring-[#d97707]/60 backdrop-blur-md">
              <img alt="Yemheng Chifa Tradicional Sello Oficial" src={SELLO} className="h-full w-full rounded-full object-cover" onError={ocultarSiFalla} />
            </div>
            <div className="flex flex-col">
              <span className="flex items-center gap-2 text-sm font-bold tracking-widest text-[#ffdcc3] uppercase">
                Yemheng <span className="font-[Newsreader] text-xs font-normal tracking-normal text-[#d97707] italic">益恒</span>
              </span>
              <span className="text-[10px] font-semibold tracking-[0.2em] text-[#e4beb9]/70 uppercase">
                Chifa Tradicional · Lima
              </span>
            </div>
          </div>
        </header>

        <div className="my-auto grid w-full grid-cols-1 items-center gap-8 py-4 lg:grid-cols-12 lg:gap-12 lg:py-6">
          <div className="hidden flex-col justify-center space-y-6 text-left lg:col-span-6 lg:flex xl:col-span-7 lg:pr-6">
            <div className="inline-flex items-center gap-2 self-start rounded-full border border-[#b91c1c]/40 bg-[#3d1210]/60 px-3.5 py-1 backdrop-blur-md">
              <span className="font-[Newsreader] text-base text-[#ffdcc3]">益 恒</span>
              <span className="h-1 w-1 rounded-full bg-[#d97707]" />
              <span className="text-xs font-semibold tracking-widest text-[#ffb77d] uppercase">
                Un acceso para todos
              </span>
            </div>
            <div className="space-y-3">
              <h1 className="font-[Epilogue] text-4xl font-bold tracking-tight text-[#fff2e0] xl:text-5xl">
                Una sola puerta <br />
                <span className="font-[Newsreader] font-normal text-[#ffb77d] italic drop-shadow-[0_2px_12px_rgba(217,119,7,0.35)]">
                  para todos
                </span>
              </h1>
              <p className="max-w-lg text-sm leading-relaxed text-[#e4beb9]/90 sm:text-base">
                Ingresa con tu usuario de personal o con tu Gmail de cliente. Te llevaremos al espacio correspondiente.
              </p>
            </div>
          </div>

          <div className="flex w-full justify-center lg:col-span-6 lg:justify-end xl:col-span-5">
            <div className="relative w-full max-w-md space-y-5 overflow-hidden rounded-2xl border border-amber-500/30 bg-[#180907]/85 p-6 shadow-[0_12px_45px_rgba(0,0,0,0.65)] backdrop-blur-xl sm:p-8">
              <div className="absolute top-0 right-0 left-0 h-1 bg-gradient-to-r from-[#b91c1c] via-[#d97707] to-[#b91c1c]" />
              <div className="space-y-1">
                <h2 className="font-[Epilogue] text-2xl font-bold tracking-tight text-[#fff4e8]">
                  {modoCorreo === 'registro' ? 'Crear cuenta de cliente' : 'Iniciar sesión'}
                </h2>
              </div>

              <form onSubmit={recuperacionPersonal ? guardarRecuperacionPersonal : modoCorreo === 'registro' ? enviarRegistroCliente : enviarLoginUnificado} className="relative space-y-4" noValidate>
                <div className={modoCorreo === 'login' && !recuperacionPersonal ? 'space-y-3' : 'hidden'}>
                  {import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
                    <div className="space-y-2">
                      <div ref={googleBtnRef} className="flex w-full min-w-0 justify-center" />
                      {cargandoGoogle && <p className="text-center text-xs text-white/80">Validando con Google…</p>}
                      {errorGoogle && (
                        <p className="rounded-lg border border-[#ff8f8f]/30 bg-[#551010]/85 px-3 py-2 text-center text-xs font-semibold text-[#ffb4ab]">{errorGoogle}</p>
                      )}
                      <p className="text-center text-[11px] text-white/60">Google inicia sesión o crea tu cuenta de cliente automáticamente.</p>
                    </div>
                  ) : (
                    null
                  )}
                  <div className="flex items-center gap-2.5">
                    <span className="h-[1px] flex-1 bg-white/25" />
                    <span className="text-[11px] tracking-wider text-white/70 uppercase">Ingresa tus credenciales</span>
                    <span className="h-[1px] flex-1 bg-white/25" />
                  </div>
                </div>

                {modoCorreo === 'registro' && (
                  <p className="text-center text-xs text-[#e4beb9]/80">
                    Registro manual de cliente
                  </p>
                )}

                {modoCorreo === 'registro' && !recuperacionPersonal && (
                  <div className="space-y-1.5">
                    <label htmlFor="cli-name" className="block text-xs font-medium text-[#ffdcc3]">
                      Nombre completo <span className="text-[#ffb4ab]">*</span>
                    </label>
                    <input
                      id="cli-name"
                      type="text"
                      autoComplete="name"
                      value={nombreCorreo}
                      onChange={(e) => setNombreCorreo(e.target.value)}
                      placeholder="Tu nombre"
                      required
                      minLength={2}
                      maxLength={100}
                      className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 px-3.5 text-sm text-[#fff4e8] shadow-inner transition-all outline-none placeholder:text-[#ab8985]/60 focus:border-[#d97707] focus:ring-1 focus:ring-[#d97707]"
                    />
                  </div>
                )}

                {!recuperacionPersonal && <div className="space-y-1.5">
                  <label htmlFor="cli-user" className="block text-xs font-medium text-[#ffdcc3]">
                    {modoCorreo === 'registro' ? 'Gmail' : 'Usuario o Gmail'} <span className="text-[#ffb4ab]">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span className="material-symbols-outlined pointer-events-none absolute left-3.5 text-lg text-[#ffb77d]/70">
                      person
                    </span>
                    <input
                      id="cli-user"
                      type={modoCorreo === 'registro' ? 'email' : 'text'}
                      autoComplete={modoCorreo === 'registro' ? 'email' : 'username'}
                      value={correo}
                      onChange={(e) => setCorreo(e.target.value)}
                      placeholder={modoCorreo === 'registro' ? 'tu.nombre@gmail.com' : 'Nombre de usuario o tu.nombre@gmail.com'}
                      required
                      className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 pr-3.5 pl-10 text-sm text-[#fff4e8] shadow-inner transition-all outline-none placeholder:text-[#ab8985]/60 focus:border-[#d97707] focus:ring-1 focus:ring-[#d97707]"
                    />
                  </div>
                </div>}

                {!recuperacionPersonal ? <div className="space-y-1.5">
                  <label htmlFor="cli-pass" className="block text-xs font-medium text-[#ffdcc3]">
                    Contraseña <span className="text-[#ffb4ab]">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span className="material-symbols-outlined pointer-events-none absolute left-3.5 text-lg text-[#ffb77d]/70">key</span>
                    <input
                      id="cli-pass"
                      type={verClave ? 'text' : 'password'}
                      autoComplete={modoCorreo === 'registro' ? 'new-password' : 'current-password'}
                      value={clave}
                      onChange={(e) => setClave(e.target.value)}
                      placeholder="••••••••••••"
                      minLength={modoCorreo === 'registro' ? 8 : undefined}
                      required
                      className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 pr-11 pl-10 text-sm text-[#fff4e8] shadow-inner transition-all outline-none placeholder:text-[#ab8985]/60 focus:border-[#d97707] focus:ring-1 focus:ring-[#d97707]"
                    />
                    <button
                      type="button"
                      aria-label={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      onClick={() => setVerClave((v) => !v)}
                      className="absolute right-3 flex items-center justify-center rounded p-1 text-[#ffb77d]/70 transition-colors hover:text-[#ffdcc3]"
                    >
                      <span className="material-symbols-outlined text-lg">{verClave ? 'visibility_off' : 'visibility'}</span>
                    </button>
                  </div>
                </div> : (
                  <>
                    <p className="text-center text-xs text-[#e4beb9]/80">Código enviado para la cuenta <b>{correo.trim()}</b>.</p>
                    <label className="block space-y-1.5 text-xs font-medium text-[#ffdcc3]">
                      Código de verificación
                      <input inputMode="numeric" autoComplete="one-time-code" value={codigoRecuperacion} onChange={(e) => setCodigoRecuperacion(e.target.value)} required className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 px-3.5 text-sm text-[#fff4e8]" />
                    </label>
                    <label className="block space-y-1.5 text-xs font-medium text-[#ffdcc3]">
                      Nueva contraseña
                      <input type="password" autoComplete="new-password" minLength={8} value={nuevaClaveRecuperacion} onChange={(e) => setNuevaClaveRecuperacion(e.target.value)} required className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 px-3.5 text-sm text-[#fff4e8]" />
                    </label>
                    <label className="block space-y-1.5 text-xs font-medium text-[#ffdcc3]">
                      Repetir contraseña
                      <input type="password" autoComplete="new-password" minLength={8} value={repetirClaveRecuperacion} onChange={(e) => setRepetirClaveRecuperacion(e.target.value)} required className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 px-3.5 text-sm text-[#fff4e8]" />
                    </label>
                  </>
                )}

                {modoCorreo === 'registro' && !recuperacionPersonal && (
                  <div className="space-y-1.5">
                    <label htmlFor="cli-pass-confirm" className="block text-xs font-medium text-[#ffdcc3]">
                      Repetir contraseña <span className="text-[#ffb4ab]">*</span>
                    </label>
                    <input
                      id="cli-pass-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={repetirClaveRegistro}
                      onChange={(e) => setRepetirClaveRegistro(e.target.value)}
                      placeholder="Repite tu contraseña"
                      minLength={8}
                      required
                      className="h-11 w-full rounded-lg border border-[#5b403d] bg-[#250d09]/90 px-3.5 text-sm text-[#fff4e8] shadow-inner transition-all outline-none placeholder:text-[#ab8985]/60 focus:border-[#d97707] focus:ring-1 focus:ring-[#d97707]"
                    />
                  </div>
                )}

                {!recuperacionPersonal && <div className="flex items-center justify-between pt-1">
                  {modoCorreo === 'login' ? (
                    <>
                      <label className="flex cursor-pointer items-center gap-2 select-none">
                        <input type="checkbox" defaultChecked className="h-4 w-4 cursor-pointer rounded border-[#5b403d] bg-[#250d09] accent-[#b91c1c]" />
                        <span className="text-xs text-[#ffdcc3]/90">Recordarme</span>
                      </label>
                      <button type="button" disabled={cargandoCorreo} onClick={() => void solicitarCambioClave()} className="text-xs text-[#ffb77d] underline decoration-[#ffb77d]/50 underline-offset-2 hover:text-[#ffdcc3] disabled:opacity-60">
                        ¿Olvidaste tu contraseña?
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-[#e4beb9]/70">{modoCorreo === 'registro' ? 'Usa al menos 8 caracteres.' : ''}</span>
                  )}
                </div>}

                {errorCorreo && (
                  <p role="alert" className="rounded-lg border border-[#ff8f8f]/30 bg-[#551010]/85 px-3 py-2 text-center text-xs font-semibold text-[#ffb4ab]">{errorCorreo}</p>
                )}
                {mensajeCorreo && (
                  <p role="status" aria-live="polite" className="rounded-lg border border-emerald-300/25 bg-emerald-950/50 px-3 py-2 text-center text-xs font-semibold text-emerald-100">{mensajeCorreo}</p>
                )}

                <button
                  type="submit"
                  disabled={cargandoCorreo}
                  className="w-full py-3 rounded-xl bg-[#d97707] px-4 text-sm font-bold text-[#0e0705] shadow-lg transition hover:bg-[#b45309] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {cargandoCorreo ? 'Procesando…' : recuperacionPersonal ? 'Cambiar contraseña' : modoCorreo === 'registro' ? 'Crear cuenta de cliente' : 'Ingresar'}
                </button>

                {recuperacionPersonal && (
                  <button type="button" onClick={() => { setRecuperacionPersonal(false); setCodigoRecuperacion(''); setMensajeCorreo(null); }} className="w-full text-xs text-[#ffb77d] underline">
                    Volver al inicio de sesión
                  </button>
                )}

                <div className="pt-1 text-center">
                  {modoCorreo === 'login' ? (
                    <>
                      <p className="text-xs text-[#e4beb9]/70">¿Eres cliente y aún no tienes cuenta?</p>
                      <button type="button" onClick={() => { setModoCorreo('registro'); setErrorCorreo(null); setMensajeCorreo(null); setRepetirClaveRegistro(''); }} className="text-xs font-medium text-[#ffb77d] underline decoration-[#ffb77d]/50 underline-offset-2 hover:text-[#ffdcc3]">
                        Crear cuenta de cliente
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-[#e4beb9]/70">¿Ya tienes cuenta de cliente?</p>
                      <button type="button" onClick={() => { setModoCorreo('login'); setErrorCorreo(null); setMensajeCorreo(null); setRepetirClaveRegistro(''); }} className="text-xs font-medium text-[#ffb77d] underline decoration-[#ffb77d]/50 underline-offset-2 hover:text-[#ffdcc3]">
                        Inicia sesión
                      </button>
                    </>
                  )}
                </div>
              </form>

              <div className="pt-1 text-center">
                <p className="text-xs text-[#e4beb9]/70">
                  ¿No tienes una cuenta asignada?
                  <span className="ml-1 font-medium text-[#ffb77d]">Contactar al Administrador</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <footer className="flex w-full flex-col items-center justify-between gap-2 border-t border-[#5b403d]/30 pt-4 pb-2 text-xs text-[#e4beb9]/60 sm:flex-row">
          <p>© 2025 Chifa Yemheng. Todos los derechos reservados.</p>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-[#ffb77d]/90">
              <span className="material-symbols-outlined text-sm text-[#d97707]">group</span>
              Uso interno · Toda acción queda auditada
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
