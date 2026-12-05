-- Seed idempotente para permisos de módulos operativos.
-- Requiere que los módulos y roles base existan. Ejecutar como postgres o supabase_admin.
-- No aplicar en remoto sin revisar y respaldar primero la matriz ROL_PERMISO.

BEGIN;

INSERT INTO public.permiso (id_modulo, n_permiso, clave, descripcion, estado)
SELECT m.id_modulo, v.n_permiso, v.clave, v.descripcion, 'A'
FROM (VALUES
  ('REPORTES', 'Ver dashboard', 'DASHBOARD_VER', 'Consultar el resumen del dashboard'),
  ('AUDITORIA', 'Ver auditoría', 'AUD_VER', 'Consultar la bitácora del sistema'),
  ('SEGURIDAD', 'Gestionar usuarios', 'SEG_USUARIO', 'Consultar y administrar usuarios'),
  ('SEGURIDAD', 'Gestionar roles', 'SEG_ROL', 'Consultar roles y administrar sus permisos'),
  ('PERSONAL', 'Ver personal', 'EMP_VER', 'Consultar empleados'),
  ('PERSONAL', 'Crear personal', 'EMP_CREAR', 'Crear empleados'),
  ('PERSONAL', 'Editar personal', 'EMP_EDITAR', 'Editar empleados'),
  ('PERSONAL', 'Eliminar personal', 'EMP_ELIMINAR', 'Activar o desactivar empleados'),
  ('MANTENIMIENTO', 'Ver categorías', 'CAT_VER', 'Consultar categorías'),
  ('MANTENIMIENTO', 'Crear categorías', 'CAT_CREAR', 'Crear categorías'),
  ('MANTENIMIENTO', 'Editar categorías', 'CAT_EDITAR', 'Editar categorías'),
  ('MANTENIMIENTO', 'Eliminar categorías', 'CAT_ELIMINAR', 'Activar o desactivar categorías'),
  ('CARTA', 'Ver productos', 'PROD_VER', 'Consultar productos'),
  ('CARTA', 'Crear productos', 'PROD_CREAR', 'Crear productos'),
  ('CARTA', 'Editar productos', 'PROD_EDITAR', 'Editar productos'),
  ('CARTA', 'Eliminar productos', 'PROD_ELIMINAR', 'Activar o desactivar productos'),
  ('MANTENIMIENTO', 'Ver unidades', 'UNI_VER', 'Consultar unidades'),
  ('MANTENIMIENTO', 'Crear unidades', 'UNI_CREAR', 'Crear unidades'),
  ('MANTENIMIENTO', 'Editar unidades', 'UNI_EDITAR', 'Editar unidades'),
  ('MANTENIMIENTO', 'Eliminar unidades', 'UNI_ELIMINAR', 'Activar o desactivar unidades'),
  ('MESAS', 'Ver mesas', 'MESA_VER', 'Consultar mesas y ocupación'),
  ('MESAS', 'Crear mesas', 'MESA_CREAR', 'Crear mesas y ambientes'),
  ('MESAS', 'Editar mesas', 'MESA_EDITAR', 'Editar mesas y ambientes'),
  ('MESAS', 'Eliminar mesas', 'MESA_ELIMINAR', 'Activar o desactivar mesas y ambientes'),
  ('MESAS', 'Ver tipos de mesa', 'TMESA_VER', 'Consultar tipos de mesa'),
  ('MESAS', 'Crear tipos de mesa', 'TMESA_CREAR', 'Crear tipos de mesa'),
  ('MESAS', 'Editar tipos de mesa', 'TMESA_EDITAR', 'Editar tipos de mesa'),
  ('MESAS', 'Eliminar tipos de mesa', 'TMESA_ELIMINAR', 'Activar o desactivar tipos de mesa'),
  ('PEDIDOS', 'Ver pedidos', 'PED_VER', 'Consultar comandas'),
  ('PEDIDOS', 'Registrar pedidos', 'PED_REGISTRAR', 'Crear y agregar líneas a comandas'),
  ('PEDIDOS', 'Editar pedidos', 'PED_EDITAR', 'Editar comandas'),
  ('PEDIDOS', 'Anular pedidos', 'PED_ANULAR', 'Anular comandas'),
  ('PEDIDOS', 'Aplicar descuentos', 'PED_DESCUENTO', 'Aplicar descuentos y cortesías'),
  ('PEDIDOS', 'Entregar pedidos', 'PED_ENTREGAR', 'Confirmar la entrega de platos'),
  ('COCINA', 'Acceder a cocina', 'PED_COCINA', 'Consultar y actualizar el tablero de cocina'),
  ('MANTENIMIENTO', 'Ver clientes', 'CLI_VER', 'Consultar clientes'),
  ('MANTENIMIENTO', 'Crear clientes', 'CLI_CREAR', 'Crear clientes'),
  ('MANTENIMIENTO', 'Editar clientes', 'CLI_EDITAR', 'Editar clientes'),
  ('MANTENIMIENTO', 'Eliminar clientes', 'CLI_ELIMINAR', 'Activar o desactivar clientes'),
  ('VENTAS', 'Cobrar ventas', 'VEN_COBRAR', 'Registrar cobros'),
  ('VENTAS', 'Emitir comprobantes', 'VEN_EMITIR', 'Emitir boletas y facturas'),
  ('VENTAS', 'Anular ventas', 'VEN_ANULAR', 'Anular ventas'),
  ('VENTAS', 'Emitir notas de crédito', 'VEN_NOTACREDITO', 'Emitir notas de crédito'),
  ('CAJA', 'Aperturar caja', 'CAJ_APERTURAR', 'Abrir un turno de caja'),
  ('CAJA', 'Cerrar caja', 'CAJ_CERRAR', 'Cerrar un turno de caja'),
  ('CAJA', 'Registrar egresos', 'CAJ_EGRESO', 'Registrar egresos de caja'),
  ('CAJA', 'Validar cierres', 'CAJ_VALIDAR_CIERRE', 'Validar cierres de caja'),
  ('CAJA', 'Arqueo de caja', 'CAJ_ARQUEO', 'Realizar arqueo de caja'),
  ('CAJA', 'Apertura de caja', 'CAJA_APERTURA', 'Abrir un turno de caja'),
  ('CAJA', 'Cierre de caja', 'CAJA_CIERRE', 'Cerrar un turno de caja'),
  ('CAJA', 'Ver caja', 'CAJA_VER', 'Consultar estado de caja'),
  ('CAJA', 'Ver rendiciones', 'REN_VER', 'Consultar rendiciones de delivery'),
  ('CAJA', 'Registrar rendiciones', 'REN_REGISTRAR', 'Registrar rendiciones de delivery'),
  ('CAJA', 'Validar rendiciones', 'REN_VALIDAR', 'Validar rendiciones de delivery'),
  ('DELIVERY', 'Ver delivery', 'DELIVERY_VER', 'Consultar pedidos y seguimiento de delivery'),
  ('DELIVERY', 'Asignar delivery', 'DELIVERY_ASIGNAR', 'Asignar repartidores'),
  ('DELIVERY', 'Despachar delivery', 'DELIVERY_DESPACHAR', 'Despachar pedidos de delivery'),
  ('DELIVERY', 'Entregar delivery', 'DELIVERY_ENTREGAR', 'Confirmar entregas de delivery'),
  ('DELIVERY', 'Ver parámetros de delivery', 'DELIVERY_PARAM_VER', 'Consultar parámetros de delivery'),
  ('DELIVERY', 'Editar parámetros de delivery', 'DELIVERY_PARAM_EDIT', 'Editar parámetros de delivery'),
  ('RESERVAS', 'Ver reservas', 'RES_VER', 'Consultar reservas'),
  ('RESERVAS', 'Crear reservas', 'RES_CREAR', 'Registrar reservas'),
  ('RESERVAS', 'Confirmar reservas', 'RES_CONFIRMAR', 'Confirmar reservas'),
  ('RESERVAS', 'Anular reservas', 'RES_ANULAR', 'Anular reservas'),
  ('RESERVAS', 'Atender reservas', 'RES_ATENDER', 'Registrar llegada de clientes'),
  ('RESERVAS', 'Reprogramar reservas', 'RES_REPROGRAMAR', 'Reprogramar reservas y cambiar tolerancia'),
  ('MESAS', 'Confirmar reserva online', 'SAL_RESERVA', 'Confirmar reservas online con mesa asignada'),
  ('INVENTARIO', 'Ver inventario', 'INV_VER', 'Consultar existencias y movimientos'),
  ('INVENTARIO', 'Registrar movimientos', 'INV_CREAR', 'Registrar movimientos de inventario'),
  ('INVENTARIO', 'Editar inventario', 'INV_EDITAR', 'Corregir movimientos de inventario'),
  ('INVENTARIO', 'Ver kardex', 'INV_KARDEX', 'Consultar kardex de inventario'),
  ('RECETAS', 'Ver recetas', 'REC_VER', 'Consultar recetas'),
  ('RECETAS', 'Crear recetas', 'REC_CREAR', 'Crear recetas'),
  ('RECETAS', 'Editar recetas', 'REC_EDITAR', 'Editar recetas'),
  ('REPORTES', 'Ver reportes', 'REP_VER', 'Consultar reportes')
) AS v(modulo, n_permiso, clave, descripcion)
JOIN public.modulo AS m ON m.n_modulo = v.modulo
ON CONFLICT (clave) DO UPDATE
SET id_modulo = EXCLUDED.id_modulo,
    n_permiso = EXCLUDED.n_permiso,
    descripcion = EXCLUDED.descripcion,
    estado = 'A';

