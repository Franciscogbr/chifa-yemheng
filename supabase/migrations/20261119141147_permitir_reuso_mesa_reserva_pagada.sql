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
    AND r.id_cliente = p_cliente
    AND r.estado = 'A'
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