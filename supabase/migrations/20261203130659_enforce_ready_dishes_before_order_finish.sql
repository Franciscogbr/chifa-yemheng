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

  PERFORM dp.id_detallepedido
  FROM public.detalle_pedido AS dp
  WHERE dp.id_pedido = p_pedido
    AND dp.estado = 'A'
  ORDER BY dp.id_detallepedido
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido AS dp
    LEFT JOIN public.cuenta_participante AS cp ON cp.id = dp.id_cuenta
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.id_pedido_combo IS NULL
      AND dp.estado_preparacion IS DISTINCT FROM 'L'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND (
        p_cliente IS NULL
        OR dp.id_cliente = p_cliente
        OR cp.id_cliente = p_cliente
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido_combo AS pc
    LEFT JOIN public.cuenta_participante AS cp ON cp.id = pc.id_cuenta
    WHERE pc.id_pedido = p_pedido
      AND pc.estado = 'A'
      AND (
        p_cliente IS NULL
        OR pc.id_cliente = p_cliente
        OR cp.id_cliente = p_cliente
        OR EXISTS (
          SELECT 1
          FROM public.detalle_pedido AS dp
          LEFT JOIN public.cuenta_participante AS cp ON cp.id = dp.id_cuenta
          WHERE dp.id_pedido_combo = pc.id_pedido_combo
            AND dp.estado = 'A'
            AND (dp.id_cliente = p_cliente OR cp.id_cliente = p_cliente)
        )
      )
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.detalle_pedido AS dp
          WHERE dp.id_pedido_combo = pc.id_pedido_combo
            AND dp.estado = 'A'
        )
        OR EXISTS (
          SELECT 1
          FROM public.detalle_pedido AS dp
          WHERE dp.id_pedido_combo = pc.id_pedido_combo
            AND dp.estado = 'A'
            AND dp.estado_preparacion IS DISTINCT FROM 'L'
        )
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'PLATOS_PENDIENTES';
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