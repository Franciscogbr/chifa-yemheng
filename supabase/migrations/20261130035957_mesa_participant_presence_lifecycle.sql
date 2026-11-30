ALTER TABLE public.pedido_participante
  ADD COLUMN IF NOT EXISTS fecha_ultima_actividad timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS fecha_salida timestamptz;

CREATE INDEX IF NOT EXISTS ix_pedido_participante_presencia_activa
  ON public.pedido_participante (fecha_ultima_actividad, id_pedido)
  WHERE fecha_salida IS NULL;

UPDATE public.pedido_participante pp
SET fecha_salida = CURRENT_TIMESTAMP,
    pedido_finalizado = true,
    fecha_finalizacion = COALESCE(pp.fecha_finalizacion, CURRENT_TIMESTAMP)
FROM public.pedido p
JOIN public.cuenta_participante cp ON cp.id_pedido = p.id_pedido
WHERE pp.id_pedido = p.id_pedido
  AND pp.id_cliente = cp.id_cliente
  AND p.canal_origen = 'QR'
  AND cp.estado_cuenta = 'PAGADA'
  AND pp.fecha_salida IS NULL;

CREATE OR REPLACE FUNCTION public.fn_participante_tiene_consumo(
  p_pedido integer,
  p_cliente integer
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    JOIN public.pedido p ON p.id_pedido = dp.id_pedido
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
      AND (
        dp.id_cliente = p_cliente
        OR (dp.id_cliente IS NULL AND p.id_cliente = p_cliente)
      )
  )
  OR EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    JOIN public.pedido p ON p.id_pedido = pc.id_pedido
    WHERE pc.id_pedido = p_pedido
      AND pc.estado = 'A'
      AND (
        pc.id_cliente = p_cliente
        OR (pc.id_cliente IS NULL AND p.id_cliente = p_cliente)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_registrar_participante_comanda(
  p_pedido integer,
  p_cliente integer
)
RETURNS TABLE(
  organizador_cliente_id integer,
  es_organizador boolean,
  modo_pago_mesa character varying
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_es_organizador boolean;
  v_fecha_salida timestamptz;
  v_organizador integer;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND OR v_pedido.facturado = 'S' OR v_pedido.anulado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.cliente
    WHERE id_cliente = p_cliente
      AND estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  IF v_pedido.id_mesa IS NOT NULL THEN
    SELECT em.descripcion
    INTO v_estado_mesa
    FROM public.mesa m
    JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
    WHERE m.id_mesa = v_pedido.id_mesa
    FOR UPDATE OF m;
  END IF;

  SELECT pp.es_organizador, pp.fecha_salida
  INTO v_es_organizador, v_fecha_salida
  FROM public.pedido_participante pp
  WHERE pp.id_pedido = p_pedido
    AND pp.id_cliente = p_cliente;

  IF FOUND THEN
    IF v_fecha_salida IS NOT NULL
       OR EXISTS (
         SELECT 1
         FROM public.cuenta_participante cp
         WHERE cp.id_pedido = p_pedido
           AND cp.id_cliente = p_cliente
           AND cp.estado_cuenta = 'PAGADA'
       ) THEN
      RAISE EXCEPTION USING MESSAGE = 'PARTICIPANTE_RETIRADO';
    END IF;

    UPDATE public.pedido_participante
    SET fecha_ultima_actividad = CURRENT_TIMESTAMP
    WHERE id_pedido = p_pedido
      AND id_cliente = p_cliente
      AND fecha_salida IS NULL;
  ELSE
    IF NOT v_pedido.acepta_participantes THEN
      RAISE EXCEPTION USING MESSAGE = 'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES';
    END IF;
    IF v_estado_mesa = 'POR COBRAR' THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_POR_COBRAR';
    END IF;

    v_es_organizador := NOT EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
    );

    INSERT INTO public.pedido_participante (id_pedido, id_cliente, es_organizador)
    VALUES (p_pedido, p_cliente, v_es_organizador)
    ON CONFLICT (id_pedido, id_cliente) DO NOTHING;

    SELECT pp.es_organizador, pp.fecha_salida
    INTO v_es_organizador, v_fecha_salida
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.id_cliente = p_cliente;

    IF v_fecha_salida IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'PARTICIPANTE_RETIRADO';
    END IF;

    UPDATE public.pedido_participante
    SET fecha_ultima_actividad = CURRENT_TIMESTAMP
    WHERE id_pedido = p_pedido
      AND id_cliente = p_cliente;
  END IF;

  IF v_pedido.canal_origen = 'QR' AND v_pedido.modo_pago_mesa <> 'POR_CONSUMO' THEN
    UPDATE public.pedido
    SET modo_pago_mesa = 'POR_CONSUMO'
    WHERE id_pedido = p_pedido;
    v_pedido.modo_pago_mesa := 'POR_CONSUMO';
  END IF;

  SELECT pp.id_cliente
  INTO v_organizador
  FROM public.pedido_participante pp
  WHERE pp.id_pedido = p_pedido
    AND pp.es_organizador;

  IF v_organizador IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;

  RETURN QUERY
  SELECT v_organizador, COALESCE(v_es_organizador, false), v_pedido.modo_pago_mesa;
END;
$$;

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
    OR EXISTS (
      SELECT 1
      FROM public.pedido p
      JOIN public.pedido_participante pp ON pp.id_pedido = p.id_pedido
      WHERE p.id_pedido = NEW.id_pedido
        AND p.canal_origen = 'QR'
        AND pp.id_cliente = NEW.id_cliente
        AND pp.fecha_salida IS NOT NULL
    )
    OR EXISTS (
      SELECT 1
      FROM public.pedido p
      JOIN public.cuenta_participante cp ON cp.id_pedido = p.id_pedido
      WHERE p.id_pedido = NEW.id_pedido
        AND p.canal_origen = 'QR'
        AND cp.id_cliente = NEW.id_cliente
        AND cp.estado_cuenta = 'PAGADA'
    )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_retirar_participante_mesa(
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
  v_fecha_salida timestamptz;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.canal_origen <> 'QR'
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  SELECT pp.fecha_salida
  INTO v_fecha_salida
  FROM public.pedido_participante pp
  WHERE pp.id_pedido = p_pedido
    AND pp.id_cliente = p_cliente
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;
  IF v_fecha_salida IS NOT NULL THEN
    RETURN;
  END IF;
  IF public.fn_participante_tiene_consumo(p_pedido, p_cliente) THEN
    RAISE EXCEPTION USING MESSAGE = 'TIENE_CONSUMO';
  END IF;

  UPDATE public.pedido_participante
  SET fecha_salida = CURRENT_TIMESTAMP,
      fecha_ultima_actividad = CURRENT_TIMESTAMP
  WHERE id_pedido = p_pedido
    AND id_cliente = p_cliente
    AND fecha_salida IS NULL;

  PERFORM public.fn_intentar_cerrar_mesa_participantes(p_pedido, v_pedido.id_usuario);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_puede_cerrar_mesa_participantes(p_pedido integer)
RETURNS boolean
LANGUAGE plpgsql
STABLE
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

  IF NOT FOUND
     OR v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada
     OR (v_pedido.canal_origen = 'PRESENCIAL' AND v_pedido.modo_pago_mesa <> 'POR_CONSUMO') THEN
    RETURN false;
  END IF;

  IF v_pedido.canal_origen = 'PRESENCIAL'
     AND NOT EXISTS (
       SELECT 1
       FROM public.cuenta_participante cp
       WHERE cp.id_pedido = p_pedido
     ) THEN
    RETURN false;
  END IF;

  IF (
    v_pedido.canal_origen = 'QR'
    AND EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
        AND pp.fecha_salida IS NULL
    )
  ) OR (
    v_pedido.canal_origen <> 'QR'
    AND EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
        AND pp.pedido_finalizado IS NOT TRUE
    )
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
      AND cp.estado_cuenta <> 'PAGADA'
      AND (
        COALESCE((
          SELECT SUM(dp.sub_total)
          FROM public.detalle_pedido dp
          WHERE dp.id_cuenta = cp.id
            AND dp.id_pedido = p_pedido
            AND dp.estado = 'A'
            AND dp.estado_preparacion <> 'A'
        ), 0)
        + COALESCE((
          SELECT SUM(pc.subtotal)
          FROM public.pedido_combo pc
          WHERE pc.id_cuenta = cp.id
            AND pc.id_pedido = p_pedido
            AND pc.estado = 'A'
        ), 0)
      ) > 0
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = dp.id_cuenta
      AND cp.id_pedido = p_pedido
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND (
        dp.estado_preparacion IS DISTINCT FROM 'L'
        OR (
          dp.es_cortesia IS DISTINCT FROM 'S'
          AND COALESCE(dp.sub_total, dp.precio_unitario * dp.cantidad - dp.descuento, 0) > 0
          AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
        )
      )
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = pc.id_cuenta
      AND cp.id_pedido = p_pedido
    WHERE pc.id_pedido = p_pedido
      AND pc.estado = 'A'
      AND pc.subtotal > 0
      AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido otro
    WHERE otro.id_mesa = v_pedido.id_mesa
      AND otro.id_pedido <> p_pedido
      AND otro.estado = 'A'
      AND otro.anulado = 'N'
      AND otro.facturado = 'N'
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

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

  IF NOT FOUND OR v_pedido.id_mesa IS NULL OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  SELECT em.descripcion
  INTO v_estado_mesa
  FROM public.mesa m
  JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa
  FOR UPDATE OF m;

  IF v_estado_mesa IS NULL
     OR v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR')
     OR NOT public.fn_puede_cerrar_mesa_participantes(p_pedido) THEN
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
  VALUES (
    p_usuario,
    'PEDIDO',
    'CERRAR_MESA',
    p_pedido,
    'Participantes retirados, cuentas pagadas y platos listos'
  );
END;
$$;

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
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.mesa_liquidada
     OR NOT public.fn_puede_cerrar_mesa_participantes(p_pedido) THEN
    RETURN;
  END IF;

  PERFORM public.fn_cerrar_mesa_cuentas_pagadas_mozo(p_pedido, p_usuario);
END;
$$;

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
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada
     OR (v_pedido.canal_origen = 'PRESENCIAL' AND v_pedido.modo_pago_mesa <> 'POR_CONSUMO') THEN
    RETURN NEW;
  END IF;

  IF v_pedido.canal_origen = 'QR' THEN
    UPDATE public.pedido_participante
    SET fecha_salida = COALESCE(fecha_salida, CURRENT_TIMESTAMP),
        fecha_ultima_actividad = CURRENT_TIMESTAMP,
        pedido_finalizado = true,
        fecha_finalizacion = COALESCE(fecha_finalizacion, CURRENT_TIMESTAMP)
    WHERE id_pedido = NEW.id_pedido
      AND id_cliente = NEW.id_cliente;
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

CREATE OR REPLACE FUNCTION public.fn_liberar_presencia_qr_vencida()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido_id integer;
  v_actualizados integer;
  v_total integer := 0;
BEGIN
  FOR v_pedido_id IN
    SELECT DISTINCT pp.id_pedido
    FROM public.pedido_participante pp
    JOIN public.pedido p ON p.id_pedido = pp.id_pedido
    WHERE p.canal_origen = 'QR'
      AND p.estado = 'A'
      AND p.facturado = 'N'
      AND p.anulado = 'N'
      AND pp.fecha_salida IS NULL
      AND pp.fecha_ultima_actividad < CURRENT_TIMESTAMP - INTERVAL '5 minutes'
      AND NOT public.fn_participante_tiene_consumo(pp.id_pedido, pp.id_cliente)
    ORDER BY pp.id_pedido
    LIMIT 100
  LOOP
    PERFORM 1
    FROM public.pedido
    WHERE id_pedido = v_pedido_id
    FOR UPDATE SKIP LOCKED;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    UPDATE public.pedido_participante pp
    SET fecha_salida = CURRENT_TIMESTAMP
    WHERE pp.id_pedido = v_pedido_id
      AND pp.fecha_salida IS NULL
      AND pp.fecha_ultima_actividad < CURRENT_TIMESTAMP - INTERVAL '5 minutes'
      AND NOT public.fn_participante_tiene_consumo(pp.id_pedido, pp.id_cliente);

    GET DIAGNOSTICS v_actualizados = ROW_COUNT;
    v_total := v_total + v_actualizados;

    IF v_actualizados > 0 THEN
      PERFORM public.fn_intentar_cerrar_mesa_participantes(
        v_pedido_id,
        (SELECT p.id_usuario FROM public.pedido p WHERE p.id_pedido = v_pedido_id)
      );
    END IF;
  END LOOP;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_participante_tiene_consumo(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_participante_tiene_consumo(integer, integer)
  TO service_role, postgres;

REVOKE ALL ON FUNCTION public.fn_retirar_participante_mesa(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_retirar_participante_mesa(integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.fn_puede_cerrar_mesa_participantes(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_puede_cerrar_mesa_participantes(integer)
  TO service_role, postgres;

REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.fn_intentar_cerrar_mesa_participantes(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_intentar_cerrar_mesa_participantes(integer, integer)
  TO service_role, postgres;

REVOKE ALL ON FUNCTION public.fn_liberar_presencia_qr_vencida()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_liberar_presencia_qr_vencida()
  TO service_role, postgres;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname = 'liberar-presencia-qr-vencida'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'liberar-presencia-qr-vencida',
    '* * * * *',
    'SELECT public.fn_liberar_presencia_qr_vencida();'
  );
END;
$$;

NOTIFY pgrst, 'reload schema';