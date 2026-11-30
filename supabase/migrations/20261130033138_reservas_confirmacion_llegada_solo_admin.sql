CREATE OR REPLACE FUNCTION public.fn_registrar_llegada_reserva(
  p_reserva integer,
  p_canal character varying,
  p_usuario character varying,
  p_pc character varying
)
RETURNS SETOF public.reserva
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reserva public.reserva%ROWTYPE;
  v_ahora_lima timestamp without time zone := now() AT TIME ZONE 'America/Lima';
BEGIN
  IF p_canal IS NOT NULL AND p_canal NOT IN ('QR', 'MOZO') THEN
    RAISE EXCEPTION USING MESSAGE = 'CANAL_ATENCION_INVALIDO';
  END IF;

  SELECT * INTO v_reserva
  FROM public.reserva
  WHERE id_reserva = p_reserva
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_NOT_FOUND';
  END IF;
  IF v_reserva.situacion NOT IN ('P', 'C', 'A') THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_ESTADO_INVALIDO';
  END IF;
  IF v_reserva.id_mesa IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_SIN_MESA';
  END IF;
  IF v_reserva.f_reserva::date <> v_ahora_lima::date THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_FECHA_INVALIDA';
  END IF;
  IF v_reserva.f_llegada IS NULL THEN
    IF v_ahora_lima < v_reserva.f_reserva - interval '15 minutes' THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_LLEGADA_ANTICIPADA';
    END IF;
    IF v_ahora_lima > v_reserva.f_reserva
      + make_interval(mins => v_reserva.tolerancia_llegada_minutos::integer) THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_LLEGADA_TARDIA';
    END IF;
  END IF;

  PERFORM 1
  FROM public.mesa
  WHERE id_mesa = v_reserva.id_mesa
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_NOT_FOUND';
  END IF;

  UPDATE public.reserva
  SET situacion = 'A',
      f_llegada = COALESCE(f_llegada, now()),
      canal_atencion = COALESCE(p_canal, canal_atencion),
      usumod = p_usuario,
      pcmod = NULLIF(p_pc, ''),
      fecmod = now()
  WHERE id_reserva = p_reserva
  RETURNING * INTO v_reserva;

  RETURN NEXT v_reserva;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_registrar_llegada_reserva(
  integer, character varying, character varying, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_registrar_llegada_reserva(
  integer, character varying, character varying, character varying
) TO service_role;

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
  IF v_reserva.situacion <> 'A' OR v_reserva.f_llegada IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
  END IF;

  IF p_canal = 'MOZO' THEN
    IF v_reserva.id_mesa IS DISTINCT FROM p_mesa THEN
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
    IF v_reserva.id_mesa IS DISTINCT FROM p_mesa
      OR v_reserva.canal_atencion IS DISTINCT FROM 'QR' THEN
      RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
    END IF;
    RETURN QUERY SELECT v_reserva.id_reserva, v_reserva.id_mesa;
    RETURN;
  END IF;

  IF v_reserva.id_mesa IS NULL THEN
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
            OR otra.f_reserva <= (now() AT TIME ZONE 'America/Lima') + interval '135 minutes'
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

CREATE OR REPLACE FUNCTION public.fn_marcar_reservas_ausentes()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actualizadas integer;
  v_ahora_lima timestamp without time zone := now() AT TIME ZONE 'America/Lima';
BEGIN
  WITH vencidas AS (
    UPDATE public.reserva AS r
    SET situacion = 'N',
        f_ausente = v_ahora_lima,
        usumod = 'SISTEMA',
        pcmod = NULL,
        fecmod = now()
    WHERE r.estado = 'A'
      AND r.situacion IN ('P', 'C')
      AND r.f_llegada IS NULL
      AND v_ahora_lima > r.f_reserva
        + make_interval(mins => r.tolerancia_llegada_minutos::integer)
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS p
        WHERE p.id_reserva = r.id_reserva
          AND p.facturado = 'N'
          AND p.anulado = 'N'
          AND p.estado = 'A'
      )
    RETURNING r.id_reserva, r.id_mesa
  ),
  mesas_liberadas AS (
    UPDATE public.mesa AS m
    SET id_estadomesa = 1,
        usumod = 'SISTEMA',
        pcmod = NULL,
        fecmod = now()
    WHERE m.id_estadomesa = 3
      AND m.id_mesa IN (SELECT v.id_mesa FROM vencidas AS v WHERE v.id_mesa IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1
        FROM public.reserva AS r
        WHERE r.id_mesa = m.id_mesa
          AND r.estado = 'A'
          AND r.situacion IN ('C', 'A')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS p
        WHERE p.id_mesa = m.id_mesa
          AND p.facturado = 'N'
          AND p.anulado = 'N'
          AND p.estado = 'A'
      )
    RETURNING m.id_mesa
  )
  SELECT count(*)::integer
  INTO v_actualizadas
  FROM vencidas;

  RETURN v_actualizadas;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_marcar_reservas_ausentes()
  FROM PUBLIC, anon, authenticated, service_role;