DO $$
DECLARE
  v_faltan_modulos text;
  v_faltan_roles text;
BEGIN
  SELECT string_agg(modulo, ', ')
  INTO v_faltan_modulos
  FROM (
    SELECT DISTINCT modulo
    FROM (VALUES
      ('REPORTES'), ('AUDITORIA'), ('SEGURIDAD'), ('PERSONAL'), ('MANTENIMIENTO'),
      ('CARTA'), ('MESAS'), ('PEDIDOS'), ('COCINA'), ('VENTAS'), ('CAJA'),
      ('DELIVERY'), ('RESERVAS'), ('INVENTARIO'), ('RECETAS')
    ) AS expected(modulo)
    WHERE NOT EXISTS (SELECT 1 FROM public.modulo m WHERE m.n_modulo = expected.modulo)
  ) missing;

  SELECT string_agg(rol, ', ')
  INTO v_faltan_roles
  FROM (
    SELECT rol
    FROM (VALUES
      ('ADMINISTRADOR'), ('SUPERVISOR'), ('CAJERO'), ('MOZO'),
      ('COCINA'), ('DELIVERY'), ('ALMACENERO')
    ) AS expected(rol)
    WHERE NOT EXISTS (SELECT 1 FROM public.rol r WHERE r.n_rol = expected.rol AND r.estado = 'A')
  ) missing;

  IF v_faltan_modulos IS NOT NULL THEN
    RAISE EXCEPTION 'No existen los módulos requeridos: %', v_faltan_modulos;
  END IF;
  IF v_faltan_roles IS NOT NULL THEN
    RAISE EXCEPTION 'No existen los roles activos requeridos: %', v_faltan_roles;
  END IF;
