import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, LoaderCircle } from 'lucide-react';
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

export function ParametrosDeliveryPage() {
  const [params, setParams] = useState<ParametrosNegocio | null>(null);
  const [tarifas, setTarifas] = useState<TarifaDistrito[]>([]);
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [provincias, setProvincias] = useState<Provincia[]>([]);
  const [distritos, setDistritos] = useState<Distrito[]>([]);
  const [departamentoFiltro, setDepartamentoFiltro] = useState<number | null>(null);
  const [provinciaFiltro, setProvinciaFiltro] = useState<number | null>(null);
  const [distritoFiltro, setDistritoFiltro] = useState<number | null>(null);
  const [errorMaestros, setErrorMaestros] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [direccion, setDireccion] = useState('');
  const [radioCobertura, setRadioCobertura] = useState('');
  const [tarifaModal, setTarifaModal] = useState<TarifaDistrito | null>(null);
  const [tarifaForm, setTarifaForm] = useState<TarifaForm | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardandoConfiguracionLocal, setGuardandoConfiguracionLocal] = useState(false);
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
  const ubicacionRequestRef = useRef(0);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const [p, t] = await Promise.all([getParametros(), listarTarifasDistrito()]);
      setParams(p);
      setDireccion(p.direccionLocal ?? '');
      setRadioCobertura(p.radioCoberturaKm != null ? String(p.radioCoberturaKm) : '');
      setTarifas(t);
    } catch {
      setError('No fue posible cargar los parámetros de delivery.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
    void cargarMaestros();
  }, []);

  const cargarMaestros = async () => {
    try {
      const [departamentosData, provinciasData, distritosData] = await Promise.all([
        api.getDepartamentos(),
        api.getProvincias(),
        api.getDistritos(),
      ]);
      setDepartamentos(departamentosData as Departamento[]);
      setProvincias(provinciasData as Provincia[]);
      setDistritos(distritosData as Distrito[]);
      setErrorMaestros(null);
    } catch (loadError) {
      console.error('Error cargando los filtros del tarifario:', loadError);
      setErrorMaestros('No se pudieron cargar los filtros geográficos del tarifario.');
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

  const ubicarDistrito = async (consulta: string) => {
    const s = await sugerirDirecciones(consulta);
    if (s[0]) setCentroMapa([s[0].lat, s[0].lng]);
  };

  const aplicarUbicacion = async (
    lat: number,
    lng: number,
    exigirDireccion = false,
    filtrarGeografia = false,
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

    let mensajeFiltros = '';
    if (filtrarGeografia && dir && typeof dir !== 'string') {
      const componentes = dir.componentes;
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
        departamentos,
        (registro) => registro.d_departamento,
        [...departamentosDetectados, ...todosLosComponentes],
      );
      const provinciasDisponibles = provincias.filter((registro) =>
        !departamento || registro.id_departamento === departamento.id_departamento,
      );
      const provincia = buscarUbicacionMaestra(
        provinciasDisponibles,
        (registro) => registro.d_provincia,
        [...provinciasDetectadas, ...todosLosComponentes],
      );
      const distritosDisponibles = distritos.filter((registro) =>
        !provincia || registro.id_provincia === provincia.id_provincia,
      );
      const distrito = buscarUbicacionMaestra(
        distritosDisponibles,
        (registro) => registro.d_distrito,
        [...distritosDetectados, ...todosLosComponentes],
      );

      setDepartamentoFiltro(departamento?.id_departamento ?? null);
      setProvinciaFiltro(provincia?.id_provincia ?? null);
      setDistritoFiltro(distrito?.id_distrito ?? null);

      const nivelesDetectados = [departamento, provincia, distrito].filter(Boolean).length;
      mensajeFiltros = nivelesDetectados === 3
        ? `Filtros de tarifas: ${departamento?.d_departamento} / ${provincia?.d_provincia} / ${distrito?.d_distrito}.`
        : nivelesDetectados > 0
          ? 'Se aplicaron los filtros geográficos que se pudieron reconocer; revisa departamento, provincia y distrito.'
          : 'No se reconoció la ubicación en los filtros del tarifario; puedes seleccionarlos manualmente.';
    } else if (filtrarGeografia) {
      setDepartamentoFiltro(null);
      setProvinciaFiltro(null);
      setDistritoFiltro(null);
      mensajeFiltros = 'No se reconoció la ubicación para filtrar tarifas; puedes seleccionar los filtros manualmente.';
    }

    if (requestId !== ubicacionRequestRef.current) return;
    setAviso(
      direccionActualizada
        ? `Punto y dirección detectados. Guarda la configuración para aplicar los cambios.${mensajeFiltros ? ` ${mensajeFiltros}` : ''}`
        : `Punto seleccionado. Completa la dirección y guarda la configuración.${mensajeFiltros ? ` ${mensajeFiltros}` : ''}`,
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
    const valor = radioCobertura.trim();
    const radio = valor === '' ? null : Number(valor);
    if (radio !== null && (!Number.isFinite(radio) || radio < 0)) {
      setErrorUbicacion('El radio de cobertura debe ser un número mayor o igual a cero.');
      return;
    }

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
        radioCoberturaKm: radio,
      });
      setParams(p);
      setDireccion(p.direccionLocal ?? '');
      setRadioCobertura(p.radioCoberturaKm != null ? String(p.radioCoberturaKm) : '');
      setPuntoLocalVista(null);
      setCentroMapa(null);
      setAviso('Ubicación, dirección y cobertura guardadas.');
    } catch (saveError) {
      console.error('Error guardando la configuración del local:', saveError);
      setErrorUbicacion('No se pudo guardar la ubicación, dirección y cobertura del local.');
    } finally {
      setGuardandoConfiguracionLocal(false);
    }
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
  const radioCoberturaMapa = radioCoberturaVista !== undefined && Number.isFinite(radioCoberturaVista)
    ? radioCoberturaVista
    : undefined;

  return (
    <div className="flex w-full flex-col gap-6 pb-12">
      <div>
        <nav className="flex items-center gap-2 text-[11px] tracking-wider text-[#333333]/60 uppercase">
          <span>Inicio</span>
          <span>/</span>
          <span className="font-bold text-[#A61E22]">Parámetros de Delivery</span>
        </nav>
        <h1 className="mt-1 font-[Newsreader] text-3xl font-medium text-[#7F1518]">Parámetros de Delivery</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#333333]/70">
          Configure el punto y cobertura del local, y las tarifas por distrito. La tarifa se estima desde la
          referencia del distrito; el límite máximo de entrega se mide desde el local.
        </p>
      </div>

      {cargando ? (
        <Loading text="Cargando parámetros de delivery…" />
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
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-[Newsreader] text-lg font-medium text-[#7F1518]">Punto del local</h2>
                <button
                  type="button"
                  onClick={usarMiUbicacion}
                  disabled={ubicacionCargando}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#A61E22] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7F1518] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {ubicacionCargando
                    ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    : <LocateFixed size={15} aria-hidden="true" />}
                  {ubicacionCargando ? 'Ubicando…' : 'Usar mi ubicación'}
                </button>
              </div>
              <p className="mt-1 text-xs text-[#333333]/60">Busque la dirección o haga clic en el mapa para fijar el origen.</p>
              <div className="relative mt-3">
                <input
                  value={busqueda}
                  onChange={(e) => void buscarDireccion(e.target.value)}
                  onFocus={() => setVerSugerencias(true)}
                  onBlur={() => window.setTimeout(() => setVerSugerencias(false), 200)}
                  placeholder="Ej: Av. Los Incas, Ica"
                  className={INPUT}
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
              <div className="mt-3">
                <MapLeaflet
                  pins={pinsLocal}
                  center={centroMapaActual}
                  height="320px"
                  drawRadius={radioCoberturaMapa}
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
                {errorUbicacion ? <p className="mt-2 text-xs text-red-700" role="alert">{errorUbicacion}</p> : null}
              </div>
              <div className="mt-3 flex items-end gap-2">
                <label className="flex flex-1 flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Dirección del local</span>
                  <input value={direccion} maxLength={200} onChange={(e) => setDireccion(e.target.value)} className={INPUT} />
                </label>
              </div>
              <div className="mt-3">
                <label className="flex flex-1 flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Radio de cobertura (km)</span>
                  <NumericInput
                    step="0.5"
                    min="0"
                    value={radioCobertura}
                    onChange={(e) => setRadioCobertura(e.target.value)}
                    placeholder="Vacío = sin límite"
                    className={INPUT}
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-[#333333]/60">
                Distancia máxima de entrega desde el local. El círculo del mapa cambia al editar el número. Vacío o 0 = sin límite.
              </p>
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
                  {guardandoConfiguracionLocal ? 'Guardando…' : 'Guardar configuración'}
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h2 className="font-[Newsreader] text-lg font-medium text-[#7F1518]">Tarifas por distrito</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase opacity-60">Departamento</span>
                  <select
                    value={departamentoFiltro ?? ''}
                    onChange={(e) => {
                      setDepartamentoFiltro(e.target.value ? Number(e.target.value) : null);
                      setProvinciaFiltro(null);
                      setDistritoFiltro(null);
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
                    onChange={(e) => {
                      setProvinciaFiltro(e.target.value ? Number(e.target.value) : null);
                      setDistritoFiltro(null);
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
                    onChange={(e) => setDistritoFiltro(e.target.value ? Number(e.target.value) : null)}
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
              <input
                value={busquedaTarifa}
                onChange={(e) => setBusquedaTarifa(e.target.value)}
                placeholder="Buscar distrito por nombre…"
                className={`${INPUT} mt-3`}
              />
              <div className="mt-3 max-h-[460px] overflow-auto">
                <table className="w-full border-collapse text-left text-sm">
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
                    {tarifasFiltradas.map((t) => (
                      <tr key={t.distritoId} className="hover:bg-[#F5F5F5]">
                        <td className="px-3 py-2">{t.distrito}</td>
                        <td className="px-3 py-2">{t.costoBase.toFixed(2)}</td>
                        <td className="px-3 py-2">{t.radioKm.toFixed(2)}</td>
                        <td className="px-3 py-2">{t.recargoKm.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            title="Ubicar en el mapa"
                            onClick={() => void ubicarDistrito(`${t.distrito}, Peru`)}
                            className="cursor-pointer rounded-lg p-1.5 text-[#3B82F6] hover:bg-[#F5F5F5]"
                          >
                            <span className="material-symbols-outlined text-[18px]">my_location</span>
                          </button>
                          <button
                            title="Editar tarifa"
                            onClick={() => abrirEditarTarifa(t)}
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
            </div>
          </div>
        </>
      )}

      {tarifaModal && tarifaForm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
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
