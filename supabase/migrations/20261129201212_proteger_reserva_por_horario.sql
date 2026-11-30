CREATE OR REPLACE FUNCTION public.fn_reserva_mesa_protegida(
  p_mesa integer,
  p_cliente integer DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.reserva AS r
    WHERE r.id_mesa = p_mesa
      AND r.estado = 'A'
      AND (
        (
          r.situacion = 'C'
          AND r.f_reserva <= (now() AT TIME ZONE 'America/Lima') + interval '135 minutes'
          AND r.f_reserva + make_interval(mins => COALESCE(r.tolerancia_llegada_minutos, 15)::integer)
            >= (now() AT TIME ZONE 'America/Lima')
        )
        OR (
          r.situacion = 'A'
          AND r.f_llegada IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.pedido AS p WHERE p.id_reserva = r.id_reserva
          )
        )
      )
      AND NOT (
        p_cliente IS NOT DISTINCT FROM r.id_cliente
        AND r.situacion = 'A'
        AND r.f_llegada IS NOT NULL
        AND r.canal_atencion = 'QR'
      )
  );
$$;

REVOKE ALL ON FUNCTION public.fn_reserva_mesa_protegida(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reserva_mesa_protegida(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_validar_mesa_reserva_intervalo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_mesa public.mesa%ROWTYPE;
  v_ahora_lima timestamp without time zone := now() AT TIME ZONE 'America/Lima';
BEGIN
  IF NEW.id_mesa IS NULL OR NEW.estado <> 'A' OR NEW.situacion NOT IN ('C', 'A') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id_mesa IS NOT DISTINCT FROM OLD.id_mesa
      AND NEW.f_reserva IS NOT DISTINCT FROM OLD.f_reserva
      AND NEW.n_personas IS NOT DISTINCT FROM OLD.n_personas
      AND NEW.situacion IS NOT DISTINCT FROM OLD.situacion THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT m.* INTO v_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = NEW.id_mesa
  FOR UPDATE;

  IF NOT FOUND OR v_mesa.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF v_mesa.capacidad < NEW.n_personas THEN
    RAISE EXCEPTION USING MESSAGE = 'CAPACIDAD_INSUFICIENTE';
  END IF;
  IF v_mesa.id_estadomesa IN (4, 5) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF NEW.f_reserva - interval '135 minutes' <= v_ahora_lima
    AND v_mesa.id_estadomesa NOT IN (1, 3) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.reserva AS otra
    WHERE otra.id_mesa = NEW.id_mesa
      AND otra.id_reserva <> NEW.id_reserva
      AND otra.estado = 'A'
      AND otra.situacion IN ('C', 'A')
      AND abs(extract(epoch FROM (otra.f_reserva - NEW.f_reserva))) / 60 < 135
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS pagado
        WHERE pagado.id_reserva = otra.id_reserva
          AND pagado.facturado = 'S'
          AND pagado.anulado = 'N'
          AND pagado.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_mesa_reserva_intervalo ON public.reserva;
CREATE TRIGGER trg_validar_mesa_reserva_intervalo
BEFORE INSERT OR UPDATE OF id_mesa, f_reserva, n_personas, situacion, estado
ON public.reserva
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_mesa_reserva_intervalo();

CREATE OR REPLACE FUNCTION public.fn_actualizar_mesas_protegidas_reserva()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ahora_lima timestamp without time zone := now() AT TIME ZONE 'America/Lima';
  v_actualizadas integer := 0;
  v_liberadas integer := 0;
BEGIN
  UPDATE public.mesa AS m
  SET id_estadomesa = 3,
      usumod = 'SISTEMA',
      pcmod = NULL,
      fecmod = now()
  WHERE m.estado = 'A'
    AND m.id_estadomesa = 1
    AND EXISTS (
      SELECT 1
      FROM public.reserva AS r
      WHERE r.id_mesa = m.id_mesa
        AND r.estado = 'A'
        AND (
          (
            r.situacion = 'C'
            AND r.f_reserva <= v_ahora_lima + interval '135 minutes'
            AND r.f_reserva
              + make_interval(mins => COALESCE(r.tolerancia_llegada_minutos, 15)::integer)
              >= v_ahora_lima
          )
          OR (
            r.situacion = 'A'
            AND r.f_llegada IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM public.pedido AS p WHERE p.id_reserva = r.id_reserva
            )
          )
        )
    );
  GET DIAGNOSTICS v_actualizadas = ROW_COUNT;

  UPDATE public.mesa AS m
  SET id_estadomesa = 1,
      usumod = 'SISTEMA',
      pcmod = NULL,
      fecmod = now()
  WHERE m.id_estadomesa = 3
    AND NOT EXISTS (
      SELECT 1
      FROM public.pedido AS p
      WHERE p.id_mesa = m.id_mesa
        AND p.facturado = 'N'
        AND p.anulado = 'N'
        AND p.estado = 'A'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.reserva AS r
      WHERE r.id_mesa = m.id_mesa
        AND r.estado = 'A'
        AND (
          (
            r.situacion = 'C'
            AND r.f_reserva <= v_ahora_lima + interval '135 minutes'
            AND r.f_reserva
              + make_interval(mins => COALESCE(r.tolerancia_llegada_minutos, 15)::integer)
              >= v_ahora_lima
          )
          OR (
            r.situacion = 'A'
            AND r.f_llegada IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM public.pedido AS p WHERE p.id_reserva = r.id_reserva
            )
          )
        )
    );
  GET DIAGNOSTICS v_liberadas = ROW_COUNT;

  RETURN v_actualizadas + v_liberadas;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_actualizar_mesas_protegidas_reserva()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_mesas_protegidas_reserva()
  TO service_role;