END;
$$;

CREATE TEMP TABLE desired_role_permission (
  rol text NOT NULL,
  clave text NOT NULL,
  PRIMARY KEY (rol, clave)
) ON COMMIT DROP;

INSERT INTO desired_role_permission (rol, clave)
VALUES
    ('SUPERVISOR', 'DASHBOARD_VER'),
    ('SUPERVISOR', 'CAT_VER'), ('SUPERVISOR', 'CAT_CREAR'), ('SUPERVISOR', 'CAT_EDITAR'), ('SUPERVISOR', 'CAT_ELIMINAR'),
    ('SUPERVISOR', 'PROD_VER'), ('SUPERVISOR', 'PROD_CREAR'), ('SUPERVISOR', 'PROD_EDITAR'), ('SUPERVISOR', 'PROD_ELIMINAR'),
    ('SUPERVISOR', 'UNI_VER'), ('SUPERVISOR', 'UNI_CREAR'), ('SUPERVISOR', 'UNI_EDITAR'), ('SUPERVISOR', 'UNI_ELIMINAR'),
    ('SUPERVISOR', 'MESA_VER'), ('SUPERVISOR', 'MESA_CREAR'), ('SUPERVISOR', 'MESA_EDITAR'), ('SUPERVISOR', 'MESA_ELIMINAR'),
    ('SUPERVISOR', 'TMESA_VER'), ('SUPERVISOR', 'TMESA_CREAR'), ('SUPERVISOR', 'TMESA_EDITAR'), ('SUPERVISOR', 'TMESA_ELIMINAR'),
    ('SUPERVISOR', 'CLI_VER'), ('SUPERVISOR', 'CLI_CREAR'), ('SUPERVISOR', 'CLI_EDITAR'), ('SUPERVISOR', 'CLI_ELIMINAR'),
    ('SUPERVISOR', 'PED_VER'), ('SUPERVISOR', 'PED_REGISTRAR'), ('SUPERVISOR', 'PED_EDITAR'), ('SUPERVISOR', 'PED_ANULAR'),
    ('SUPERVISOR', 'PED_DESCUENTO'), ('SUPERVISOR', 'PED_ENTREGAR'), ('SUPERVISOR', 'PED_COCINA'),
    ('SUPERVISOR', 'VEN_COBRAR'), ('SUPERVISOR', 'VEN_EMITIR'), ('SUPERVISOR', 'VEN_ANULAR'), ('SUPERVISOR', 'VEN_NOTACREDITO'),
    ('SUPERVISOR', 'CAJ_APERTURAR'), ('SUPERVISOR', 'CAJ_CERRAR'), ('SUPERVISOR', 'CAJ_EGRESO'), ('SUPERVISOR', 'CAJ_VALIDAR_CIERRE'),
    ('SUPERVISOR', 'CAJ_ARQUEO'), ('SUPERVISOR', 'CAJA_APERTURA'), ('SUPERVISOR', 'CAJA_CIERRE'), ('SUPERVISOR', 'CAJA_VER'),
    ('SUPERVISOR', 'REN_VER'), ('SUPERVISOR', 'REN_REGISTRAR'), ('SUPERVISOR', 'REN_VALIDAR'),
    ('SUPERVISOR', 'DELIVERY_VER'), ('SUPERVISOR', 'DELIVERY_ASIGNAR'), ('SUPERVISOR', 'DELIVERY_DESPACHAR'), ('SUPERVISOR', 'DELIVERY_ENTREGAR'),
    ('SUPERVISOR', 'RES_VER'), ('SUPERVISOR', 'RES_ATENDER'), ('SUPERVISOR', 'RES_REPROGRAMAR'),
    ('SUPERVISOR', 'INV_VER'), ('SUPERVISOR', 'INV_CREAR'), ('SUPERVISOR', 'INV_EDITAR'), ('SUPERVISOR', 'INV_KARDEX'),
    ('SUPERVISOR', 'REC_VER'), ('SUPERVISOR', 'REC_CREAR'), ('SUPERVISOR', 'REC_EDITAR'), ('SUPERVISOR', 'REP_VER'),
    ('CAJERO', 'CLI_VER'), ('CAJERO', 'CLI_CREAR'), ('CAJERO', 'CLI_EDITAR'), ('CAJERO', 'CLI_ELIMINAR'),
    ('CAJERO', 'PROD_VER'), ('CAJERO', 'MESA_VER'),
    ('CAJERO', 'PED_VER'), ('CAJERO', 'PED_REGISTRAR'), ('CAJERO', 'PED_ANULAR'), ('CAJERO', 'PED_DESCUENTO'),
    ('CAJERO', 'VEN_COBRAR'), ('CAJERO', 'VEN_EMITIR'), ('CAJERO', 'VEN_ANULAR'), ('CAJERO', 'VEN_NOTACREDITO'),
    ('CAJERO', 'CAJ_APERTURAR'), ('CAJERO', 'CAJ_CERRAR'), ('CAJERO', 'CAJ_EGRESO'), ('CAJERO', 'CAJ_ARQUEO'),
    ('CAJERO', 'CAJA_APERTURA'), ('CAJERO', 'CAJA_CIERRE'), ('CAJERO', 'CAJA_VER'),
    ('CAJERO', 'REN_VER'), ('CAJERO', 'REN_REGISTRAR'),
    ('CAJERO', 'DELIVERY_VER'), ('CAJERO', 'DELIVERY_ASIGNAR'), ('CAJERO', 'DELIVERY_DESPACHAR'), ('CAJERO', 'DELIVERY_ENTREGAR'),
    ('CAJERO', 'RES_VER'), ('CAJERO', 'RES_CREAR'), ('CAJERO', 'RES_CONFIRMAR'), ('CAJERO', 'RES_ANULAR'),
    ('CAJERO', 'RES_ATENDER'), ('CAJERO', 'RES_REPROGRAMAR'), ('CAJERO', 'SAL_RESERVA'),
    ('MOZO', 'MESA_VER'), ('MOZO', 'PROD_VER'),
    ('MOZO', 'PED_VER'), ('MOZO', 'PED_REGISTRAR'), ('MOZO', 'PED_EDITAR'), ('MOZO', 'PED_DESCUENTO'), ('MOZO', 'PED_ENTREGAR'),
    ('MOZO', 'DELIVERY_VER'), ('MOZO', 'RES_VER'), ('MOZO', 'RES_ATENDER'), ('MOZO', 'SAL_RESERVA'),
    ('COCINA', 'PED_COCINA'), ('COCINA', 'PED_VER'),
    ('DELIVERY', 'DELIVERY_VER'), ('DELIVERY', 'DELIVERY_ENTREGAR'),
    ('ALMACENERO', 'INV_VER'), ('ALMACENERO', 'INV_CREAR');

