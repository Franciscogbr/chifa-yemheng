import { useEffect, useState } from 'react';
import { KeyRound, Pencil, Unlock } from 'lucide-react';
import { Loading } from '../../../components/ui';
import { leerPermisos, leerToken, leerUsuario } from '../../auth/login/auth-service';

import { API_URL } from '../../../lib/api-url';

const BASE = `${API_URL}/seguridad`;
const PERMISOS_POR_PAGINA = 20;
const USUARIOS_POR_PAGINA = 20;
const ROLES_POR_PAGINA = 20;

interface Usuario {
  id: number;
  logeo: string;
  tipo: string;
  empleadoId: number | null;
  empleado: string | null;
  bloqueado: string;
  estado: string;
}

interface Rol {
  id: number;
  nombre: string;
  descripcion: string | null;
  estado: string;
}

interface Permiso {
  id: number;
  modulo: string;
  nombre: string;
  clave: string;
  descripcion: string | null;
}

interface Empleado {
  id: number;
  nombres: string;
  apPaterno: string;
  estado: string;
}

interface UsuarioForm {
  logeo: string;
  clave: string;
  tipo: string;
  empleadoId: number;
  estado: 'A' | 'I';
  motivo: string;
}

interface RolForm {
  nombre: string;
  descripcion: string;
  estado: 'A' | 'I';
  motivo: string;
}

async function api<T>(path: string, opts?: RequestInit): Promise<T> {
  const url = path.startsWith('/personal') ? `${API_URL}${path}` : `${BASE}${path}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${leerToken() ?? ''}`,
      ...opts?.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    const messages: Record<string, string> = {
      ROL_TIPO_NO_ENCONTRADO: 'Este tipo de usuario no tiene un rol activo asignado.',
      ROL_TIPO_EN_USO: 'No se puede desactivar un rol asignado a un tipo de usuario activo.',
      NO_BLOQUEADO: 'La cuenta ya no está bloqueada.',
      NOT_FOUND: 'No se encontró el usuario.',
      FORBIDDEN: 'No tienes permiso para modificar esta cuenta.',
      AUTO_MODIFICACION_PROHIBIDA: 'No puedes modificar tu propia cuenta desde aquí.',
      MOTIVO_REQUERIDO: 'El motivo es obligatorio y debe tener al menos 8 caracteres.',
    };
    throw new Error(messages[body.error ?? ''] ?? body.error ?? 'NETWORK_ERROR');
  }
  return (await res.json()) as T;
}

