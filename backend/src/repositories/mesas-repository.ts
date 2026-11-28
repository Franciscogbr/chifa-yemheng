import { randomBytes } from 'node:crypto';
import { supabase } from '../config/supabase.js';
import type {
  Ambiente,
  ClientesMesaResponse,
  Mesa,
  MesaLista,
  OcupacionMesa,
} from '../models/mesa.js';
import type {
  AmbienteCreate,
  AmbienteUpdate,
  MesaCreate,
  MesaQuery,
  MesaUpdate,
} from '../schemas/mesa.js';
import { createAudit, updateAudit } from '../utils/auditoria.js';

interface MesaRow {
  id_mesa: number;
  numero: string;
  capacidad: number;
  detalle: string | null;
  codigo_qr: string | null;
  estado: string;
  id_ambiente: number;
  ambiente: { n_ambiente: string } | null;
  id_tipomesa: number;
  tipo_mesa: { descripcion: string; cargo_servicio: number } | null;
  id_estadomesa: number;
  estado_mesa: { descripcion: string; color: string | null } | null;
}

const SELECT =
  'id_mesa, numero, capacidad, detalle, codigo_qr, estado, id_ambiente, ambiente(n_ambiente), id_tipomesa, tipo_mesa(descripcion, cargo_servicio), id_estadomesa, estado_mesa(descripcion, color)';

function mapRow(row: MesaRow): Mesa {
  return {
    id: row.id_mesa,
    numero: row.numero,
    ambienteId: row.id_ambiente,
    ambiente: row.ambiente?.n_ambiente ?? '',
    capacidad: row.capacidad,
    tipoId: row.id_tipomesa,
    tipo: row.tipo_mesa?.descripcion ?? '',
    cargoServicio: Number(row.tipo_mesa?.cargo_servicio ?? 0),
    estadoOperativoId: row.id_estadomesa,
    estadoOperativo: row.estado_mesa?.descripcion ?? '',
    color: row.estado_mesa?.color ?? '#6C757D',
    detalle: row.detalle,
    qr: row.codigo_qr,
    estado: (row.estado ?? 'A') as Mesa['estado'],
  };
}

export function qrPara(numero: string, token?: string): string {
  const num = numero.trim().toUpperCase();
  if (token) {
    return `yemheng.pe/m/${num}-${token}`;
  }
  return `yemheng.pe/m/${num}`;
}

/** Token url-safe de 8 chars para rotación por seguridad (misma mesa). */
export function qrToken(): string {
  return randomBytes(6).toString('base64url').slice(0, 8);
}

