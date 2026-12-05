import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LocateFixed, LoaderCircle, MapPin, Pencil, QrCode, Search, Truck, X } from 'lucide-react';
import { NumericInput } from '../../../components/numeric-input';
import { Loading } from '../../../components/ui';
import { MapLeaflet } from '../../../shared/ui/MapLeaflet';
import { api } from '../../../shared/services/api-client';
import {
  actualizarParametros,
  getParametros,
  guardarTarifaDistrito,
  listarTarifasDistrito,
  reversarGeocodificacion,
  reversarGeocodificacionDetallada,
  sugerirDirecciones,
} from './delivery-parametros-service';
import type {
  Departamento,
  Distrito,
  ParametrosNegocio,
  Provincia,
  SugerenciaDireccion,
  TarifaDistrito,
  TarifaForm,
} from './delivery-parametros-types';

const INPUT =
  'w-full rounded-lg border border-[#D9D9D9] bg-[#F5F5F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#A61E22]';
const PERU_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-18.35, -81.4],
  [0.2, -68.6],
];
const TARIFAS_POR_PAGINA = 10;

interface MaestrosGeograficos {
  departamentos: Departamento[];
  provincias: Provincia[];
  distritos: Distrito[];
}

interface FiltrosGeograficosDetectados {
  departamento: Departamento | null;
  provincia: Provincia | null;
  distrito: Distrito | null;
}

