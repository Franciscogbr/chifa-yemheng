CREATE OR REPLACE FUNCTION public.fn_cancelar_apertura_mesa_vacia_mozo(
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
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NOT_FOUND';
  END IF;
  IF v_pedido.id_mesa IS NULL
     OR v_pedido.canal_origen IS DISTINCT FROM 'PRESENCIAL'
     OR v_pedido.id_reserva IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CANCELACION_MESA_NO_DISPONIBLE';
  END IF;
  IF v_pedido.facturado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_FACTURADO';
  END IF;
  IF v_pedido.anulado = 'S' OR v_pedido.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_ANULADO';
  END IF;

  SELECT em.descripcion INTO v_estado_mesa
  FROM public.mesa AS m
  JOIN public.estado_mesa AS em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa
  FOR UPDATE OF m;

  IF NOT FOUND OR v_estado_mesa <> 'OCUPADA' THEN
    RAISE EXCEPTION USING MESSAGE = 'CANCELACION_MESA_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido
    WHERE id_pedido = p_pedido
      AND estado = 'A'
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido_combo
    WHERE id_pedido = p_pedido
      AND estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'MESA_CON_PEDIDO';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido AS otro
    WHERE otro.id_mesa = v_pedido.id_mesa
      AND otro.id_pedido <> p_pedido
      AND otro.estado = 'A'
      AND otro.anulado = 'N'
      AND otro.facturado = 'N'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CANCELACION_MESA_NO_DISPONIBLE';
  END IF;

  CALL public.usp_anular_pedido(
    p_pedido,
    p_usuario,
    'Cierre de mesa sin pedido'
  );

  UPDATE public.cliente AS c
  SET estado = 'I',
      usumod = current_user,
      pcmod = NULL,
      fecmod = CURRENT_TIMESTAMP
  FROM public.pedido_participante AS pp
  WHERE pp.id_pedido = p_pedido
    AND c.id_cliente = pp.id_cliente
    AND c.es_comensal_temporal
    AND c.estado = 'A';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cancelar_apertura_mesa_vacia_mozo(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cancelar_apertura_mesa_vacia_mozo(integer, integer)
  TO service_role;

NOTIFY pgrst, 'reload schema';
