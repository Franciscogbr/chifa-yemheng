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

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_OCUPADA';
  END IF;
  IF v_estado_mesa = 3 OR EXISTS (
    SELECT 1
    FROM public.reserva AS r
    WHERE r.id_mesa = p_mesa
      AND r.estado = 'A'
      AND r.situacion IN ('C', 'A')
      AND NOT EXISTS (
        SELECT 1
        FROM public.pedido AS pagado
        WHERE pagado.id_reserva = r.id_reserva
          AND pagado.facturado = 'S'
          AND pagado.anulado = 'N'
          AND pagado.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_REQUIERE_ID';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.fn_abrir_comanda_reserva_qr(
    p_tipo, p_usuario, p_mesa, p_cliente, p_comensales, p_obs
  );
END;
$$;