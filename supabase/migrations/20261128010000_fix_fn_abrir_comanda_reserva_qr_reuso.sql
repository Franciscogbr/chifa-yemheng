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
  v_reserva public.reserva%ROWTYPE;
  v_result record;
  v_estado_mesa integer;
BEGIN
  SELECT r.* INTO v_reserva
  FROM public.reserva AS r
  WHERE r.id_mesa = p_mesa
    AND r.id_cliente = p_cliente
    AND r.estado = 'A'
    AND r.situacion IN ('C', 'A')
    AND r.f_reserva::date = (now() AT TIME ZONE 'America/Lima')::date
    AND NOT EXISTS (
      SELECT 1
      FROM public.pedido AS p_existente
      WHERE p_existente.id_reserva = r.id_reserva
        AND (
          p_existente.facturado = 'S'
          OR p_existente.anulado = 'S'
          OR p_existente.estado <> 'A'
        )
    )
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

  SELECT id_estadomesa INTO v_estado_mesa
  FROM public.mesa
  WHERE id_mesa = p_mesa
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_NOT_FOUND';
  END IF;

  IF v_estado_mesa = 3 THEN
    UPDATE public.mesa
    SET id_estadomesa = 1
    WHERE id_mesa = p_mesa;
  END IF;

  SELECT * INTO v_result
  FROM public.fn_abrir_o_unirse_comanda_qr(
    p_tipo, p_usuario, p_mesa, p_cliente, p_comensales, p_obs
  );

  UPDATE public.reserva
  SET situacion = 'A',
      f_llegada = COALESCE(f_llegada, now()),
      canal_atencion = 'QR',
      usumod = 'CLIENTE',
      fecmod = now()
  WHERE id_reserva = v_reserva.id_reserva;

  UPDATE public.pedido
  SET id_reserva = v_reserva.id_reserva
  WHERE public.pedido.id_pedido = v_result.id_pedido
    AND (public.pedido.id_reserva IS NULL OR public.pedido.id_reserva = v_reserva.id_reserva);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_RESERVA_LINK_FAIL';
  END IF;

  UPDATE public.mesa
  SET id_estadomesa = 2,
      usumod = 'CLIENTE',
      pcmod = NULL,
      fecmod = now()
  WHERE id_mesa = p_mesa;

  RETURN QUERY SELECT v_result.id_pedido, v_result.numero_pedido, v_result.es_nuevo;
END;
$$;