SELECT public.fn_actualizar_mesas_protegidas_reserva();

CREATE OR REPLACE FUNCTION public.fn_elegir_canal_reserva_cliente(
  p_reserva integer,
  p_cliente integer,
  p_mesa integer,
  p_canal character varying
)
RETURNS TABLE (id_reserva integer, id_mesa integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reserva public.reserva%ROWTYPE;
  v_mesa public.mesa%ROWTYPE;
  v_mesa_anterior integer;
  v_ahora_lima timestamp without time zone := now() AT TIME ZONE 'America/Lima';
BEGIN
  IF p_canal IS NULL OR p_canal NOT IN ('QR', 'MOZO') THEN
    RAISE EXCEPTION USING MESSAGE = 'CANAL_ATENCION_INVALIDO';
  END IF;

  SELECT r.* INTO v_reserva
  FROM public.reserva AS r
  WHERE r.id_reserva = p_reserva
    AND r.id_cliente = p_cliente
    AND r.estado = 'A'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_NOT_FOUND';
  END IF;

  IF p_canal = 'MOZO' THEN
    IF v_reserva.situacion <> 'A'
      OR v_reserva.f_llegada IS NULL
      OR v_reserva.id_mesa IS DISTINCT FROM p_mesa THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
    END IF;
    IF v_reserva.canal_atencion IS NOT NULL AND v_reserva.canal_atencion <> p_canal THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_CANAL_YA_ELEGIDO';
    END IF;
    UPDATE public.reserva
    SET canal_atencion = p_canal,
        usumod = 'CLIENTE',
        pcmod = NULL,
        fecmod = now()
    WHERE public.reserva.id_reserva = p_reserva;
    RETURN QUERY SELECT v_reserva.id_reserva, v_reserva.id_mesa;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido AS p
    WHERE p.id_reserva = p_reserva
      AND p.facturado = 'N'
      AND p.anulado = 'N'
      AND p.estado = 'A'
  ) THEN
    IF v_reserva.situacion <> 'A'
      OR v_reserva.f_llegada IS NULL
      OR v_reserva.id_mesa IS DISTINCT FROM p_mesa
      OR v_reserva.canal_atencion IS DISTINCT FROM 'QR' THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
    END IF;
    RETURN QUERY SELECT v_reserva.id_reserva, v_reserva.id_mesa;
    RETURN;
  END IF;

  IF v_reserva.situacion NOT IN ('C', 'A')
    OR v_reserva.id_mesa IS NULL
    OR v_reserva.f_reserva - interval '15 minutes' > v_ahora_lima
    OR v_reserva.f_reserva
      + make_interval(mins => COALESCE(v_reserva.tolerancia_llegada_minutos, 15)::integer)
      < v_ahora_lima THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
  END IF;

  IF v_reserva.canal_atencion IS NOT NULL AND v_reserva.canal_atencion <> 'QR' THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CANAL_YA_ELEGIDO';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pedido AS p
    WHERE p.id_reserva = p_reserva
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
  END IF;

  v_mesa_anterior := v_reserva.id_mesa;
  PERFORM 1
  FROM public.mesa AS m
  WHERE m.id_mesa IN (v_mesa_anterior, p_mesa)
  ORDER BY m.id_mesa
  FOR UPDATE;

  SELECT m.* INTO v_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = p_mesa;

  IF NOT FOUND OR v_mesa.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF v_mesa.capacidad < v_reserva.n_personas THEN
    RAISE EXCEPTION USING MESSAGE = 'CAPACIDAD_INSUFICIENTE';
  END IF;
  IF p_mesa = v_mesa_anterior THEN
    IF v_mesa.id_estadomesa NOT IN (1, 3) THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
    END IF;
  ELSIF v_mesa.id_estadomesa <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.pedido AS p
    WHERE p.id_mesa = p_mesa
      AND p.facturado = 'N'
      AND p.anulado = 'N'
      AND p.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.reserva AS otra
    WHERE otra.id_mesa = p_mesa
      AND otra.id_reserva <> p_reserva
      AND otra.estado = 'A'
      AND otra.situacion IN ('C', 'A')
      AND abs(extract(epoch FROM (otra.f_reserva - v_reserva.f_reserva))) / 60 < 135
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS pagado
        WHERE pagado.id_reserva = otra.id_reserva
          AND pagado.facturado = 'S'
          AND pagado.anulado = 'N'
          AND pagado.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  UPDATE public.mesa
  SET id_estadomesa = 3,
      usumod = 'CLIENTE',
      pcmod = NULL,
      fecmod = now()
  WHERE public.mesa.id_mesa = p_mesa
    AND public.mesa.id_estadomesa = 1;

  UPDATE public.reserva
  SET id_mesa = p_mesa,
      situacion = 'A',
      f_llegada = COALESCE(f_llegada, now()),
      canal_atencion = 'QR',
      usumod = 'CLIENTE',
      pcmod = NULL,
      fecmod = now()
  WHERE public.reserva.id_reserva = p_reserva;

  IF v_mesa_anterior <> p_mesa THEN
    UPDATE public.mesa AS m
    SET id_estadomesa = 1,
        usumod = 'CLIENTE',
        pcmod = NULL,
        fecmod = now()
    WHERE m.id_mesa = v_mesa_anterior
      AND m.id_estadomesa = 3
      AND NOT EXISTS (
        SELECT 1
        FROM public.reserva AS otra
        WHERE otra.id_mesa = m.id_mesa
          AND otra.id_reserva <> p_reserva
          AND otra.estado = 'A'
          AND otra.situacion IN ('C', 'A')
          AND (
            otra.situacion = 'A'
            OR otra.f_reserva <= v_ahora_lima + interval '135 minutes'
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.pedido AS p
        WHERE p.id_mesa = m.id_mesa
          AND p.facturado = 'N'
          AND p.anulado = 'N'
          AND p.estado = 'A'
      );
  END IF;

  RETURN QUERY SELECT p_reserva, p_mesa;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_elegir_canal_reserva_cliente(
  integer, integer, integer, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_elegir_canal_reserva_cliente(
  integer, integer, integer, character varying
) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_abrir_pedido_validado(
  p_tipo integer,
  p_usuario integer,
  p_mesa integer,
  p_cliente integer,
  p_empleado integer,
  p_comensales integer,
  p_obs character varying
)
RETURNS TABLE (o_id integer, o_num character varying)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_mesa integer;
  v_id integer;
  v_num character varying;
BEGIN
  IF p_mesa IS NOT NULL THEN
    SELECT m.id_mesa INTO v_id_mesa
    FROM public.mesa AS m
    WHERE m.id_mesa = p_mesa
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
    END IF;
    IF public.fn_reserva_mesa_protegida(p_mesa, p_cliente) THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_REQUIERE_ID';
    END IF;
  END IF;

  CALL public.usp_abrir_pedido(
    p_tipo, p_usuario, p_mesa, p_cliente, p_empleado,
    p_comensales, p_obs, v_id, v_num
  );
  RETURN QUERY SELECT v_id, v_num;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_abrir_o_unirse_comanda_qr(
  p_tipo integer,
  p_usuario integer,
  p_mesa integer,
  p_cliente integer,
  p_comensales integer,
  p_obs character varying
)
RETURNS TABLE (id_pedido integer, numero_pedido character varying, es_nuevo boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_mesa integer;
  v_id integer;
  v_num character varying;
  v_estado_mesa character varying;
  v_es_participante boolean;
BEGIN
  SELECT pd.id_pedido, pd.numero_pedido
  INTO v_id, v_num
  FROM public.pedido AS pd
  WHERE pd.id_mesa = p_mesa
    AND pd.facturado = 'N'
    AND pd.anulado = 'N'
    AND pd.estado = 'A'
  ORDER BY pd.f_pedido DESC, pd.id_pedido DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    SELECT true INTO v_es_participante
    FROM public.pedido_participante AS pp
    WHERE pp.id_pedido = v_id AND pp.id_cliente = p_cliente;
    IF NOT FOUND THEN
      SELECT em.descripcion INTO v_estado_mesa
      FROM public.mesa AS m
      JOIN public.estado_mesa AS em ON em.id_estadomesa = m.id_estadomesa
      WHERE m.id_mesa = p_mesa;
      IF v_estado_mesa = 'POR COBRAR' THEN
        RAISE EXCEPTION USING MESSAGE = 'MESA_POR_COBRAR';
      END IF;
    END IF;
    PERFORM public.fn_registrar_participante_comanda(v_id, p_cliente);
    RETURN QUERY SELECT v_id, v_num, false;
    RETURN;
  END IF;

  SELECT m.id_mesa INTO v_id_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = p_mesa
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.pedido AS pd
    WHERE pd.id_mesa = p_mesa
      AND pd.facturado = 'N'
      AND pd.anulado = 'N'
      AND pd.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF public.fn_reserva_mesa_protegida(p_mesa, p_cliente) THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_REQUIERE_ID';
  END IF;

  CALL public.usp_abrir_pedido(
    p_tipo, p_usuario, p_mesa, p_cliente, NULL, p_comensales, p_obs, v_id, v_num
  );
  PERFORM public.fn_registrar_participante_comanda(v_id, p_cliente);
  RETURN QUERY SELECT v_id, v_num, true;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_abrir_o_unirse_comanda_cliente_seguro(
  p_tipo integer,
  p_usuario integer,
  p_mesa integer,
  p_cliente integer,
  p_comensales integer,
  p_obs character varying
)
RETURNS TABLE (id_pedido integer, numero_pedido character varying, es_nuevo boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado_mesa integer;
BEGIN
  SELECT m.id_estadomesa INTO v_estado_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = p_mesa
  FOR UPDATE;
  IF NOT FOUND OR v_estado_mesa IN (4, 5) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.fn_abrir_o_unirse_comanda_qr(
    p_tipo, p_usuario, p_mesa, p_cliente, p_comensales, p_obs
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_abrir_comanda_reserva_qr(
  p_tipo integer,
  p_usuario integer,
  p_mesa integer,
  p_cliente integer,
  p_comensales integer,
  p_obs character varying
)
RETURNS TABLE (id_pedido integer, numero_pedido character varying, es_nuevo boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reserva_id integer;
  v_result record;
BEGIN
  SELECT r.id_reserva INTO v_reserva_id
  FROM public.reserva AS r
  WHERE r.id_mesa = p_mesa
    AND r.id_cliente = p_cliente
    AND r.estado = 'A'
    AND r.situacion IN ('C', 'A')
    AND r.f_reserva::date = (now() AT TIME ZONE 'America/Lima')::date
  ORDER BY r.f_reserva DESC, r.id_reserva DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY
    SELECT * FROM public.fn_abrir_o_unirse_comanda_qr(
      p_tipo, p_usuario, p_mesa, p_cliente, p_comensales, p_obs
    );
    RETURN;
  END IF;

  PERFORM * FROM public.fn_elegir_canal_reserva_cliente(
    v_reserva_id, p_cliente, p_mesa, 'QR'
  );
  SELECT * INTO v_result
  FROM public.fn_abrir_o_unirse_comanda_qr(
    p_tipo, p_usuario, p_mesa, p_cliente, p_comensales, p_obs
  );

  UPDATE public.pedido
  SET id_reserva = v_reserva_id
  WHERE public.pedido.id_pedido = v_result.id_pedido
    AND (public.pedido.id_reserva IS NULL OR public.pedido.id_reserva = v_reserva_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_RESERVA_LINK_FAIL';
  END IF;

  RETURN QUERY SELECT v_result.id_pedido, v_result.numero_pedido, v_result.es_nuevo;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_abrir_comanda_reserva_cliente(
  p_reserva integer,
  p_cliente integer,
  p_tipo integer,
  p_usuario integer,
  p_obs character varying
)
RETURNS TABLE (id_pedido integer, numero_pedido character varying, es_nuevo boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reserva public.reserva%ROWTYPE;
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa integer;
  v_result record;
BEGIN
  SELECT r.* INTO v_reserva
  FROM public.reserva AS r
  WHERE r.id_reserva = p_reserva
    AND r.estado = 'A'
    AND (
      r.id_cliente = p_cliente
      OR EXISTS (
        SELECT 1
        FROM public.pedido AS participante_pedido
        JOIN public.pedido_participante AS pp
          ON pp.id_pedido = participante_pedido.id_pedido
        WHERE participante_pedido.id_reserva = r.id_reserva
          AND pp.id_cliente = p_cliente
          AND participante_pedido.facturado = 'N'
          AND participante_pedido.anulado = 'N'
          AND participante_pedido.estado = 'A'
      )
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_NOT_FOUND';
  END IF;
  IF v_reserva.situacion <> 'A'
    OR v_reserva.f_llegada IS NULL
    OR v_reserva.id_mesa IS NULL
    OR v_reserva.f_reserva::date <> (now() AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
  END IF;

  SELECT p.* INTO v_pedido
  FROM public.pedido AS p
  WHERE p.id_reserva = p_reserva
  ORDER BY p.id_pedido DESC
  LIMIT 1;
  IF FOUND THEN
    RETURN QUERY SELECT v_pedido.id_pedido, v_pedido.numero_pedido, false;
    RETURN;
  END IF;

  IF v_reserva.id_cliente <> p_cliente
    OR v_reserva.canal_atencion IS DISTINCT FROM 'QR' THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_COMANDA_NO_DISPONIBLE';
  END IF;

  SELECT m.id_estadomesa INTO v_estado_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = v_reserva.id_mesa
  FOR UPDATE;
  IF NOT FOUND OR v_estado_mesa NOT IN (1, 3) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.reserva AS otra
    WHERE otra.id_mesa = v_reserva.id_mesa
      AND otra.id_reserva <> v_reserva.id_reserva
      AND otra.estado = 'A'
      AND otra.situacion IN ('C', 'A')
      AND abs(extract(epoch FROM (otra.f_reserva - v_reserva.f_reserva))) / 60 < 135
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS pagado
        WHERE pagado.id_reserva = otra.id_reserva
          AND pagado.facturado = 'S'
          AND pagado.anulado = 'N'
          AND pagado.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.pedido AS p
    WHERE p.id_mesa = v_reserva.id_mesa
      AND p.facturado = 'N'
      AND p.anulado = 'N'
      AND p.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  IF v_estado_mesa = 3 THEN
    UPDATE public.mesa
    SET id_estadomesa = 1,
        usumod = 'CLIENTE',
        pcmod = NULL,
        fecmod = now()
    WHERE public.mesa.id_mesa = v_reserva.id_mesa;
  END IF;

  SELECT * INTO v_result
  FROM public.fn_abrir_o_unirse_comanda_qr(
    p_tipo,
    p_usuario,
    v_reserva.id_mesa,
    p_cliente,
    v_reserva.n_personas,
    COALESCE(p_obs, v_reserva.observacion, '')
  );

  UPDATE public.pedido AS p
  SET id_reserva = v_reserva.id_reserva,
      usumod = 'CLIENTE',
      pcmod = NULL,
      fecmod = now()
  WHERE p.id_pedido = v_result.id_pedido
    AND (p.id_reserva IS NULL OR p.id_reserva = v_reserva.id_reserva);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_RESERVA_LINK_FAIL';
  END IF;

  UPDATE public.mesa
  SET id_estadomesa = 2,
      usumod = 'CLIENTE',
      pcmod = NULL,
      fecmod = now()
  WHERE public.mesa.id_mesa = v_reserva.id_mesa;

  RETURN QUERY SELECT v_result.id_pedido, v_result.numero_pedido, v_result.es_nuevo;
END;
$$;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname = 'reservas-proteger-mesas'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'reservas-proteger-mesas',
    '* * * * *',
    'SELECT public.fn_actualizar_mesas_protegidas_reserva();'
  );
END;
$$;

NOTIFY pgrst, 'reload schema';