export function AdminUsuariosPage() {
  const permisosSesion = leerPermisos();
  const usuarioSesionId = leerUsuario()?.id;
  const puedeGestionarUsuarios = permisosSesion.includes('SEG_USUARIO');
  const puedeGestionarRoles = permisosSesion.includes('SEG_ROL');
  const [tab, setTab] = useState<'usuarios' | 'roles' | 'permisos'>(() =>
    puedeGestionarUsuarios ? 'usuarios' : puedeGestionarRoles ? 'roles' : 'usuarios',
  );
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [roles, setRoles] = useState<Rol[]>([]);
  const [permisos, setPermisos] = useState<Permiso[]>([]);
  const [totalUsuarios, setTotalUsuarios] = useState(0);
  const [totalRoles, setTotalRoles] = useState(0);
  const [paginaUsuarios, setPaginaUsuarios] = useState(1);
  const [paginaRoles, setPaginaRoles] = useState(1);
  const [tiposUsuario, setTiposUsuario] = useState<string[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCargaModal, setErrorCargaModal] = useState<string | null>(null);
  const [usuarioId, setUsuarioId] = useState<number | null>(null);
  const [usuarioModalAbierto, setUsuarioModalAbierto] = useState(false);
  const [empleadoEdicionNombre, setEmpleadoEdicionNombre] = useState('');
  const [usuarioAccion, setUsuarioAccion] = useState<Usuario | null>(null);
  const [tipoAccionUsuario, setTipoAccionUsuario] = useState<'desbloquear' | 'restablecer-clave' | null>(null);
  const [motivoAccionUsuario, setMotivoAccionUsuario] = useState('');
  const [claveTemporal, setClaveTemporal] = useState<{ usuario: string; clave: string } | null>(null);
  const [usuarioForm, setUsuarioForm] = useState<UsuarioForm>({
    logeo: '',
    clave: '',
    tipo: '',
    empleadoId: 0,
    estado: 'A',
    motivo: '',
  });
  const [rolId, setRolId] = useState<number | null>(null);
  const [rolModalAbierto, setRolModalAbierto] = useState(false);
  const [rolForm, setRolForm] = useState<RolForm>({ nombre: '', descripcion: '', estado: 'A', motivo: '' });
  const [permisoIds, setPermisoIds] = useState<number[]>([]);
  const [filtroPermisos, setFiltroPermisos] = useState('Todos');
  const [paginaPermisos, setPaginaPermisos] = useState(1);

  function mostrarErrorModal(mensaje: string) {
    setError(null);
    setErrorCargaModal(mensaje);
  }

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      if (tab === 'usuarios') {
        const [u, tipos, empleadosDisponibles] = await Promise.all([
          api<{ data: Usuario[]; total: number }>(`/usuarios?page=${paginaUsuarios}&limit=${USUARIOS_POR_PAGINA}`),
          api<string[]>('/tipos-usuario'),
          api<Empleado[]>('/empleados-disponibles'),
        ]);
        setUsuarios(u.data);
        setTotalUsuarios(u.total);
        setTiposUsuario(tipos);
        setEmpleados(empleadosDisponibles);
      } else {
        const [r, p] = await Promise.all([
          api<{ data: Rol[]; total: number }>(`/roles?page=${paginaRoles}&limit=${ROLES_POR_PAGINA}`),
          api<{ data: Permiso[] }>('/permisos'),
        ]);
        setRoles(r.data);
        setTotalRoles(r.total);
        setPermisos(p.data);
      }
    } catch (e) {
      mostrarErrorModal(
        e instanceof Error
          ? `No fue posible cargar los datos. ${e.message}`
          : 'No fue posible cargar los datos.',
      );
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (
      (tab === 'usuarios' && !puedeGestionarUsuarios)
      || (tab !== 'usuarios' && !puedeGestionarRoles)
    ) {
      setCargando(false);
      return;
    }
    void cargar();
  }, [tab, paginaUsuarios, paginaRoles]);

  async function guardarUsuario(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      const body = usuarioId
        ? {
            tipo: usuarioForm.tipo,
            estado: usuarioForm.estado,
            motivo: usuarioForm.motivo,
          }
        : usuarioForm;
      await api(`/usuarios${usuarioId ? `/${usuarioId}` : ''}`, {
        method: usuarioId ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      setUsuarioId(null);
      setUsuarioModalAbierto(false);
      setUsuarioAccion(null);
      setTipoAccionUsuario(null);
      setMotivoAccionUsuario('');
      setUsuarioForm({ logeo: '', clave: '', tipo: tiposUsuario[0] ?? '', empleadoId: 0, estado: 'A', motivo: '' });
      await cargar();
    } catch (e) {
      mostrarErrorModal(e instanceof Error ? e.message : 'No se pudo guardar el usuario.');
    } finally {
      setGuardando(false);
    }
  }

  async function editarUsuario(usuario: Usuario) {
    setUsuarioId(usuario.id);
    setEmpleadoEdicionNombre(usuario.empleado ?? '—');
    setUsuarioForm({
      logeo: usuario.logeo,
      clave: '',
      tipo: usuario.tipo,
      empleadoId: usuario.empleadoId ?? 0,
      estado: usuario.estado === 'I' ? 'I' : 'A',
      motivo: '',
    });
    setError(null);
    setUsuarioModalAbierto(true);
  }

  async function ejecutarAccionUsuario(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!usuarioAccion || !tipoAccionUsuario) return;
    setGuardando(true);
    setError(null);
    try {
      if (tipoAccionUsuario === 'desbloquear') {
        await api(`/usuarios/${usuarioAccion.id}/desbloquear`, {
          method: 'POST',
          body: JSON.stringify({ motivo: motivoAccionUsuario }),
        });
      } else {
        const result = await api<{ claveTemporal: string }>(`/usuarios/${usuarioAccion.id}/restablecer-clave`, {
          method: 'POST',
          body: JSON.stringify({ motivo: motivoAccionUsuario }),
        });
        setClaveTemporal({ usuario: usuarioAccion.logeo, clave: result.claveTemporal });
      }
      setUsuarioAccion(null);
      setTipoAccionUsuario(null);
      setMotivoAccionUsuario('');
      await cargar();
    } catch (e) {
      mostrarErrorModal(e instanceof Error ? e.message : 'No se pudo completar la acción.');
    } finally {
      setGuardando(false);
    }
  }

  async function guardarRol(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      await api<Rol>(`/roles${rolId ? `/${rolId}` : ''}`, {
        method: rolId ? 'PUT' : 'POST',
        body: JSON.stringify({ ...rolForm, permisoIds }),
      });
      setRolId(null);
      setRolModalAbierto(false);
      setRolForm({ nombre: '', descripcion: '', estado: 'A', motivo: '' });
      setPermisoIds([]);
      await cargar();
    } catch (e) {
      mostrarErrorModal(e instanceof Error ? e.message : 'No se pudo guardar el rol.');
    } finally {
      setGuardando(false);
    }
  }

  async function editarRol(rol: Rol) {
    setRolId(rol.id);
    setRolForm({ nombre: rol.nombre, descripcion: rol.descripcion ?? '', estado: rol.estado === 'I' ? 'I' : 'A', motivo: '' });
    setFiltroPermisos('Todos');
    setError(null);
    setRolModalAbierto(true);
    try {
      const result = await api<{ permisoIds: number[] }>(`/roles/${rol.id}/permisos`);
      setPermisoIds(result.permisoIds);
    } catch (e) {
      mostrarErrorModal(
        e instanceof Error
          ? `No se pudieron cargar los permisos del rol. ${e.message}`
          : 'No se pudieron cargar los permisos del rol.',
      );
    }
  }

  function cancelarEdicion() {
    setUsuarioId(null);
    setEmpleadoEdicionNombre('');
    setUsuarioForm({ logeo: '', clave: '', tipo: tiposUsuario[0] ?? '', empleadoId: 0, estado: 'A', motivo: '' });
    setRolId(null);
    setUsuarioModalAbierto(false);
    setRolModalAbierto(false);
    setRolForm({ nombre: '', descripcion: '', estado: 'A', motivo: '' });
    setPermisoIds([]);
    setFiltroPermisos('Todos');
    setError(null);
  }

  const inputClass = 'rounded-lg border border-[#D9D9D9] bg-white px-3 py-2 text-sm';
  const buttonClass = 'rounded-lg bg-[#A61E22] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
  const modulosPermisos = ['Todos', ...new Set(permisos.map((permiso) => permiso.modulo).filter(Boolean).sort())];
  const permisosFiltrados = filtroPermisos === 'Todos'
    ? permisos
    : permisos.filter((permiso) => permiso.modulo === filtroPermisos);
  const totalPaginasUsuarios = Math.max(1, Math.ceil(totalUsuarios / USUARIOS_POR_PAGINA));
  const totalPaginasRoles = Math.max(1, Math.ceil(totalRoles / ROLES_POR_PAGINA));
  const totalPaginasPermisos = Math.max(1, Math.ceil(permisosFiltrados.length / PERMISOS_POR_PAGINA));
  const permisosPaginados = permisosFiltrados.slice(
    (paginaPermisos - 1) * PERMISOS_POR_PAGINA,
    paginaPermisos * PERMISOS_POR_PAGINA,
  );

  return (
    <div className="y-shell" style={{ padding: '24px 16px 140px', maxWidth: 1240, margin: '0 auto' }}>
      <h1 className="text-2xl font-bold mb-4" style={{ color: 'var(--fg)' }}>Seguridad</h1>
      <div className="flex gap-2 mb-4">
        {([
          ...(puedeGestionarUsuarios ? ['usuarios' as const] : []),
          ...(puedeGestionarRoles ? ['roles' as const, 'permisos' as const] : []),
        ]).map((value) => (
          <button key={value} onClick={() => {
            cancelarEdicion();
            setTab(value);
            if (value === 'permisos') setPaginaPermisos(1);
            if (value === 'usuarios') setPaginaUsuarios(1);
            if (value === 'roles') setPaginaRoles(1);
          }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === value ? 'bg-[#A61E22] text-white' : 'bg-[#F5F5F5] hover:bg-[#D9D9D9]'}`}>
            {value === 'usuarios' ? 'Usuarios' : value === 'roles' ? 'Roles' : 'Permisos'}
          </button>
        ))}
      </div>
      {error && !usuarioModalAbierto && !rolModalAbierto && !tipoAccionUsuario && !claveTemporal && <div role="alert" className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</div>}
      {!puedeGestionarUsuarios && !puedeGestionarRoles ? (
        <div className="y-panel p-4 text-sm" role="status">
          Tu cuenta no tiene permisos para administrar usuarios, roles o permisos.
        </div>
      ) : cargando ? (
        <Loading text="Cargando usuarios…" />
      ) : tab === 'usuarios' ? (
        <>
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              className={buttonClass}
              disabled={empleados.length === 0}
              title={empleados.length === 0 ? 'No hay empleados activos sin usuario asignado.' : undefined}
              onClick={() => {
                cancelarEdicion();
                setUsuarioForm({ logeo: '', clave: '', tipo: tiposUsuario[0] ?? '', empleadoId: 0, estado: 'A', motivo: '' });
                setEmpleadoEdicionNombre('');
                setError(null);
                setUsuarioModalAbierto(true);
              }}
            >
              Crear usuario
            </button>
          </div>
          {empleados.length === 0 && (
            <p className="mb-4 text-sm text-[#333]/60" role="status">
              No hay empleados activos sin usuario asignado para crear una cuenta.
            </p>
          )}
          {usuarioModalAbierto && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => {
              if (event.target === event.currentTarget) cancelarEdicion();
            }}>
              <form onSubmit={(event) => void guardarUsuario(event)} role="dialog" aria-modal="true" aria-labelledby="usuario-modal-titulo" className="y-panel grid max-h-[90vh] w-full max-w-2xl gap-3 overflow-y-auto p-5 md:grid-cols-2">
                <h2 id="usuario-modal-titulo" className="text-lg font-bold md:col-span-2">{usuarioId ? `Editar usuario ${usuarioForm.logeo}` : 'Crear usuario'}</h2>
                {!usuarioId && (
                  <label className="grid gap-1 text-sm">Usuario
                    <input className={inputClass} value={usuarioForm.logeo} minLength={3} maxLength={30} required onChange={(e) => setUsuarioForm({ ...usuarioForm, logeo: e.target.value })} />
                  </label>
                )}
                {error && <div role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-700 md:col-span-2">{error}</div>}
                {!usuarioId && (
                  <label className="grid gap-1 text-sm">Clave
                    <input className={inputClass} type="password" value={usuarioForm.clave} minLength={4} maxLength={100} required onChange={(e) => setUsuarioForm({ ...usuarioForm, clave: e.target.value })} />
                  </label>
                )}
                <label className="grid gap-1 text-sm">Tipo de usuario
                  <select className={inputClass} value={usuarioForm.tipo} required onChange={(e) => setUsuarioForm({ ...usuarioForm, tipo: e.target.value })}>
                    <option value="">Selecciona un tipo</option>
                    {tiposUsuario.map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
                  </select>
                  <span className="text-xs text-[#333]/60">Se asignará automáticamente el rol del mismo nombre y sus permisos activos.</span>
                </label>
                {usuarioId ? (
                  <div className="grid gap-1 text-sm">
                    <span>Nombre</span>
                    <span className={`${inputClass} min-h-10`}>{empleadoEdicionNombre}</span>
                  </div>
                ) : (
                  <label className="grid gap-1 text-sm">Empleado
                    <select className={inputClass} value={usuarioForm.empleadoId} required onChange={(e) => setUsuarioForm({ ...usuarioForm, empleadoId: Number(e.target.value) })}>
                      <option value={0} disabled>Selecciona un empleado</option>
                      {empleados.map((empleado) => <option key={empleado.id} value={empleado.id}>{empleado.nombres} {empleado.apPaterno}</option>)}
                    </select>
                  </label>
                )}
                <label className="grid gap-1 text-sm">Estado
                  <select className={inputClass} value={usuarioForm.estado} onChange={(e) => setUsuarioForm({ ...usuarioForm, estado: e.target.value as 'A' | 'I' })}>
                    <option value="A">Activo</option><option value="I">Inactivo</option>
                  </select>
                </label>
                {usuarioId && (
                  <label className="grid gap-1 text-sm md:col-span-2">Motivo del cambio (obligatorio)
                    <textarea className={inputClass} value={usuarioForm.motivo} minLength={8} maxLength={500} required rows={2} onChange={(e) => setUsuarioForm({ ...usuarioForm, motivo: e.target.value })} />
                    <span className="text-xs text-[#333]/60">Indica por qué se modifica el acceso o se restablece/desbloquea la cuenta.</span>
                  </label>
                )}
                <div className="flex justify-end gap-2 md:col-span-2">
                  <button type="button" className="rounded-lg bg-[#F5F5F5] px-4 py-2 text-sm" onClick={cancelarEdicion}>Cancelar</button>
                  <button className={buttonClass} disabled={guardando}>{guardando ? 'Guardando…' : usuarioId ? 'Guardar cambios' : 'Crear usuario'}</button>
                </div>
              </form>
            </div>
          )}
          <div className="y-panel overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#F5F5F5] text-left text-xs uppercase text-[#333]/60">
                <th className="px-3 py-2">Usuario</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">Bloqueado</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2">Acciones</th>
              </tr></thead>
              <tbody className="divide-y divide-[#F5F5F5]">
                {usuarios.map((usuario) => <tr key={usuario.id}>
                  <td className="px-3 py-2 font-semibold">{usuario.logeo}</td><td className="px-3 py-2">{usuario.tipo}</td><td className="px-3 py-2">{usuario.empleado ?? '—'}</td>
                  <td className="px-3 py-2">{usuario.bloqueado === 'S' ? 'Sí' : 'No'}</td><td className="px-3 py-2">{usuario.estado === 'A' ? 'Activo' : 'Inactivo'}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={usuario.id === usuarioSesionId}
                        title={usuario.id === usuarioSesionId ? 'No puedes editar tu propia cuenta aquí' : 'Editar usuario'}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#A61E22] px-3 py-1.5 text-xs font-semibold text-[#A61E22] transition-colors hover:bg-[#A61E22] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={() => void editarUsuario(usuario)}
                      >
                        <Pencil size={14} aria-hidden="true" /> Editar
                      </button>
                      {usuario.bloqueado === 'S' && (
                        <button
                          type="button"
                          disabled={usuario.id === usuarioSesionId}
                          title="Quitar el bloqueo y reiniciar los intentos fallidos"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#A61E22] px-3 py-1.5 text-xs font-semibold text-[#A61E22] transition-colors hover:bg-[#A61E22] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                          onClick={() => {
                            setUsuarioAccion(usuario);
                            setTipoAccionUsuario('desbloquear');
                            setMotivoAccionUsuario('');
                            setError(null);
                          }}
                        >
                          <Unlock size={14} aria-hidden="true" /> Desbloquear
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={usuario.id === usuarioSesionId}
                        title="Restablecer contraseña y generar una clave temporal"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#6B4EFF] px-3 py-1.5 text-xs font-semibold text-[#5538D1] transition-colors hover:bg-[#6B4EFF] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={() => {
                          setUsuarioAccion(usuario);
                          setTipoAccionUsuario('restablecer-clave');
                          setMotivoAccionUsuario('');
                          setError(null);
                        }}
                      >
                        <KeyRound size={14} aria-hidden="true" /> Restablecer contraseña
                      </button>
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
            {usuarios.length === 0 && <p className="py-4 text-center text-sm text-[#333]/60">Sin usuarios.</p>}
            {usuarios.length > 0 && (
              <div className="flex flex-col items-center justify-between gap-3 border-t border-[#F5F5F5] p-4 text-sm text-[#333333]/70 sm:flex-row">
                <span>
                  Mostrando <strong>{usuarios.length}</strong> de <strong>{totalUsuarios}</strong> usuarios
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={paginaUsuarios <= 1}
                    onClick={() => setPaginaUsuarios((pagina) => Math.max(1, pagina - 1))}
                    className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    ← Anterior
                  </button>
                  <span>{paginaUsuarios} / {totalPaginasUsuarios}</span>
                  <button
                    type="button"
                    disabled={paginaUsuarios >= totalPaginasUsuarios}
                    onClick={() => setPaginaUsuarios((pagina) => Math.min(totalPaginasUsuarios, pagina + 1))}
                    className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Siguiente →
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : tab === 'roles' ? (
        <>
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                cancelarEdicion();
                setRolForm({ nombre: '', descripcion: '', estado: 'A', motivo: '' });
                setPermisoIds([]);
                setFiltroPermisos('Todos');
                setError(null);
                setRolModalAbierto(true);
              }}
            >
              Crear rol
            </button>
          </div>
          {rolModalAbierto && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => {
              if (event.target === event.currentTarget) cancelarEdicion();
            }}>
              <form onSubmit={(event) => void guardarRol(event)} role="dialog" aria-modal="true" aria-labelledby="rol-modal-titulo" className="y-panel grid max-h-[90vh] w-full max-w-3xl gap-3 overflow-y-auto p-5 md:grid-cols-2">
                <h2 id="rol-modal-titulo" className="text-lg font-bold md:col-span-2">{rolId ? 'Editar rol y permisos' : 'Crear rol y permisos'}</h2>
                {error && <div role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-700 md:col-span-2">{error}</div>}
                <label className="grid gap-1 text-sm">Nombre
                  <input className={inputClass} value={rolForm.nombre} required maxLength={50} onChange={(e) => setRolForm({ ...rolForm, nombre: e.target.value })} />
                </label>
                <label className="grid gap-1 text-sm">Descripción
                  <input className={inputClass} value={rolForm.descripcion} maxLength={200} onChange={(e) => setRolForm({ ...rolForm, descripcion: e.target.value })} />
                </label>
                <label className="grid gap-1 text-sm">Estado
                  <select className={inputClass} value={rolForm.estado} onChange={(e) => setRolForm({ ...rolForm, estado: e.target.value as 'A' | 'I' })}>
                    <option value="A">Activo</option><option value="I">Inactivo</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm md:col-span-2">Motivo del cambio (obligatorio)
                  <textarea className={inputClass} value={rolForm.motivo} minLength={8} maxLength={500} required rows={2} onChange={(e) => setRolForm({ ...rolForm, motivo: e.target.value })} />
                  <span className="text-xs text-[#333]/60">La modificación del rol y sus permisos se guarda como una sola operación.</span>
                </label>
                <fieldset className="grid gap-2 md:col-span-2">
                  <legend className="text-sm font-semibold">Permisos del rol</legend>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar permisos por módulo">
                    {modulosPermisos.map((modulo) => (
                      <button
                        key={modulo}
                        type="button"
                        aria-pressed={filtroPermisos === modulo}
                        onClick={() => setFiltroPermisos(modulo)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          filtroPermisos === modulo
                            ? 'border-[#A61E22] bg-[#A61E22] text-white'
                            : 'border-[#D9D9D9] bg-white text-[#333] hover:bg-[#F5F5F5]'
                        }`}
                      >
                        {modulo}
                      </button>
                    ))}
                  </div>
                  <div className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border border-[#D9D9D9] p-3 sm:grid-cols-2">
                    {permisosFiltrados.map((permiso) => <label key={permiso.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={permisoIds.includes(permiso.id)} onChange={(event) => setPermisoIds((current) => event.target.checked
                        ? [...current, permiso.id]
                        : current.filter((id) => id !== permiso.id))} />
                      <span>{permiso.nombre}</span>
                    </label>)}
                    {permisosFiltrados.length === 0 && (
                      <p className="text-sm text-[#333]/60 sm:col-span-2">No hay permisos para este módulo.</p>
                    )}
                  </div>
                </fieldset>
                <div className="flex justify-end gap-2 md:col-span-2">
                  <button type="button" className="rounded-lg bg-[#F5F5F5] px-4 py-2 text-sm" onClick={cancelarEdicion}>Cancelar</button>
                  <button className={buttonClass} disabled={guardando}>{guardando ? 'Guardando…' : rolId ? 'Guardar rol y permisos' : 'Crear rol'}</button>
                </div>
              </form>
            </div>
          )}
          <div className="y-panel overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#F5F5F5] text-left text-xs uppercase text-[#333]/60"><th className="px-3 py-2">Rol</th><th className="px-3 py-2">Descripción</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2">Acciones</th></tr></thead>
              <tbody className="divide-y divide-[#F5F5F5]">{roles.map((rol) => <tr key={rol.id}>
                <td className="px-3 py-2 font-semibold">{rol.nombre}</td><td className="px-3 py-2">{rol.descripcion ?? '—'}</td><td className="px-3 py-2">{rol.estado === 'A' ? 'Activo' : 'Inactivo'}</td>
                <td className="px-3 py-2"><button type="button" className="rounded-lg border border-[#A61E22] px-3 py-1.5 text-xs font-semibold text-[#A61E22] transition-colors hover:bg-[#A61E22] hover:text-white" onClick={() => void editarRol(rol)}>Editar permisos</button></td>
              </tr>)}</tbody>
            </table>
            {roles.length === 0 && <p className="py-4 text-center text-sm text-[#333]/60">Sin roles.</p>}
            {roles.length > 0 && (
              <div className="flex flex-col items-center justify-between gap-3 border-t border-[#F5F5F5] p-4 text-sm text-[#333333]/70 sm:flex-row">
                <span>
                  Mostrando <strong>{roles.length}</strong> de <strong>{totalRoles}</strong> roles
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={paginaRoles <= 1}
                    onClick={() => setPaginaRoles((pagina) => Math.max(1, pagina - 1))}
                    className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    ← Anterior
                  </button>
                  <span>{paginaRoles} / {totalPaginasRoles}</span>
                  <button
                    type="button"
                    disabled={paginaRoles >= totalPaginasRoles}
                    onClick={() => setPaginaRoles((pagina) => Math.min(totalPaginasRoles, pagina + 1))}
                    className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Siguiente →
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="y-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-[#F5F5F5] text-left text-xs uppercase text-[#333]/60"><th className="px-3 py-2">Módulo</th><th className="px-3 py-2">Permiso</th><th className="px-3 py-2">Descripción</th></tr></thead>
            <tbody className="divide-y divide-[#F5F5F5]">{permisosPaginados.map((permiso) => <tr key={permiso.id}>
              <td className="px-3 py-2">{permiso.modulo}</td><td className="px-3 py-2">{permiso.nombre}</td><td className="px-3 py-2">{permiso.descripcion ?? '—'}</td>
            </tr>)}</tbody>
          </table>
          {permisos.length === 0 && <p className="py-4 text-center text-sm text-[#333]/60">Sin permisos.</p>}
          {permisos.length > 0 && (
            <div className="flex flex-col items-center justify-between gap-3 border-t border-[#F5F5F5] p-4 text-sm text-[#333333]/70 sm:flex-row">
              <span>
                Mostrando <strong>{permisosPaginados.length}</strong> de <strong>{permisosFiltrados.length}</strong> permisos
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={paginaPermisos <= 1}
                  onClick={() => setPaginaPermisos((pagina) => Math.max(1, pagina - 1))}
                  className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  ← Anterior
                </button>
                <span>{paginaPermisos} / {totalPaginasPermisos}</span>
                <button
                  type="button"
                  disabled={paginaPermisos >= totalPaginasPermisos}
                  onClick={() => setPaginaPermisos((pagina) => Math.min(totalPaginasPermisos, pagina + 1))}
                  className="rounded-lg bg-white px-3 py-1.5 shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Siguiente →
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {usuarioAccion && tipoAccionUsuario && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !guardando) {
              setUsuarioAccion(null);
              setTipoAccionUsuario(null);
              setError(null);
            }
          }}
        >
          <form
            onSubmit={(event) => void ejecutarAccionUsuario(event)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="usuario-accion-titulo"
            className="y-panel grid w-full max-w-lg gap-4 p-5"
          >
            <div>
              <h2 id="usuario-accion-titulo" className="text-lg font-bold">
                {tipoAccionUsuario === 'desbloquear' ? 'Desbloquear usuario' : 'Restablecer contraseña'}
              </h2>
              <p className="mt-1 text-sm text-[#333]/70">
                {tipoAccionUsuario === 'desbloquear'
                  ? `Se quitará el bloqueo de ${usuarioAccion.logeo} y se reiniciarán sus intentos fallidos.`
                  : `Se generará una clave temporal para ${usuarioAccion.logeo}, se quitará cualquier bloqueo vigente y deberá cambiarla al iniciar sesión.`}
              </p>
            </div>
            {error && <div role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-700">{error}</div>}
            <label className="grid gap-1 text-sm">Motivo (obligatorio)
              <textarea
                className={inputClass}
                value={motivoAccionUsuario}
                minLength={8}
                maxLength={500}
                required
                rows={3}
                onChange={(event) => setMotivoAccionUsuario(event.target.value)}
              />
              <span className="text-xs text-[#333]/60">Escribe entre 8 y 500 caracteres. El motivo quedará en auditoría.</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={guardando}
                className="rounded-lg bg-[#F5F5F5] px-4 py-2 text-sm disabled:opacity-50"
                onClick={() => {
                  setUsuarioAccion(null);
                  setTipoAccionUsuario(null);
                  setError(null);
                }}
              >
                Cancelar
              </button>
              <button className={buttonClass} disabled={guardando}>
                {guardando ? 'Procesando…' : tipoAccionUsuario === 'desbloquear' ? 'Desbloquear' : 'Generar clave temporal'}
              </button>
            </div>
          </form>
        </div>
      )}
      {claveTemporal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="clave-temporal-titulo"
            className="y-panel grid w-full max-w-lg gap-4 p-5"
          >
            <div>
              <h2 id="clave-temporal-titulo" className="text-lg font-bold">Clave temporal generada</h2>
              <p className="mt-1 text-sm text-[#333]/70">
                Entrégala de forma segura a {claveTemporal.usuario}. Solo se muestra ahora; al iniciar sesión deberá elegir una nueva.
              </p>
            </div>
            <label className="grid gap-1 text-sm">Clave temporal
              <input
                className={`${inputClass} font-mono`}
                value={claveTemporal.clave}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
              />
            </label>
            <div className="flex justify-end">
              <button type="button" className={buttonClass} onClick={() => setClaveTemporal(null)}>Entendido</button>
            </div>
          </section>
        </div>
      )}
      {errorCargaModal && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setErrorCargaModal(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="error-carga-titulo"
            className="y-panel grid w-full max-w-md gap-4 p-5"
          >
            <div>
              <h2 id="error-carga-titulo" className="text-lg font-bold text-red-700">
                No fue posible cargar los datos
              </h2>
              <p className="mt-2 text-sm text-[#333]/70">{errorCargaModal}</p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setErrorCargaModal(null)}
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
