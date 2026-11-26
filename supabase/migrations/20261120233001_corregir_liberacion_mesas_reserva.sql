CREATE OR REPLACE FUNCTION public.fn_cancelar_reserva_cliente(
  p_reserva integer,
  p_cliente integer,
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
  v_estado_mesa integer;
BEGIN
  SELECT r.* INTO v_reserva
  FROM public.reserva AS r
  WHERE r.id_reserva = p_reserva
    AND r.id_cliente = p_cliente
    AND r.estado = 'A'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_NOT_FOUND';
  END IF;
  IF v_reserva.situacion NOT IN ('P', 'C', 'A') THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_ESTADO_INVALIDO';
  END IF;

  IF v_reserva.id_mesa IS NOT NULL THEN
    SELECT m.id_estadomesa INTO v_estado_mesa
    FROM public.mesa AS m
    WHERE m.id_mesa = v_reserva.id_mesa
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_NOT_FOUND';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido AS p
    WHERE p.id_reserva = p_reserva
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_CON_PEDIDO';
  END IF;

  UPDATE public.reserva
  SET situacion = 'X',
      usumod = p_usuario,
      pcmod = NULLIF(p_pc, ''),
      fecmod = now()
  WHERE id_reserva = p_reserva
  RETURNING * INTO v_reserva;

  IF v_reserva.id_mesa IS NOT NULL
    AND v_estado_mesa = 3
    AND NOT EXISTS (
      SELECT 1
      FROM public.reserva AS otra
      WHERE otra.id_mesa = v_reserva.id_mesa
        AND otra.id_reserva <> v_reserva.id_reserva
        AND otra.estado = 'A'
        AND otra.situacion IN ('C', 'A')
        AND otra.f_reserva::date >= (now() AT TIME ZONE 'America/Lima')::date
        AND NOT (
          otra.situacion = 'A'
          AND EXISTS (
            SELECT 1
            FROM public.pedido AS pagado
            WHERE pagado.id_reserva = otra.id_reserva
              AND pagado.facturado = 'S'
              AND pagado.anulado = 'N'
              AND pagado.estado = 'A'
          )
        )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.pedido AS p
      WHERE p.id_mesa = v_reserva.id_mesa
        AND p.facturado = 'N'
        AND p.anulado = 'N'
        AND p.estado = 'A'
    ) THEN
    UPDATE public.mesa
    SET id_estadomesa = 1,
        usumod = p_usuario,
        pcmod = NULLIF(p_pc, ''),
        fecmod = now()
    WHERE id_mesa = v_reserva.id_mesa
      AND id_estadomesa = 3;
  END IF;

  RETURN NEXT v_reserva;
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
        FROM public.reserva AS otra
        WHERE otra.id_mesa = m.id_mesa
          AND otra.estado = 'A'
          AND otra.situacion IN ('C', 'A')
          AND otra.f_reserva::date >= v_ahora_lima::date
          AND NOT (
            otra.situacion = 'A'
            AND EXISTS (
              SELECT 1
              FROM public.pedido AS pagado
              WHERE pagado.id_reserva = otra.id_reserva
                AND pagado.facturado = 'S'
                AND pagado.anulado = 'N'
                AND pagado.estado = 'A'
            )
          )
          AND NOT EXISTS (
            SELECT 1
            FROM vencidas AS marcada
            WHERE marcada.id_reserva = otra.id_reserva
          )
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