INSERT INTO public.rol_permiso (id_rol, id_permiso, concedido, estado, usucre, feccre)
SELECT r.id_rol, p.id_permiso, 'S', 'A', 'SEED_PERMISOS', now()
FROM desired_role_permission AS d
JOIN public.rol AS r ON r.n_rol = d.rol
JOIN public.permiso AS p ON p.clave = d.clave AND p.estado = 'A'
ON CONFLICT (id_rol, id_permiso) DO UPDATE
SET concedido = 'S',
    estado = 'A',
    usumod = 'SEED_PERMISOS',
    fecmod = now();

UPDATE public.rol_permiso AS rp
SET concedido = 'N',
    estado = 'A',
    usumod = 'SEED_PERMISOS',
    fecmod = now()
FROM public.rol AS r, public.permiso AS p
WHERE rp.id_rol = r.id_rol
  AND p.id_permiso = rp.id_permiso
  AND r.n_rol IN ('SUPERVISOR', 'CAJERO', 'MOZO', 'COCINA', 'DELIVERY', 'ALMACENERO')
  AND rp.estado = 'A'
  AND rp.concedido = 'S'
  AND NOT EXISTS (
    SELECT 1
    FROM desired_role_permission AS d
    WHERE d.rol = r.n_rol AND d.clave = p.clave
  );

INSERT INTO public.rol_permiso (id_rol, id_permiso, concedido, estado, usucre, feccre)
SELECT r.id_rol, p.id_permiso, 'S', 'A', 'SEED_PERMISOS', now()
FROM public.rol AS r
CROSS JOIN public.permiso AS p
WHERE r.n_rol = 'ADMINISTRADOR' AND r.estado = 'A' AND p.estado = 'A'
ON CONFLICT (id_rol, id_permiso) DO UPDATE
SET concedido = 'S',
    estado = 'A',
    usumod = 'SEED_PERMISOS',
    fecmod = now();

SELECT r.n_rol, COUNT(*) FILTER (WHERE rp.concedido = 'S' AND rp.estado = 'A') AS permisos_activos
FROM public.rol AS r
LEFT JOIN public.rol_permiso AS rp ON rp.id_rol = r.id_rol
WHERE r.n_rol IN ('ADMINISTRADOR', 'SUPERVISOR', 'CAJERO', 'MOZO', 'COCINA', 'DELIVERY', 'ALMACENERO')
GROUP BY r.n_rol
ORDER BY r.n_rol;

COMMIT;