function normalizarNombreGeografico(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(departamento|provincia|distrito)\s+(de|del)\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function buscarUbicacionMaestra<T>(
  registros: T[],
  obtenerNombre: (registro: T) => string,
  candidatos: string[],
): T | null {
  const normalizados = candidatos.map(normalizarNombreGeografico).filter(Boolean);
  const exacto = registros.find((registro) =>
    normalizados.includes(normalizarNombreGeografico(obtenerNombre(registro))),
  );
  if (exacto) return exacto;

  return registros.find((registro) => {
    const nombre = normalizarNombreGeografico(obtenerNombre(registro));
    return nombre.length >= 3 && normalizados.some((candidato) =>
      candidato.length >= 3 && (candidato.includes(nombre) || nombre.includes(candidato)),
    );
  }) ?? null;
}

function detectarFiltrosGeograficos(
  componentes: Record<string, string>,
  maestros: MaestrosGeograficos,
): FiltrosGeograficosDetectados {
  const departamentosDetectados = [
    componentes.state,
    componentes.region,
    componentes.state_district,
  ].filter((valor): valor is string => Boolean(valor));
  const provinciasDetectadas = [
    componentes.province,
    componentes.county,
    componentes.municipality,
  ].filter((valor): valor is string => Boolean(valor));
  const distritosDetectados = [
    componentes.city_district,
    componentes.suburb,
    componentes.neighbourhood,
    componentes.city,
    componentes.town,
    componentes.village,
    componentes.hamlet,
    componentes.borough,
    componentes.municipality,
    componentes.county,
  ].filter((valor): valor is string => Boolean(valor));
  const todosLosComponentes = Object.values(componentes);
  const departamento = buscarUbicacionMaestra(
    maestros.departamentos,
    (registro) => registro.d_departamento,
    [...departamentosDetectados, ...todosLosComponentes],
  );
  const provinciasDisponibles = maestros.provincias.filter((registro) =>
    !departamento || registro.id_departamento === departamento.id_departamento,
  );
  const provincia = buscarUbicacionMaestra(
    provinciasDisponibles,
    (registro) => registro.d_provincia,
    [...provinciasDetectadas, ...todosLosComponentes],
  );
  const distritosDisponibles = maestros.distritos.filter((registro) =>
    !provincia || registro.id_provincia === provincia.id_provincia,
  );
  const distrito = buscarUbicacionMaestra(
    distritosDisponibles,
    (registro) => registro.d_distrito,
    [...distritosDetectados, ...todosLosComponentes],
  );

  return { departamento, provincia, distrito };
}

export function ParametrosDeliveryPage() {
  const [params, setParams] = useState<ParametrosNegocio | null>(null);
  const [tarifas, setTarifas] = useState<TarifaDistrito[]>([]);
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [provincias, setProvincias] = useState<Provincia[]>([]);
  const [distritos, setDistritos] = useState<Distrito[]>([]);
  const [departamentoFiltro, setDepartamentoFiltro] = useState<number | null>(null);
  const [provinciaFiltro, setProvinciaFiltro] = useState<number | null>(null);
  const [distritoFiltro, setDistritoFiltro] = useState<number | null>(null);
  const [paginaTarifa, setPaginaTarifa] = useState(1);
  const [errorMaestros, setErrorMaestros] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [direccion, setDireccion] = useState('');
  const [radioCobertura, setRadioCobertura] = useState('');
  const [radioPedidoQr, setRadioPedidoQr] = useState('40');
  const [opcionMapa, setOpcionMapa] = useState<'delivery' | 'qr'>('delivery');
  const [modalTarifasAbierto, setModalTarifasAbierto] = useState(false);
  const [modalRadioQrAbierto, setModalRadioQrAbierto] = useState(false);
  const [tarifaModal, setTarifaModal] = useState<TarifaDistrito | null>(null);
  const [tarifaForm, setTarifaForm] = useState<TarifaForm | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardandoConfiguracionLocal, setGuardandoConfiguracionLocal] = useState(false);
  const [guardandoRadioCobertura, setGuardandoRadioCobertura] = useState(false);
  const [guardandoRadioQr, setGuardandoRadioQr] = useState(false);
  const [errorRadioCobertura, setErrorRadioCobertura] = useState<string | null>(null);
  const [avisoRadioCobertura, setAvisoRadioCobertura] = useState<string | null>(null);
  const [errorRadioQr, setErrorRadioQr] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [sugerencias, setSugerencias] = useState<SugerenciaDireccion[]>([]);
  const [verSugerencias, setVerSugerencias] = useState(false);
  const [busquedaTarifa, setBusquedaTarifa] = useState('');
  const [centroMapa, setCentroMapa] = useState<[number, number] | null>(null);
  const [puntoLocalVista, setPuntoLocalVista] = useState<[number, number] | null>(null);
  const [ubicacionCargando, setUbicacionCargando] = useState(false);
  const [errorUbicacion, setErrorUbicacion] = useState<string | null>(null);
  const maestrosRef = useRef<MaestrosGeograficos | null>(null);
  const ubicacionRequestRef = useRef(0);

  const cargar = async (detectarUbicacionInicial = false) => {
    setCargando(true);
    setError(null);
    try {
      const [p, t, maestros] = await Promise.all([
        getParametros(),
        listarTarifasDistrito(),
        detectarUbicacionInicial ? cargarMaestros() : Promise.resolve(maestrosRef.current),
      ]);
      setParams(p);
      setDireccion(p.direccionLocal ?? '');
      setRadioCobertura(p.radioCoberturaKm != null ? String(p.radioCoberturaKm) : '');
      setRadioPedidoQr(p.radioPedidoQrMetros == null ? '40' : String(p.radioPedidoQrMetros));
      setTarifas(t);
      if (detectarUbicacionInicial && p.latLocal != null && p.lngLocal != null && maestros) {
        const ubicacion = await reversarGeocodificacionDetallada(p.latLocal, p.lngLocal);
        if (ubicacion) {
          const filtros = detectarFiltrosGeograficos(ubicacion.componentes, maestros);
          setDepartamentoFiltro(filtros.departamento?.id_departamento ?? null);
          setProvinciaFiltro(filtros.provincia?.id_provincia ?? null);
          setDistritoFiltro(filtros.distrito?.id_distrito ?? null);
        }
      }
    } catch {
      setError('No fue posible cargar los parámetros.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar(true);
  }, []);

  const cargarMaestros = async (): Promise<MaestrosGeograficos | null> => {
    try {
      const [departamentosData, provinciasData, distritosData] = await Promise.all([
        api.getDepartamentos(),
        api.getProvincias(),
        api.getDistritos(),
      ]);
      const maestros = {
        departamentos: departamentosData as Departamento[],
        provincias: provinciasData as Provincia[],
        distritos: distritosData as Distrito[],
      };
      maestrosRef.current = maestros;
      setDepartamentos(maestros.departamentos);
      setProvincias(maestros.provincias);
      setDistritos(maestros.distritos);
      setErrorMaestros(null);
      return maestros;
    } catch (loadError) {
      console.error('Error cargando los filtros del tarifario:', loadError);
      setErrorMaestros('No se pudieron cargar los filtros geográficos del tarifario.');
      return null;
    }
  };

  const provinciasFiltradas = useMemo(
    () => provincias.filter((provincia) => departamentoFiltro === null || provincia.id_departamento === departamentoFiltro),
    [provincias, departamentoFiltro],
  );

  const distritosFiltrados = useMemo(
    () => distritos.filter((distrito) => provinciaFiltro === null || distrito.id_provincia === provinciaFiltro),
    [distritos, provinciaFiltro],
  );

  const tarifasFiltradas = useMemo(() => {
    const q = busquedaTarifa.trim().toLowerCase();
    const provinciasPorId = new Map(provincias.map((provincia) => [provincia.id_provincia, provincia]));
    const distritosPorId = new Map(distritos.map((distrito) => [distrito.id_distrito, distrito]));

    return tarifas.filter((tarifa) => {
      const distrito = distritosPorId.get(tarifa.distritoId);
      const provincia = distrito ? provinciasPorId.get(distrito.id_provincia) : undefined;
      if (distritoFiltro !== null && tarifa.distritoId !== distritoFiltro) return false;
      if (provinciaFiltro !== null && distrito?.id_provincia !== provinciaFiltro) return false;
      if (departamentoFiltro !== null && provincia?.id_departamento !== departamentoFiltro) return false;
      return !q || tarifa.distrito.toLowerCase().includes(q);
    });
  }, [tarifas, busquedaTarifa, provincias, distritos, departamentoFiltro, provinciaFiltro, distritoFiltro]);

  const totalPaginasTarifas = Math.max(1, Math.ceil(tarifasFiltradas.length / TARIFAS_POR_PAGINA));
  const paginaTarifaActual = Math.min(paginaTarifa, totalPaginasTarifas);
  const tarifasPaginadas = useMemo(
    () => tarifasFiltradas.slice(
      (paginaTarifaActual - 1) * TARIFAS_POR_PAGINA,
      paginaTarifaActual * TARIFAS_POR_PAGINA,
    ),
    [tarifasFiltradas, paginaTarifaActual],
  );

  const aplicarUbicacion = async (
    lat: number,
    lng: number,
    exigirDireccion = false,
    filtrarGeografia = true,
  ) => {
    const requestId = ++ubicacionRequestRef.current;
    setUbicacionCargando(true);
    setErrorUbicacion(null);
    setAviso(null);
    setCentroMapa([lat, lng]);
    setPuntoLocalVista([lat, lng]);

    const dir = filtrarGeografia
      ? await reversarGeocodificacionDetallada(lat, lng)
      : await reversarGeocodificacion(lat, lng);
    if (requestId !== ubicacionRequestRef.current) return;
    const direccionActualizada = typeof dir === 'string'
      ? dir.slice(0, 200)
      : dir?.etiqueta.slice(0, 200) ?? null;
    if (exigirDireccion && !direccionActualizada) {
      setPuntoLocalVista(null);
      setCentroMapa(
        params?.latLocal != null && params.lngLocal != null
          ? [params.latLocal, params.lngLocal]
          : null,
      );
      setErrorUbicacion('No se pudo detectar la dirección de esta ubicación. Inténtalo nuevamente o selecciónala en el mapa.');
      setUbicacionCargando(false);
      return;
    }
    setDireccion(direccionActualizada ?? '');
    if (direccionActualizada) setBusqueda(direccionActualizada);

    if (filtrarGeografia && dir && typeof dir !== 'string') {
      const maestros = maestrosRef.current ?? await cargarMaestros();
      if (requestId !== ubicacionRequestRef.current) return;
      if (maestros) {
        const filtros = detectarFiltrosGeograficos(dir.componentes, maestros);
        setDepartamentoFiltro(filtros.departamento?.id_departamento ?? null);
        setProvinciaFiltro(filtros.provincia?.id_provincia ?? null);
        setDistritoFiltro(filtros.distrito?.id_distrito ?? null);
      } else {
        setDepartamentoFiltro(null);
        setProvinciaFiltro(null);
        setDistritoFiltro(null);
      }
      setPaginaTarifa(1);
    } else if (filtrarGeografia) {
      setDepartamentoFiltro(null);
      setProvinciaFiltro(null);
      setDistritoFiltro(null);
      setPaginaTarifa(1);
    }

    if (requestId !== ubicacionRequestRef.current) return;
    setAviso(
      direccionActualizada
        ? 'Punto y dirección detectados. Guarda la configuración para aplicar los cambios.'
        : 'Punto seleccionado. Completa la dirección y guarda la configuración.',
    );
    setUbicacionCargando(false);
  };

  const usarMiUbicacion = () => {
    setErrorUbicacion(null);
    setAviso(null);
    if (!navigator.geolocation) {
      setErrorUbicacion('Este navegador no permite obtener la ubicación. Puedes fijar el punto directamente en el mapa.');
      return;
    }

    setUbicacionCargando(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void aplicarUbicacion(
          Number(position.coords.latitude.toFixed(6)),
          Number(position.coords.longitude.toFixed(6)),
          true,
          true,
        );
      },
      (geoError) => {
        setUbicacionCargando(false);
        const mensaje = geoError.code === geoError.PERMISSION_DENIED
          ? 'No se autorizó el acceso a tu ubicación. Permítelo en el navegador e inténtalo nuevamente.'
          : geoError.code === geoError.POSITION_UNAVAILABLE
            ? 'El dispositivo no pudo determinar la ubicación. Revisa que el GPS esté activo.'
            : 'La búsqueda de ubicación tardó demasiado. Inténtalo nuevamente.';
        setErrorUbicacion(mensaje);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const buscarDireccion = async (q: string) => {
    setBusqueda(q);
    if (q.trim().length < 4) {
      setSugerencias([]);
      return;
    }
    setBuscando(true);
    try {
      setSugerencias(await sugerirDirecciones(q));
      setVerSugerencias(true);
    } finally {
      setBuscando(false);
    }
  };

  const guardarConfiguracionLocal = async () => {
    if (!params) return;
    const punto = puntoLocalVista ?? (
      params.latLocal != null && params.lngLocal != null
        ? [params.latLocal, params.lngLocal] as [number, number]
        : null
    );
    setGuardandoConfiguracionLocal(true);
    setErrorUbicacion(null);
    setAviso(null);
    try {
      const p = await actualizarParametros({
        latLocal: punto?.[0] ?? null,
        lngLocal: punto?.[1] ?? null,
        direccionLocal: direccion.trim() || null,
      });
      setParams(p);
      setDireccion(p.direccionLocal ?? '');
      setPuntoLocalVista(null);
      setCentroMapa(null);
      setAviso('Ubicación y dirección guardadas.');
    } catch (saveError) {
      console.error('Error guardando la configuración del local:', saveError);
      setErrorUbicacion('No se pudo guardar la ubicación, dirección y cobertura del local.');
    } finally {
      setGuardandoConfiguracionLocal(false);
    }
  };

  const guardarRadioCoberturaDelivery = async () => {
    const valor = radioCobertura.trim();
    const radio = valor === '' ? null : Number(valor);
    if (radio !== null && (!Number.isFinite(radio) || radio < 0)) {
      setErrorRadioCobertura('El radio de cobertura debe ser un número mayor o igual a cero.');
      setAvisoRadioCobertura(null);
      return;
    }

    setGuardandoRadioCobertura(true);
    setErrorRadioCobertura(null);
    setAvisoRadioCobertura(null);
    try {
      const actualizados = await actualizarParametros({ radioCoberturaKm: radio });
      setParams(actualizados);
      setRadioCobertura(actualizados.radioCoberturaKm != null ? String(actualizados.radioCoberturaKm) : '');
      setAvisoRadioCobertura('Radio de cobertura de delivery guardado.');
      setAviso(null);
    } catch (saveError) {
      console.error('Error guardando el radio de cobertura de delivery:', saveError);
      setErrorRadioCobertura('No se pudo guardar el radio de cobertura de delivery.');
    } finally {
      setGuardandoRadioCobertura(false);
    }
  };

  const cerrarModalTarifas = () => {
    if (guardandoRadioCobertura || tarifaModal) return;
    setRadioCobertura(String(params?.radioCoberturaKm ?? ''));
    setErrorRadioCobertura(null);
    setAvisoRadioCobertura(null);
    setModalTarifasAbierto(false);
  };

  const abrirEditarTarifa = (t: TarifaDistrito) => {
    setTarifaForm({ costoBase: t.costoBase, radioKm: t.radioKm, recargoKm: t.recargoKm });
    setFormError(null);
    setTarifaModal(t);
  };

  const guardarTarifaHandler = async () => {
    if (!tarifaModal || !tarifaForm) return;
    setGuardando(true);
    setFormError(null);
    try {
      await guardarTarifaDistrito(tarifaModal.distritoId, tarifaForm);
      setTarifaModal(null);
      await cargar();
    } catch {
      setFormError('No se pudo guardar la tarifa. Reintente.');
    } finally {
      setGuardando(false);
    }
  };

  const guardarRadioPedidoQr = async () => {
    const radio = Number(radioPedidoQr.trim());
    if (!Number.isInteger(radio) || radio < 1 || radio > 5000) {
      setErrorRadioQr('El radio debe ser un número entero entre 1 y 5000 metros.');
      return;
    }

    setGuardandoRadioQr(true);
    setErrorRadioQr(null);
    try {
      const actualizados = await actualizarParametros({ radioPedidoQrMetros: radio });
      setParams(actualizados);
      setRadioPedidoQr(actualizados.radioPedidoQrMetros == null
        ? String(radio)
        : String(actualizados.radioPedidoQrMetros));
      setAviso('Radio para pedidos QR guardado.');
      setModalRadioQrAbierto(false);
    } catch (saveError: unknown) {
      console.error('Error guardando el radio para pedidos QR:', saveError);
      setErrorRadioQr('No se pudo guardar el radio para pedidos QR.');
    } finally {
      setGuardandoRadioQr(false);
    }
  };

  const cerrarModalRadioQr = () => {
    if (guardandoRadioQr) return;
    setRadioPedidoQr(String(params?.radioPedidoQrMetros ?? 40));
    setErrorRadioQr(null);
    setModalRadioQrAbierto(false);
  };

  const tienePunto = params?.latLocal != null && params?.lngLocal != null;
  const puntoLocalActual = puntoLocalVista
    ?? (tienePunto ? [params!.latLocal!, params!.lngLocal!] as [number, number] : null);

  const pinsLocal = useMemo(
    () => puntoLocalActual
      ? [{ lat: puntoLocalActual[0], lng: puntoLocalActual[1], label: 'Local', color: 'red' as const }]
      : [],
    [puntoLocalActual],
  );

  const centroMapaActual: [number, number] | undefined =
    centroMapa ?? (tienePunto ? [params!.latLocal!, params!.lngLocal!] : undefined);
  const radioCoberturaVista = radioCobertura.trim() === '' ? undefined : Number(radioCobertura);
  const radioPedidoQrMapa = (params?.radioPedidoQrMetros ?? 40) / 1000;
  const radioMapaSeleccionado = opcionMapa === 'qr' ? radioPedidoQrMapa : radioCoberturaVista;
  const radioCoberturaMapa = radioMapaSeleccionado !== undefined
    && Number.isFinite(radioMapaSeleccionado)
    && radioMapaSeleccionado > 0
    ? radioMapaSeleccionado
    : undefined;

  return (
    <div className="flex w-full flex-col gap-6 pb-12">
      <div>
        <nav className="flex items-center gap-2 text-[11px] tracking-wider text-[#333333]/60 uppercase">
          <span>Inicio</span>
          <span>/</span>
          <span className="font-bold text-[#A61E22]">Parámetros</span>
        </nav>
        <h1 className="mt-1 font-[Newsreader] text-3xl font-medium text-[#7F1518]">Parámetros</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#333333]/70">
          Configure la ubicación del local, las tarifas de delivery por distrito y el radio de proximidad para pedidos QR.
        </p>
      </div>

      {cargando ? (
        <Loading text="Cargando parámetros…" />
      ) : error ? (
        <div className="rounded-xl bg-white p-6 text-center shadow-sm">
          <p>{error}</p>
          <button
            onClick={() => void cargar()}
            className="mt-3 cursor-pointer rounded-lg bg-[#A61E22] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518]"
          >
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {aviso ? <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{aviso}</div> : null}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <div>
                <h2 className="font-[Newsreader] text-lg font-medium text-[#7F1518]">Punto del local</h2>
              </div>
              <p className="mt-1 text-xs text-[#333333]/60">Busque la dirección o haga clic en el mapa para fijar el origen.</p>
              <div className="mt-3 flex items-start gap-2">
                <div className="relative min-w-0 flex-1">
                  <input
                    value={busqueda}
                    onChange={(e) => void buscarDireccion(e.target.value)}
                    onFocus={() => setVerSugerencias(true)}
                    onBlur={() => window.setTimeout(() => setVerSugerencias(false), 200)}
                    placeholder="Ej: Av. Los Incas, Ica"
                    className={`${INPUT} pr-10`}
                  />
                  <Search
                    size={18}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[#D4A017]"
                  />
                  {verSugerencias && (buscando || sugerencias.length > 0) ? (
                    <ul className="absolute z-40 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-[#D9D9D9] bg-white shadow-lg">
                      {buscando ? <li className="px-3 py-2 text-xs text-[#333333]/60">Buscando…</li> : null}
                      {sugerencias.map((s, i) => (
                        <li key={`${s.lat}-${s.lng}-${i}`}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setVerSugerencias(false);
                              setBusqueda(s.etiqueta);
                              void aplicarUbicacion(s.lat, s.lng);
                            }}
                            className="w-full cursor-pointer px-3 py-2 text-left text-xs hover:bg-[#F5F5F5]"
                          >
                            {s.etiqueta}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={usarMiUbicacion}
                  disabled={ubicacionCargando}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#A61E22] px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {ubicacionCargando
                    ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    : <LocateFixed size={15} aria-hidden="true" />}
                  {ubicacionCargando ? 'Ubicando…' : 'Usar mi ubicación'}
                </button>
              </div>
              <div className="mt-3">
                <MapLeaflet
                  pins={pinsLocal}
                  center={centroMapaActual}
                  height="320px"
                  drawRadius={radioCoberturaMapa}
                  maxBounds={PERU_MAX_BOUNDS}
                  radiusCenter={
                    puntoLocalActual ?? undefined
                  }
                  onClick={(e) => void aplicarUbicacion(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)))}
                />
                <p className="mt-2 text-xs text-[#333333]/60" role={ubicacionCargando ? 'status' : undefined}>
                  {ubicacionCargando
                    ? 'Detectando la dirección del nuevo punto…'
                    : 'El punto y la dirección se preparan al seleccionar el mapa. Guarda la configuración para aplicar los cambios.'}
                </p>
                <p className="mt-1 text-xs font-semibold text-[#7F1518]">
                  {opcionMapa === 'qr'
                    ? `Radio QR mostrado: ${params?.radioPedidoQrMetros ?? 40} m.`
                    : radioCoberturaVista == null || radioCoberturaVista === 0
                      ? 'Cobertura delivery mostrada: sin límite configurado.'
                      : `Cobertura delivery mostrada: ${radioCoberturaVista} km.`}
                </p>
                {errorUbicacion ? <p className="mt-2 text-xs text-red-700" role="alert">{errorUbicacion}</p> : null}
              </div>
              <div className="mt-3 flex items-end gap-2">
                <label className="flex flex-1 flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Dirección del local</span>
                  <input value={direccion} maxLength={200} onChange={(e) => setDireccion(e.target.value)} className={INPUT} />
                </label>
              </div>
              {!tienePunto ? (
                <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
                  Sin coordenadas: el costo sugerido usará solo la tarifa base.
                </p>
              ) : null}
              <div className="mt-5 flex justify-end border-t border-[#F0E7E5] pt-4">
                <button
                  type="button"
                  onClick={() => void guardarConfiguracionLocal()}
                  disabled={guardandoConfiguracionLocal || ubicacionCargando}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#A61E22] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {guardandoConfiguracionLocal ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : null}
                  {guardandoConfiguracionLocal ? 'Guardando…' : 'Guardar ubicación'}
                </button>
              </div>
            </div>

            <section className="flex flex-col gap-4">
              <article
                className={`rounded-xl border p-5 shadow-sm transition ${
                  opcionMapa === 'delivery'
                    ? 'border-[#A61E22] bg-[#FFF7F2] ring-2 ring-[#A61E22]/15'
                    : 'border-transparent bg-white hover:border-[#E7D7D1]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={opcionMapa === 'delivery'}
                  onClick={() => setOpcionMapa('delivery')}
                  className="w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-[#7F1518]">
                      <Truck size={22} aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-[Newsreader] text-lg font-medium text-[#7F1518]">Administrar delivery</span>
                      <span className="mt-1 block text-sm text-[#333333]/70">
                        Configura la cobertura de entrega y administra las tarifas por distrito.
                      </span>
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpcionMapa('delivery');
                    setModalTarifasAbierto(true);
                  }}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-[#A61E22] transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]"
                >
                  <Pencil size={15} aria-hidden="true" /> Abrir administración
                </button>
              </article>

              <article
                className={`rounded-xl border p-5 shadow-sm transition ${
                  opcionMapa === 'qr'
                    ? 'border-[#A61E22] bg-[#FFF7F2] ring-2 ring-[#A61E22]/15'
                    : 'border-transparent bg-white hover:border-[#E7D7D1]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={opcionMapa === 'qr'}
                  onClick={() => setOpcionMapa('qr')}
                  className="w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-[#7F1518]">
                      <QrCode size={22} aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-[Newsreader] text-lg font-medium text-[#7F1518]">Radio para pedidos QR</span>
                      <span className="mt-1 block text-sm text-[#333333]/70">
                        Previsualiza el área en la que los clientes pueden usar el QR de mesa.
                      </span>
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpcionMapa('qr');
                    setErrorRadioQr(null);
                    setModalRadioQrAbierto(true);
                  }}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-[#A61E22] transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A61E22]"
                >
                  <MapPin size={15} aria-hidden="true" /> Configurar radio ({radioPedidoQr} m)
                </button>
              </article>
            </section>
          </div>
        </>
      )}

      {modalTarifasAbierto && createPortal(
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) cerrarModalTarifas();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="parametros-tarifas-title"
            className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white p-4 shadow-2xl sm:max-h-[calc(100dvh-2.5rem)] sm:p-6"
          >
            <header className="mb-4 flex shrink-0 items-start justify-between gap-4 border-b border-[#F0E7E5] pb-4">
              <div>
                <h2 id="parametros-tarifas-title" className="font-[Newsreader] text-2xl font-medium text-[#7F1518]">
                  Administrar delivery
                </h2>
                <p className="mt-1 text-sm text-[#333333]/70">
                  Configura el límite de cobertura desde el local y administra las tarifas calculadas por distrito.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar administración de delivery"
                onClick={cerrarModalTarifas}
                disabled={Boolean(tarifaModal) || guardandoRadioCobertura}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <section className="mb-4 rounded-xl border border-[#F0E7E5] bg-[#FFF9F6] p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <label className="flex w-full max-w-sm flex-col gap-1.5">
                    <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                      Radio máximo de cobertura delivery (km)
                    </span>
                    <NumericInput
                      step="0.5"
                      min="0"
                      value={radioCobertura}
                      onChange={(event) => setRadioCobertura(event.target.value)}
                      placeholder="Vacío = sin límite"
                      className={INPUT}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void guardarRadioCoberturaDelivery()}
                    disabled={guardandoRadioCobertura}
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#A61E22] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {guardandoRadioCobertura ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : null}
                    {guardandoRadioCobertura ? 'Guardando…' : 'Guardar cobertura'}
                  </button>
                </div>
                <p className="mt-2 text-xs text-[#333333]/60">
                  Distancia máxima de entrega desde el local. Vacío o 0 = sin límite. El círculo del mapa refleja el valor editado.
                </p>
                {errorRadioCobertura ? (
                  <p className="mt-2 text-sm text-red-700" role="alert">{errorRadioCobertura}</p>
                ) : null}
                {avisoRadioCobertura ? (
                  <p className="mt-2 text-sm text-emerald-700" role="status">{avisoRadioCobertura}</p>
                ) : null}
              </section>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Departamento</span>
                  <select
                    value={departamentoFiltro ?? ''}
                    onChange={(event) => {
                      setDepartamentoFiltro(event.target.value ? Number(event.target.value) : null);
                      setProvinciaFiltro(null);
                      setDistritoFiltro(null);
                      setPaginaTarifa(1);
                    }}
                    className={INPUT}
                  >
                    <option value="">Todos los departamentos</option>
                    {departamentos.map((departamento) => (
                      <option key={departamento.id_departamento} value={departamento.id_departamento}>
                        {departamento.d_departamento}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Provincia</span>
                  <select
                    value={provinciaFiltro ?? ''}
                    onChange={(event) => {
                      setProvinciaFiltro(event.target.value ? Number(event.target.value) : null);
                      setDistritoFiltro(null);
                      setPaginaTarifa(1);
                    }}
                    disabled={departamentoFiltro === null}
                    className={INPUT}
                  >
                    <option value="">Todas las provincias</option>
                    {provinciasFiltradas.map((provincia) => (
                      <option key={provincia.id_provincia} value={provincia.id_provincia}>
                        {provincia.d_provincia}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Distrito</span>
                  <select
                    value={distritoFiltro ?? ''}
                    onChange={(event) => {
                      setDistritoFiltro(event.target.value ? Number(event.target.value) : null);
                      setPaginaTarifa(1);
                    }}
                    disabled={provinciaFiltro === null}
                    className={INPUT}
                  >
                    <option value="">Todos los distritos</option>
                    {distritosFiltrados.map((distrito) => (
                      <option key={distrito.id_distrito} value={distrito.id_distrito}>
                        {distrito.d_distrito}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {errorMaestros ? (
                <p className="mt-2 text-xs text-red-700" role="alert">{errorMaestros}</p>
              ) : null}
              <div className="relative mt-3">
                <input
                  value={busquedaTarifa}
                  onChange={(event) => {
                    setBusquedaTarifa(event.target.value);
                    setPaginaTarifa(1);
                  }}
                  placeholder="Buscar distrito por nombre…"
                  aria-label="Buscar distrito por nombre"
                  className={`${INPUT} pr-10`}
                />
                <Search
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[#D4A017]"
                />
              </div>
              <div className="mt-3 overflow-auto rounded-lg border border-[#F0E7E5]">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="sticky top-0">
                    <tr className="bg-[#F5F5F5] text-[11px] tracking-wider text-[#333333]/60 uppercase">
                      <th className="px-3 py-2">Distrito</th>
                      <th className="px-3 py-2">Base</th>
                      <th className="px-3 py-2">Km incl.</th>
                      <th className="px-3 py-2">Recargo/km</th>
                      <th className="w-24 px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5F5F5]">
                    {tarifasPaginadas.map((tarifa) => (
                      <tr key={tarifa.distritoId} className="hover:bg-[#F5F5F5]">
                        <td className="px-3 py-2">{tarifa.distrito}</td>
                        <td className="px-3 py-2">{tarifa.costoBase.toFixed(2)}</td>
                        <td className="px-3 py-2">{tarifa.radioKm.toFixed(2)}</td>
                        <td className="px-3 py-2">{tarifa.recargoKm.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            title="Editar tarifa"
                            aria-label={`Editar tarifa de ${tarifa.distrito}`}
                            onClick={() => abrirEditarTarifa(tarifa)}
                            className="cursor-pointer rounded-lg p-1.5 text-[#D4A017] hover:bg-[#F5F5F5]"
                          >
                            <span className="material-symbols-outlined text-[18px]">edit</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {tarifasFiltradas.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-[#333333]/60">
                          {busquedaTarifa.trim() ? 'Sin coincidencias.' : 'No hay distritos registrados.'}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#333333]/70">
                <span>
                  {tarifasFiltradas.length === 0
                    ? 'Sin distritos para mostrar.'
                    : `Mostrando ${(paginaTarifaActual - 1) * TARIFAS_POR_PAGINA + 1}-${Math.min(paginaTarifaActual * TARIFAS_POR_PAGINA, tarifasFiltradas.length)} de ${tarifasFiltradas.length} distritos · Página ${paginaTarifaActual} de ${totalPaginasTarifas}`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPaginaTarifa((pagina) => Math.max(1, pagina - 1))}
                    disabled={paginaTarifaActual <= 1}
                    className="rounded-lg border border-[#D9D9D9] px-3 py-2 font-semibold transition-colors hover:bg-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaginaTarifa((pagina) => Math.min(totalPaginasTarifas, pagina + 1))}
                    disabled={paginaTarifaActual >= totalPaginasTarifas}
                    className="rounded-lg border border-[#D9D9D9] px-3 py-2 font-semibold transition-colors hover:bg-[#F5F5F5] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {modalRadioQrAbierto && createPortal(
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) cerrarModalRadioQr();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="parametros-radio-qr-title"
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <h2 id="parametros-radio-qr-title" className="font-[Newsreader] text-2xl font-medium text-[#7F1518]">
                  Radio para pedidos QR
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#333333]/70">
                  Este radio limita la distancia a la que los clientes pueden estar para escanear el QR de una mesa y pedir desde el local.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar configuración del radio QR"
                onClick={cerrarModalRadioQr}
                disabled={guardandoRadioQr}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </header>
            <label className="mt-5 flex max-w-sm flex-col gap-1.5">
              <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">
                Radio para pedidos QR (m)
              </span>
              <NumericInput
                step="1"
                min="1"
                max="5000"
                value={radioPedidoQr}
                onChange={(event) => setRadioPedidoQr(event.target.value)}
                className={INPUT}
              />
            </label>
            <p className="mt-2 text-xs text-[#333333]/60">
              Ingresa un número entero de 1 a 5000 metros. Valor predeterminado: 40 metros. Se aplica solo a pedidos QR, no a la cobertura de delivery.
            </p>
            {errorRadioQr ? (
              <p className="mt-3 text-sm text-red-700" role="alert">{errorRadioQr}</p>
            ) : null}
            <div className="mt-6 flex justify-end gap-2 border-t border-[#F0E7E5] pt-4">
              <button
                type="button"
                onClick={cerrarModalRadioQr}
                disabled={guardandoRadioQr}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-[#333333]/70 transition-colors hover:bg-[#F5F5F5] disabled:opacity-50"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => void guardarRadioPedidoQr()}
                disabled={guardandoRadioQr}
                className="inline-flex items-center gap-2 rounded-lg bg-[#A61E22] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {guardandoRadioQr ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : null}
                {guardandoRadioQr ? 'Guardando…' : 'Guardar radio'}
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {tarifaModal && tarifaForm ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-lg">
            <h2 className="font-[Newsreader] text-xl font-medium text-[#7F1518]">Tarifa de {tarifaModal.distrito}</h2>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Base</span>
                <NumericInput
                  step="0.01"
                  value={tarifaForm.costoBase}
                  onChange={(e) => setTarifaForm({ ...tarifaForm, costoBase: Number(e.target.value) })}
                  className={INPUT}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Km incl.</span>
                <NumericInput
                  step="0.01"
                  value={tarifaForm.radioKm}
                  onChange={(e) => setTarifaForm({ ...tarifaForm, radioKm: Number(e.target.value) })}
                  className={INPUT}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Recargo/km</span>
                <NumericInput
                  step="0.01"
                  value={tarifaForm.recargoKm}
                  onChange={(e) => setTarifaForm({ ...tarifaForm, recargoKm: Number(e.target.value) })}
                  className={INPUT}
                />
              </label>
            </div>
            {formError ? <p className="mt-3 text-sm text-red-600">{formError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setTarifaModal(null)}
                className="cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold text-[#333333]/70 transition-colors hover:bg-[#F5F5F5]"
              >
                Cancelar
              </button>
              <button
                disabled={guardando}
                onClick={() => void guardarTarifaHandler()}
                className="cursor-pointer rounded-lg bg-[#A61E22] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:opacity-50"
              >
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