export async function listarMesas(q: MesaQuery): Promise<MesaLista> {
  const desde = (q.page - 1) * q.limit;
  const hasta = desde + q.limit - 1;

  let query = supabase
    .from('mesa')
    .select(SELECT, { count: 'exact' })
    .order('id_mesa', { ascending: true })
    .range(desde, hasta);

  if (q.ambiente !== undefined) {
    query = query.eq('id_ambiente', q.ambiente);
  }
  if (q.estado) {
    query = query.eq('estado', q.estado);
  }
  if (q.buscar) {
    query = query.ilike('numero', `%${q.buscar}%`);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  return {
    data: ((data ?? []) as unknown as MesaRow[]).map(mapRow),
    page: q.page,
    limit: q.limit,
    total: count ?? 0,
  };
}

export async function obtenerMesa(id: number): Promise<Mesa | null> {
  const { data, error } = await supabase.from('mesa').select(SELECT).eq('id_mesa', id).maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  return mapRow(data as unknown as MesaRow);
}

/** Resuelve una mesa por su `codigo_qr` exacto (para validar QR escaneado). */
export async function obtenerPorQr(codigo: string): Promise<Mesa | null> {
  const { data, error } = await supabase
    .from('mesa')
    .select(SELECT)
    .eq('codigo_qr', codigo.trim())
    .maybeSingle();
  if (error) {
    throw new Error(`DB_GET_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  const mesa = mapRow(data as unknown as MesaRow);

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const fechaHoy = `${values['year']}-${values['month']}-${values['day']}`;

  const { data: reservas, error: reservaError } = await supabase
    .from('reserva')
    .select('id_reserva')
    .eq('id_mesa', mesa.id)
    .eq('estado', 'A')
    .in('situacion', ['C', 'A'])
    .gte('f_reserva', `${fechaHoy}T00:00:00`)
    .lte('f_reserva', `${fechaHoy}T23:59:59`);
  if (reservaError) {
    throw new Error(`DB_GET_FAIL: ${reservaError.message}`);
  }

  const reservasHoy = (reservas ?? []) as { id_reserva: number }[];
  let tieneReservaActivaHoy = false;
  if (reservasHoy.length > 0) {
    const reservaIds = reservasHoy.map((reserva) => Number(reserva.id_reserva));
    const { data: pedidos, error: pedidoError } = await supabase
      .from('pedido')
      .select('id_reserva, facturado, anulado, estado')
      .in('id_reserva', reservaIds)
      .order('id_pedido', { ascending: false });
    if (pedidoError) {
      throw new Error(`DB_GET_FAIL: ${pedidoError.message}`);
    }

    const ultimoPedido = new Map<number, { facturado: string; anulado: string; estado: string }>();
    for (const pedido of (pedidos ?? []) as {
      id_reserva: number;
      facturado: string;
      anulado: string;
      estado: string;
    }[]) {
      const reservaId = Number(pedido.id_reserva);
      if (!ultimoPedido.has(reservaId)) {
        ultimoPedido.set(reservaId, pedido);
      }
    }
    tieneReservaActivaHoy = reservaIds.some((reservaId) => {
      const pedido = ultimoPedido.get(reservaId);
      if (pedido) {
        return pedido.facturado === 'N' && pedido.anulado === 'N' && pedido.estado === 'A';
      }
      return mesa.estadoOperativoId === 3;
    });
  }

  return { ...mesa, tieneReservaActivaHoy };
}

export async function existeNumero(ambienteId: number, numero: string, excluirId?: number): Promise<boolean> {
  let query = supabase
    .from('mesa')
    .select('id_mesa', { count: 'exact', head: true })
    .eq('id_ambiente', ambienteId)
    .ilike('numero', numero);
  if (excluirId !== undefined) {
    query = query.neq('id_mesa', excluirId);
  }
  const { count, error } = await query;
  if (error) {
    throw new Error(`DB_EXISTS_FAIL: ${error.message}`);
  }
  return (count ?? 0) > 0;
}

async function referenciaActiva(tabla: string, idCol: string, id: number): Promise<boolean> {
  const { data, error } = await supabase.from(tabla).select('estado').eq(idCol, id).maybeSingle();
  if (error) {
    throw new Error(`DB_REF_FAIL: ${error.message}`);
  }
  const row = data as { estado: string } | null;
  return !!row && row.estado === 'A';
}

export async function crearMesa(input: MesaCreate, usucre: string, pc = ''): Promise<Mesa> {
  const numero = input.numero.trim().toUpperCase();
  // Reintenta si el token colisiona con el UNIQUE uq_mesa_codigo_qr.
  let ultimoError: unknown = null;
  for (let intento = 0; intento < 3; intento += 1) {
    const { data, error } = await supabase
      .from('mesa')
      .insert({
        id_ambiente: input.ambienteId,
        id_tipomesa: input.tipoId,
        id_estadomesa: 1,
        numero,
        capacidad: input.capacidad,
        detalle: input.detalle || null,
        codigo_qr: qrPara(numero, qrToken()),
        estado: input.estado,
        ...createAudit(usucre, pc),
      })
      .select(SELECT)
      .single();
    if (!error) {
      return mapRow(data as unknown as MesaRow);
    }
    ultimoError = error;
    const msg = `${error.message ?? ''} ${error.code ?? ''}`.toLowerCase();
    if (!msg.includes('duplicate') && !msg.includes('unique') && !msg.includes('23505')) {
      break;
    }
  }
  throw new Error(`DB_CREATE_FAIL: ${(ultimoError as Error)?.message ?? 'unknown'}`);
}

export async function actualizarMesa(
  id: number,
  input: MesaUpdate,
  usumod: string,
  pc = '',
): Promise<Mesa | null> {
  const patch: Record<string, unknown> = { ...updateAudit(usumod, pc) };
  const { regenerarQr, ...campos } = input;
  if (campos.ambienteId !== undefined) {
    patch['id_ambiente'] = campos.ambienteId;
  }
  if (campos.numero !== undefined) {
    patch['numero'] = campos.numero.trim().toUpperCase();
    // Por defecto se MANTIENE codigo_qr aunque cambie el número.
    // Solo se regenera si regenerarQr:true (rotación por seguridad).
  }
  if (campos.capacidad !== undefined) {
    patch['capacidad'] = campos.capacidad;
  }
  if (campos.tipoId !== undefined) {
    patch['id_tipomesa'] = campos.tipoId;
  }
  if (campos.detalle !== undefined) {
    patch['detalle'] = campos.detalle || null;
  }
  if (regenerarQr) {
    const actual = await obtenerMesa(id);
    const numeroFinal = (campos.numero ?? actual?.numero ?? '').trim().toUpperCase();
    // Reintenta si el token colisiona con el UNIQUE uq_mesa_codigo_qr.
    let ultimoError: unknown = null;
    for (let intento = 0; intento < 3; intento += 1) {
      const { data, error } = await supabase
        .from('mesa')
        .update({ ...patch, codigo_qr: qrPara(numeroFinal, qrToken()) })
        .eq('id_mesa', id)
        .select(SELECT)
        .maybeSingle();
      if (!error) {
        if (!data) {
          return null;
        }
        return mapRow(data as unknown as MesaRow);
      }
      ultimoError = error;
      const msg = `${error.message ?? ''} ${error.code ?? ''}`.toLowerCase();
      if (!msg.includes('duplicate') && !msg.includes('unique') && !msg.includes('23505')) {
        break;
      }
    }
    throw new Error(`DB_UPDATE_FAIL: ${(ultimoError as Error)?.message ?? 'unknown'}`);
  }
  const { data, error } = await supabase
    .from('mesa')
    .update(patch)
    .eq('id_mesa', id)
    .select(SELECT)
    .maybeSingle();
  if (error) {
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  if (!data) {
    return null;
  }
  return mapRow(data as unknown as MesaRow);
}

export async function cambiarEstadoMesa(
  id: number,
  estado: 'A' | 'I',
  usumod = '',
  pc = '',
): Promise<Mesa | null> {
  const audit = usumod
    ? updateAudit(usumod, pc)
    : { fecmod: new Date().toISOString(), ...(pc ? { pcmod: pc } : {}) };
  const { error } = await supabase
    .from('mesa')
    .update({ estado, ...audit })
    .eq('id_mesa', id);
  if (error) {
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  return obtenerMesa(id);
}

export async function ambienteActivo(id: number): Promise<boolean> {
  return referenciaActiva('ambiente', 'id_ambiente', id);
}

export async function tipoActivo(id: number): Promise<boolean> {
  return referenciaActiva('tipo_mesa', 'id_tipomesa', id);
}

export async function listarAmbientes(): Promise<Ambiente[]> {
  const { data, error } = await supabase
    .from('ambiente')
    .select('id_ambiente, n_ambiente, descripcion, piso, estado')
    .order('id_ambiente', { ascending: true });
  if (error) {
    throw new Error(`DB_LIST_FAIL: ${error.message}`);
  }
  const rows = (data ?? []) as {
    id_ambiente: number;
    n_ambiente: string;
    descripcion: string | null;
    piso: number | null;
    estado: string;
  }[];
  const out: Ambiente[] = [];
  for (const r of rows) {
    const conteo = await supabase
      .from('mesa')
      .select('id_mesa', { count: 'exact', head: true })
      .eq('id_ambiente', r.id_ambiente)
      .eq('estado', 'A');
    out.push({
      id: r.id_ambiente,
      nombre: r.n_ambiente,
      descripcion: r.descripcion,
      piso: r.piso,
      mesas: conteo.count ?? 0,
      estado: (r.estado ?? 'A') as Ambiente['estado'],
    });
  }
  return out;
}

export async function crearAmbiente(input: AmbienteCreate, usucre: string, pc = ''): Promise<Ambiente> {
  const { data, error } = await supabase
    .from('ambiente')
    .insert({
      n_ambiente: input.nombre,
      descripcion: input.descripcion || null,
      piso: input.piso ?? null,
      ...createAudit(usucre, pc),
    })
    .select('id_ambiente')
    .single();
  if (error) {
    throw new Error(`DB_CREATE_FAIL: ${error.message}`);
  }
  const lista = await listarAmbientes();
  const creado = lista.find((a) => a.id === (data as { id_ambiente: number }).id_ambiente);
  if (!creado) {
    throw new Error('DB_CREATE_FAIL: sin retorno');
  }
  return creado;
}

export async function actualizarAmbiente(
  id: number,
  input: AmbienteUpdate,
  usumod = '',
  pc = '',
): Promise<Ambiente | null> {
  const patch: Record<string, unknown> = {
    ...(usumod
      ? updateAudit(usumod, pc)
      : { fecmod: new Date().toISOString(), ...(pc ? { pcmod: pc } : {}) }),
  };
  if (input.nombre !== undefined) {
    const { data: dup } = await supabase
      .from('ambiente')
      .select('id_ambiente')
      .ilike('n_ambiente', input.nombre)
      .neq('id_ambiente', id)
      .maybeSingle();
    if (dup) {
      throw new Error('DB_DUPLICATE');
    }
    patch['n_ambiente'] = input.nombre;
  }
  if (input.descripcion !== undefined) {
    patch['descripcion'] = input.descripcion || null;
  }
  if (input.piso !== undefined) {
    patch['piso'] = input.piso;
  }
  const { error } = await supabase.from('ambiente').update(patch).eq('id_ambiente', id);
  if (error) {
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  const lista = await listarAmbientes();
  return lista.find((a) => a.id === id) ?? null;
}

export async function cambiarEstadoAmbiente(
  id: number,
  estado: 'A' | 'I',
  usumod = '',
  pc = '',
): Promise<Ambiente | null> {
  const audit = usumod
    ? updateAudit(usumod, pc)
    : { fecmod: new Date().toISOString(), ...(pc ? { pcmod: pc } : {}) };
  const { error } = await supabase
    .from('ambiente')
    .update({ estado, ...audit })
    .eq('id_ambiente', id);
  if (error) {
    throw new Error(`DB_UPDATE_FAIL: ${error.message}`);
  }
  const lista = await listarAmbientes();
  return lista.find((a) => a.id === id) ?? null;
}

interface PedidoAbiertoRow {
  id_pedido: number;
  id_mesa: number;
  numero_pedido: string;
  canal_origen: 'QR' | 'WEB' | 'PRESENCIAL' | null;
  total: number;
  n_comensales: number;
  empleado: { persona: { nombre: string; ap_paterno: string | null; ap_materno: string | null } | null } | null;
}

/** Ocupación en vivo: último pedido abierto por mesa (no facturado ni anulado). */
export async function ocupacionMesas(): Promise<OcupacionMesa[]> {
  const { data, error } = await supabase
    .from('pedido')
    .select('id_pedido, id_mesa, numero_pedido, canal_origen, total, n_comensales, empleado(persona(nombre, ap_paterno, ap_materno))')
    .eq('facturado', 'N')
    .eq('anulado', 'N')
    .eq('estado', 'A')
    .not('id_mesa', 'is', null)
    .order('f_pedido', { ascending: false });
  if (error) {
    throw new Error(`DB_OCCUP_FAIL: ${error.message}`);
  }
  const rows = (data ?? []) as unknown as PedidoAbiertoRow[];
  const porMesa = new Map<number, PedidoAbiertoRow>();
  for (const r of rows) {
    if (!porMesa.has(r.id_mesa)) {
      porMesa.set(r.id_mesa, r);
    }
  }
  if (porMesa.size === 0) {
    return [];
  }
  const { data: det, error: detError } = await supabase
    .from('detalle_pedido')
    .select('id_pedido, estado_preparacion')
    .in('id_pedido', [...new Set([...porMesa.values()].map((r) => r.id_pedido))]);
  if (detError) {
    throw new Error(`DB_OCCUP_FAIL: ${detError.message}`);
  }
  const pedidoIds = [...new Set([...porMesa.values()].map((r) => r.id_pedido))];
  const conteo = new Map<number, { items: number; pendientes: number }>();
  for (const d of (det ?? []) as { id_pedido: number; estado_preparacion: string }[]) {
    const c = conteo.get(d.id_pedido) ?? { items: 0, pendientes: 0 };
    c.items += 1;
    if (d.estado_preparacion === 'P') {
      c.pendientes += 1;
    }
    conteo.set(d.id_pedido, c);
  }
  const { data: pla, error: plaError } = await supabase
    .from('detalle_pedido')
    .select('id_pedido, cantidad, producto:producto!fk_detpedido_producto(n_producto)')
    .in('id_pedido', pedidoIds)
    .order('cantidad', { ascending: false });
  if (plaError) {
    throw new Error(`DB_OCCUP_FAIL: ${plaError.message}`);
  }
  const platosPorPedido = new Map<number, string[]>();
  for (
    const p of (pla ?? []) as unknown as {
      id_pedido: number;
      producto: { n_producto: string } | { n_producto: string }[] | null;
    }[]
  ) {
    const prod = p.producto;
    const nombre = Array.isArray(prod) ? prod[0]?.n_producto : prod?.n_producto;
    if (!nombre) {
      continue;
    }
    const lista = platosPorPedido.get(p.id_pedido) ?? [];
    if (!lista.includes(nombre) && lista.length < 5) {
      lista.push(nombre);
    }
    platosPorPedido.set(p.id_pedido, lista);
  }
  return [...porMesa.entries()].map(([mesaId, r]) => {
    const persona = r.empleado?.persona;
    const mozo = [persona?.nombre, persona?.ap_paterno, persona?.ap_materno].filter(Boolean).join(' ');
    const c = conteo.get(r.id_pedido) ?? { items: 0, pendientes: 0 };
    return {
      mesaId,
      pedido: r.numero_pedido,
      canalOrigen: r.canal_origen ?? null,
      total: Number(r.total ?? 0),
      comensales: Number(r.n_comensales ?? 0),
      mozo: mozo || '—',
      items: c.items,
      pendientes: c.pendientes,
      platos: platosPorPedido.get(r.id_pedido) ?? [],
    };
  });
}

interface ParticipanteMesaRow {
  id_cliente: number;
  es_organizador: boolean;
  cliente: ClienteMesaRelation | ClienteMesaRelation[] | null;
}

interface ClienteMesaRelation {
  tipo_cliente: string;
  persona: {
    n_documento: string;
    nombre: string;
    ap_paterno: string | null;
    ap_materno: string | null;
    tipo_identidad: { n_tipoidentidad: string } | null;
  } | null;
  empresa: {
    ruc: string;
    razon_social: string;
    nombre_comercial: string | null;
  } | null;
}

/** Clientes y consumos atribuidos a la comanda abierta de una mesa. */
export async function listarClientesMesa(mesaId: number): Promise<ClientesMesaResponse> {
  const { data: pedido, error: pedidoError } = await supabase
    .from('pedido')
    .select('id_pedido, total, modo_pago_mesa')
    .eq('id_mesa', mesaId)
    .eq('facturado', 'N')
    .eq('anulado', 'N')
    .eq('estado', 'A')
    .order('f_pedido', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pedidoError) {
    throw new Error(`DB_MESA_CLIENTES_FAIL: ${pedidoError.message}`);
  }
  if (!pedido) {
    return { modoPagoMesa: 'CUENTA_UNICA', totalComanda: 0, clientes: [] };
  }

  const { data: participantes, error: participantesError } = await supabase
    .from('pedido_participante')
    .select(
      'id_cliente, es_organizador, cliente:cliente(tipo_cliente, persona(n_documento, nombre, ap_paterno, ap_materno, tipo_identidad(n_tipoidentidad)), empresa(ruc, razon_social, nombre_comercial))',
    )
    .eq('id_pedido', pedido.id_pedido)
    .order('es_organizador', { ascending: false })
    .order('id_cliente', { ascending: true });

  if (participantesError) {
    throw new Error(`DB_MESA_CLIENTES_FAIL: ${participantesError.message}`);
  }

  const modoPagoMesa = pedido.modo_pago_mesa === 'POR_CONSUMO' ? 'POR_CONSUMO' : 'CUENTA_UNICA';
  const consumos = new Map<number, number>();
  const estadosCuenta = new Map<number, 'ABIERTA' | 'PAGADA' | null>();
  const montosPagados = new Map<number, number>();

  if (modoPagoMesa === 'POR_CONSUMO') {
    const saldos = await Promise.all(
      ((participantes ?? []) as unknown as ParticipanteMesaRow[]).map(async (participante) => {
        const { data, error } = await supabase.rpc('fn_saldo_participante', {
          p_pedido: pedido.id_pedido,
          p_cliente: participante.id_cliente,
        });
        if (error) {
          throw new Error(`DB_MESA_CLIENTES_FAIL: ${error.message}`);
        }
        const filas = (Array.isArray(data) ? data : data ? [data] : []) as {
          consumo_abierto?: number | string | null;
          estado_cuenta?: string;
          monto_pagado?: number | string | null;
        }[];
        const cuentaAbierta = filas.find((fila) => fila.estado_cuenta === 'ABIERTA');
        const montoPagado = filas.reduce(
          (total, fila) => total + Number(fila.monto_pagado ?? 0),
          0,
        );
        const estado: 'ABIERTA' | 'PAGADA' | null = cuentaAbierta
          ? 'ABIERTA'
          : filas.length > 0
            ? 'PAGADA'
            : null;
        return {
          clienteId: participante.id_cliente,
          consumo: Number(cuentaAbierta?.consumo_abierto ?? 0),
          estado,
          montoPagado,
        };
      }),
    );
    for (const saldo of saldos) {
      consumos.set(saldo.clienteId, saldo.consumo);
      estadosCuenta.set(saldo.clienteId, saldo.estado);
      montosPagados.set(saldo.clienteId, saldo.montoPagado);
    }
  } else {
    const { data: detalles, error: detallesError } = await supabase
      .from('detalle_pedido')
      .select('id_cliente, sub_total')
      .eq('id_pedido', pedido.id_pedido)
      .eq('estado', 'A')
      .neq('estado_preparacion', 'A');

    if (detallesError) {
      throw new Error(`DB_MESA_CLIENTES_FAIL: ${detallesError.message}`);
    }

    for (const detalle of (detalles ?? []) as {
      id_cliente: number | null;
      sub_total: number | string | null;
    }[]) {
      if (detalle.id_cliente === null) {
        continue;
      }
      consumos.set(
        detalle.id_cliente,
        (consumos.get(detalle.id_cliente) ?? 0) + Number(detalle.sub_total ?? 0),
      );
    }
  }

  const clientes = ((participantes ?? []) as unknown as ParticipanteMesaRow[]).map((fila) => {
    const cliente = Array.isArray(fila.cliente) ? fila.cliente[0] : fila.cliente;
    const persona = cliente?.persona;
    const empresa = cliente?.empresa;

    if (cliente?.tipo_cliente === 'J' && empresa) {
      return {
        clienteId: fila.id_cliente,
        nombre: empresa.nombre_comercial || empresa.razon_social,
        tipoDocumento: 'RUC',
        documento: empresa.ruc,
        esOrganizador: fila.es_organizador,
        consumoEstimado: consumos.get(fila.id_cliente) ?? 0,
        estadoCuenta: estadosCuenta.get(fila.id_cliente) ?? null,
        montoPagado: montosPagados.get(fila.id_cliente) ?? 0,
      };
    }

    return {
      clienteId: fila.id_cliente,
      nombre: persona
        ? [persona.nombre, persona.ap_paterno, persona.ap_materno].filter(Boolean).join(' ')
        : `Cliente ${fila.id_cliente}`,
      tipoDocumento: persona?.tipo_identidad?.n_tipoidentidad ?? 'DNI',
      documento: persona?.n_documento ?? '',
      esOrganizador: fila.es_organizador,
      consumoEstimado: consumos.get(fila.id_cliente) ?? 0,
      estadoCuenta: estadosCuenta.get(fila.id_cliente) ?? null,
      montoPagado: montosPagados.get(fila.id_cliente) ?? 0,
    };
  });

  return {
    modoPagoMesa,
    totalComanda: Number(pedido.total ?? 0),
    clientes,
  };
}

export async function auditar(
  idUsuario: number,
  accion: string,
  idRegistro: number,
  valor: string,
): Promise<void> {
  const { error } = await supabase.from('auditoria').insert({
    id_usuario: idUsuario,
    n_tabla: 'MESA',
    accion,
    id_registro: idRegistro,
    valor_nuevo: valor,
  });
  if (error) {
    throw new Error(`DB_AUDIT_FAIL: ${error.message}`);
  }
}
