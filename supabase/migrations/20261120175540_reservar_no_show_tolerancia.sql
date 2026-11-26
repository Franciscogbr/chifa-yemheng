ALTER TABLE public.reserva
  ADD COLUMN IF NOT EXISTS tolerancia_llegada_minutos smallint NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS f_ausente timestamp without time zone;

ALTER TABLE public.reserva
  DROP CONSTRAINT IF EXISTS ck_reserva_sit;

ALTER TABLE public.reserva
  ADD CONSTRAINT ck_reserva_sit
  CHECK (situacion = ANY (ARRAY['P'::bpchar, 'C'::bpchar, 'A'::bpchar, 'X'::bpchar, 'N'::bpchar]));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_reserva_tolerancia_llegada'
      AND conrelid = 'public.reserva'::regclass
  ) THEN
    ALTER TABLE public.reserva
      ADD CONSTRAINT ck_reserva_tolerancia_llegada
      CHECK (tolerancia_llegada_minutos BETWEEN 0 AND 60);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.reserva_configuracion (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tolerancia_llegada_minutos smallint NOT NULL DEFAULT 15
    CHECK (tolerancia_llegada_minutos BETWEEN 0 AND 60),
  actualizado_por character varying(100) NOT NULL DEFAULT 'SISTEMA',
  actualizado_en timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.reserva_configuracion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reserva_configuracion FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.reserva_configuracion TO service_role;

INSERT INTO public.reserva_configuracion (id, tolerancia_llegada_minutos)
VALUES (1, 15)
ON CONFLICT (id) DO NOTHING;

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
  IF v_reserva.situacion NOT IN ('C', 'A') THEN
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

CREATE OR REPLACE FUNCTION public.fn_unirse_comanda_reserva_qr(
  p_mesa integer,
  p_cliente integer
)
RETURNS TABLE (id_reserva integer, id_pedido integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reserva_id integer;
  v_pedido_id integer;
BEGIN
  SELECT r.id_reserva, p.id_pedido
  INTO v_reserva_id, v_pedido_id
  FROM public.reserva AS r
  JOIN public.pedido AS p ON p.id_reserva = r.id_reserva
  WHERE r.id_mesa = p_mesa
    AND r.estado = 'A'
    AND r.situacion = 'A'
    AND r.f_llegada IS NOT NULL
    AND r.canal_atencion = 'QR'
    AND r.f_reserva::date = (now() AT TIME ZONE 'America/Lima')::date
    AND p.facturado = 'N'
    AND p.anulado = 'N'
    AND p.estado = 'A'
  ORDER BY r.f_llegada DESC, r.id_reserva DESC
  LIMIT 1
  FOR UPDATE OF r, p;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_COMANDA_NO_DISPONIBLE';
  END IF;

  PERFORM public.fn_registrar_participante_comanda(v_pedido_id, p_cliente);
  RETURN QUERY SELECT v_reserva_id, v_pedido_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_unirse_comanda_reserva_qr(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_unirse_comanda_reserva_qr(integer, integer)
  TO service_role;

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
  v_pedido_id integer;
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

  IF v_reserva.id_cliente <> p_cliente THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_COMANDA_NO_DISPONIBLE';
  END IF;
  IF v_reserva.canal_atencion IS DISTINCT FROM 'QR' THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CONTINUAR_NO_DISPONIBLE';
  END IF;

  SELECT p.id_pedido INTO v_pedido_id
  FROM public.pedido AS p
  WHERE p.id_mesa = v_reserva.id_mesa
    AND p.facturado = 'N'
    AND p.anulado = 'N'
    AND p.estado = 'A'
  ORDER BY p.f_pedido DESC, p.id_pedido DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  SELECT m.id_estadomesa INTO v_estado_mesa
  FROM public.mesa AS m
  WHERE m.id_mesa = v_reserva.id_mesa
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_NOT_FOUND';
  END IF;
  IF v_estado_mesa NOT IN (1, 3) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.reserva AS otra
    WHERE otra.id_mesa = v_reserva.id_mesa
      AND otra.id_reserva <> v_reserva.id_reserva
      AND otra.estado = 'A'
      AND otra.situacion IN ('C', 'A')
      AND otra.f_reserva::date = v_reserva.f_reserva::date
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
    WHERE id_mesa = v_reserva.id_mesa;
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
  WHERE id_mesa = v_reserva.id_mesa;

  RETURN QUERY SELECT v_result.id_pedido, v_result.numero_pedido, v_result.es_nuevo;
END;
$$;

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
      AND r.situacion = 'C'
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

REVOKE ALL ON FUNCTION public.fn_marcar_reservas_ausentes() FROM PUBLIC, anon, authenticated, service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname = 'reservas-marcar-ausentes'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'reservas-marcar-ausentes',
    '* * * * *',
    'SELECT public.fn_marcar_reservas_ausentes();'
  );
END;
$$;