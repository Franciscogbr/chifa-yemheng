ALTER TABLE public.pedido_participante
  ADD COLUMN IF NOT EXISTS pedido_finalizado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fecha_finalizacion timestamptz;

CREATE OR REPLACE FUNCTION public.fn_rechazar_consumo_despues_solicitud_cuenta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id_cliente IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.cuenta_participante cp
      WHERE cp.id_pedido = NEW.id_pedido
        AND cp.id_cliente = NEW.id_cliente
        AND cp.estado_cuenta = 'ABIERTA'
        AND cp.solicitud_cuenta IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = NEW.id_pedido
        AND pp.id_cliente = NEW.id_cliente
        AND pp.pedido_finalizado IS TRUE
    )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_solicitar_cuenta_caja(
  p_pedido integer,
  p_cliente integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_cuenta public.cuenta_participante%ROWTYPE;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.id_cliente = p_cliente
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  UPDATE public.pedido
  SET modo_pago_mesa = 'POR_CONSUMO'
  WHERE id_pedido = p_pedido
    AND modo_pago_mesa <> 'POR_CONSUMO';

  SELECT *
  INTO v_cuenta
  FROM public.cuenta_participante cp
  WHERE cp.id_pedido = p_pedido
    AND cp.id_cliente = p_cliente
    AND cp.estado_cuenta = 'ABIERTA'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.cuenta_participante (id_pedido, id_cliente, estado_cuenta)
    VALUES (p_pedido, p_cliente, 'ABIERTA')
    RETURNING * INTO v_cuenta;
  END IF;

  UPDATE public.detalle_pedido dp
  SET id_cuenta = v_cuenta.id
  WHERE dp.id_pedido = p_pedido
    AND dp.id_cuenta IS NULL
    AND dp.estado = 'A'
    AND dp.estado_preparacion <> 'A'
    AND (
      dp.id_cliente = p_cliente
      OR (dp.id_cliente IS NULL AND v_pedido.id_cliente = p_cliente)
    );

  UPDATE public.pedido_combo pc
  SET id_cuenta = v_cuenta.id
  WHERE pc.id_pedido = p_pedido
    AND pc.id_cuenta IS NULL
    AND pc.estado = 'A'
    AND (
      pc.id_cliente = p_cliente
      OR (pc.id_cliente IS NULL AND v_pedido.id_cliente = p_cliente)
    );

  IF NOT EXISTS (
    SELECT 1 FROM public.detalle_pedido dp
    WHERE dp.id_cuenta = v_cuenta.id
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.pedido_combo pc
    WHERE pc.id_cuenta = v_cuenta.id
      AND pc.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.detalle_pedido dp
    WHERE dp.id_cuenta = v_cuenta.id
      AND dp.estado = 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'L'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'PLATOS_PENDIENTES';
  END IF;

  UPDATE public.cuenta_participante
  SET solicitud_cuenta = COALESCE(solicitud_cuenta, CURRENT_TIMESTAMP)
  WHERE id = v_cuenta.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_solicitar_cuenta_caja(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_solicitar_cuenta_caja(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_asignar_consumos_caja(
  p_pedido integer,
  p_asignaciones jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_asignacion jsonb;
  v_cliente integer;
  v_cuenta public.cuenta_participante%ROWTYPE;
  v_cuenta_actual bigint;
  v_estado_cuenta character varying;
  v_solicitud timestamptz;
  v_id integer;
  v_detalles_asignados integer[] := ARRAY[]::integer[];
  v_combos_asignados integer[] := ARRAY[]::integer[];
  v_hay_items boolean := false;
BEGIN
  IF jsonb_typeof(p_asignaciones) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_asignaciones) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
  END IF;

  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  FOR v_asignacion IN SELECT value FROM jsonb_array_elements(p_asignaciones)
  LOOP
    IF jsonb_typeof(v_asignacion) IS DISTINCT FROM 'object'
       OR jsonb_typeof(v_asignacion -> 'clienteId') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_asignacion -> 'detalleIds') IS DISTINCT FROM 'array'
       OR jsonb_typeof(v_asignacion -> 'comboIds') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
    END IF;

    v_cliente := (v_asignacion ->> 'clienteId')::integer;
    IF NOT EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
        AND pp.id_cliente = v_cliente
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
    END IF;

    IF jsonb_array_length(v_asignacion -> 'detalleIds') = 0
       AND jsonb_array_length(v_asignacion -> 'comboIds') = 0 THEN
      CONTINUE;
    END IF;
    v_hay_items := true;

    SELECT *
    INTO v_cuenta
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
      AND cp.id_cliente = v_cliente
      AND cp.estado_cuenta = 'ABIERTA'
    FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO public.cuenta_participante (id_pedido, id_cliente, estado_cuenta)
      VALUES (p_pedido, v_cliente, 'ABIERTA')
      RETURNING * INTO v_cuenta;
    ELSIF v_cuenta.solicitud_cuenta IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
    END IF;

    FOR v_id IN SELECT value::integer FROM jsonb_array_elements_text(v_asignacion -> 'detalleIds')
    LOOP
      IF v_id = ANY(v_detalles_asignados) THEN
        RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_DUPLICADA';
      END IF;
      v_detalles_asignados := array_append(v_detalles_asignados, v_id);

      SELECT dp.id_cuenta
      INTO v_cuenta_actual
      FROM public.detalle_pedido dp
      WHERE dp.id_detallepedido = v_id
        AND dp.id_pedido = p_pedido
        AND dp.estado = 'A'
        AND dp.estado_preparacion <> 'A'
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING MESSAGE = 'CONSUMO_NO_ENCONTRADO';
      END IF;

      IF v_cuenta_actual IS NOT NULL THEN
        SELECT cp.estado_cuenta, cp.solicitud_cuenta
        INTO v_estado_cuenta, v_solicitud
        FROM public.cuenta_participante cp
        WHERE cp.id = v_cuenta_actual
          AND cp.id_pedido = p_pedido
        FOR UPDATE;
        IF NOT FOUND OR v_estado_cuenta <> 'ABIERTA' OR v_solicitud IS NOT NULL THEN
          RAISE EXCEPTION USING MESSAGE = 'CONSUMO_YA_COBRADO';
        END IF;
      END IF;

      UPDATE public.detalle_pedido
      SET id_cuenta = v_cuenta.id
      WHERE id_detallepedido = v_id;
    END LOOP;

    FOR v_id IN SELECT value::integer FROM jsonb_array_elements_text(v_asignacion -> 'comboIds')
    LOOP
      IF v_id = ANY(v_combos_asignados) THEN
        RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_DUPLICADA';
      END IF;
      v_combos_asignados := array_append(v_combos_asignados, v_id);

      SELECT pc.id_cuenta
      INTO v_cuenta_actual
      FROM public.pedido_combo pc
      WHERE pc.id_pedido_combo = v_id
        AND pc.id_pedido = p_pedido
        AND pc.estado = 'A'
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING MESSAGE = 'CONSUMO_NO_ENCONTRADO';
      END IF;

      IF v_cuenta_actual IS NOT NULL THEN
        SELECT cp.estado_cuenta, cp.solicitud_cuenta
        INTO v_estado_cuenta, v_solicitud
        FROM public.cuenta_participante cp
        WHERE cp.id = v_cuenta_actual
          AND cp.id_pedido = p_pedido
        FOR UPDATE;
        IF NOT FOUND OR v_estado_cuenta <> 'ABIERTA' OR v_solicitud IS NOT NULL THEN
          RAISE EXCEPTION USING MESSAGE = 'CONSUMO_YA_COBRADO';
        END IF;
      END IF;

      IF EXISTS (
        SELECT 1
        FROM public.detalle_pedido dp
        LEFT JOIN public.cuenta_participante cp
          ON cp.id = dp.id_cuenta AND cp.id_pedido = p_pedido
        WHERE dp.id_pedido = p_pedido
          AND dp.id_pedido_combo = v_id
          AND dp.estado = 'A'
          AND dp.id_cuenta IS NOT NULL
          AND (
            cp.id IS NULL
            OR cp.estado_cuenta <> 'ABIERTA'
            OR cp.solicitud_cuenta IS NOT NULL
          )
      ) THEN
        RAISE EXCEPTION USING MESSAGE = 'CONSUMO_YA_COBRADO';
      END IF;

      UPDATE public.pedido_combo
      SET id_cuenta = v_cuenta.id
      WHERE id_pedido_combo = v_id;

      UPDATE public.detalle_pedido
      SET id_cuenta = v_cuenta.id
      WHERE id_pedido = p_pedido
        AND id_pedido_combo = v_id
        AND estado = 'A';
    END LOOP;
  END LOOP;

  IF NOT v_hay_items THEN
    RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
  END IF;

  UPDATE public.pedido
  SET modo_pago_mesa = 'POR_CONSUMO'
  WHERE id_pedido = p_pedido
    AND modo_pago_mesa <> 'POR_CONSUMO';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_asignar_consumos_caja(integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_asignar_consumos_caja(integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(
  p_pedido integer,
  p_usuario integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  SELECT em.descripcion
  INTO v_estado_mesa
  FROM public.mesa m
  JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa
  FOR UPDATE OF m;

  IF v_estado_mesa IS NULL OR v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR')
     OR EXISTS (
       SELECT 1
       FROM public.pedido_participante pp
       WHERE pp.id_pedido = p_pedido
         AND pp.pedido_finalizado IS NOT TRUE
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.cuenta_participante cp WHERE cp.id_pedido = p_pedido
     )
     OR EXISTS (
       SELECT 1
       FROM public.cuenta_participante cp
       WHERE cp.id_pedido = p_pedido
         AND cp.estado_cuenta <> 'PAGADA'
     )
     OR EXISTS (
       SELECT 1
       FROM public.detalle_pedido dp
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = dp.id_cuenta AND cp.id_pedido = p_pedido
       WHERE dp.id_pedido = p_pedido
         AND dp.estado = 'A'
         AND dp.estado_preparacion IS DISTINCT FROM 'A'
         AND (
           dp.estado_preparacion IS DISTINCT FROM 'L'
           OR cp.id IS NULL
           OR cp.estado_cuenta <> 'PAGADA'
         )
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido_combo pc
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = pc.id_cuenta AND cp.id_pedido = p_pedido
       WHERE pc.id_pedido = p_pedido
         AND pc.estado = 'A'
         AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido otro
       WHERE otro.id_mesa = v_pedido.id_mesa
         AND otro.id_pedido <> p_pedido
         AND otro.estado = 'A'
         AND otro.anulado = 'N'
         AND otro.facturado = 'N'
     ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  UPDATE public.pedido
  SET mesa_liquidada = true,
      facturado = 'S',
      id_estadopedido = 4,
      f_cierre = CURRENT_TIMESTAMP,
      usumod = current_user,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedido = p_pedido;

  UPDATE public.mesa
  SET id_estadomesa = 1,
      usumod = current_user,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_mesa = v_pedido.id_mesa;

  INSERT INTO public.auditoria (id_usuario, n_tabla, accion, id_registro, valor_nuevo)
  VALUES (p_usuario, 'PEDIDO', 'CERRAR_MESA', p_pedido, 'Participantes finalizados, cuentas pagadas y platos listos');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_intentar_cerrar_mesa_participantes(
  p_pedido integer,
  p_usuario integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido;

  IF NOT FOUND OR v_pedido.id_mesa IS NULL OR v_pedido.mesa_liquidada THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.pedido_finalizado IS NOT TRUE
  )
     OR NOT EXISTS (
       SELECT 1 FROM public.cuenta_participante cp WHERE cp.id_pedido = p_pedido
     )
     OR EXISTS (
       SELECT 1 FROM public.cuenta_participante cp
       WHERE cp.id_pedido = p_pedido AND cp.estado_cuenta <> 'PAGADA'
     )
     OR EXISTS (
       SELECT 1
       FROM public.detalle_pedido dp
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = dp.id_cuenta AND cp.id_pedido = p_pedido
       WHERE dp.id_pedido = p_pedido
         AND dp.estado = 'A'
         AND dp.estado_preparacion IS DISTINCT FROM 'A'
         AND (
           dp.estado_preparacion IS DISTINCT FROM 'L'
           OR cp.id IS NULL
           OR cp.estado_cuenta <> 'PAGADA'
         )
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido_combo pc
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = pc.id_cuenta AND cp.id_pedido = p_pedido
       WHERE pc.id_pedido = p_pedido
         AND pc.estado = 'A'
         AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido otro
       WHERE otro.id_mesa = v_pedido.id_mesa
         AND otro.id_pedido <> p_pedido
         AND otro.estado = 'A'
         AND otro.anulado = 'N'
         AND otro.facturado = 'N'
     ) THEN
    RETURN;
  END IF;

  PERFORM public.fn_cerrar_mesa_cuentas_pagadas_mozo(p_pedido, p_usuario);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_intentar_cerrar_mesa_participantes(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_intentar_cerrar_mesa_participantes(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_cerrar_mesa_tras_ultimo_pago_participante()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_usuario integer;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = NEW.id_pedido;

  IF NOT FOUND
     OR v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(v.id_usuario, v_pedido.id_usuario)
  INTO v_usuario
  FROM public.venta v
  WHERE v.id_venta = NEW.id_venta;

  PERFORM public.fn_intentar_cerrar_mesa_participantes(
    NEW.id_pedido,
    COALESCE(v_usuario, v_pedido.id_usuario)
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_tras_ultimo_pago_participante()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_finalizar_pedido_participante(
  p_pedido integer,
  p_cliente integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  UPDATE public.pedido_participante
  SET pedido_finalizado = true,
      fecha_finalizacion = COALESCE(fecha_finalizacion, CURRENT_TIMESTAMP)
  WHERE id_pedido = p_pedido
    AND id_cliente = p_cliente;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  UPDATE public.pedido
  SET modo_pago_mesa = 'POR_CONSUMO'
  WHERE id_pedido = p_pedido
    AND modo_pago_mesa <> 'POR_CONSUMO';

  PERFORM public.fn_intentar_cerrar_mesa_participantes(p_pedido, v_pedido.id_usuario);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_finalizar_pedido_participante(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_finalizar_pedido_participante(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_finalizar_pedidos_mesa_caja(
  p_pedido integer,
  p_cliente integer DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_actualizados integer;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  UPDATE public.pedido_participante
  SET pedido_finalizado = true,
      fecha_finalizacion = COALESCE(fecha_finalizacion, CURRENT_TIMESTAMP)
  WHERE id_pedido = p_pedido
    AND (p_cliente IS NULL OR id_cliente = p_cliente)
    AND pedido_finalizado = false;

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  IF p_cliente IS NOT NULL AND v_actualizados = 0 AND NOT EXISTS (
    SELECT 1
    FROM public.pedido_participante
    WHERE id_pedido = p_pedido
      AND id_cliente = p_cliente
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  UPDATE public.pedido
  SET modo_pago_mesa = 'POR_CONSUMO'
  WHERE id_pedido = p_pedido
    AND modo_pago_mesa <> 'POR_CONSUMO';

  PERFORM public.fn_intentar_cerrar_mesa_participantes(p_pedido, v_pedido.id_usuario);
  RETURN v_actualizados;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_finalizar_pedidos_mesa_caja(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_finalizar_pedidos_mesa_caja(integer, integer)
  TO service_role;

NOTIFY pgrst, 'reload schema';