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

  IF NOT FOUND
     OR v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  SELECT em.descripcion
  INTO v_estado_mesa
  FROM public.mesa m
  JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa
  FOR UPDATE OF m;

  IF v_estado_mesa IS NULL OR v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR')
     OR EXISTS (
       SELECT 1
       FROM public.pedido_participante pp
       WHERE pp.id_pedido = p_pedido
         AND pp.pedido_finalizado IS NOT TRUE
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.cuenta_participante cp WHERE cp.id_pedido = p_pedido
     )
     OR EXISTS (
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
     )
     OR EXISTS (
       SELECT 1
       FROM public.detalle_pedido dp
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = dp.id_cuenta AND cp.id_pedido = p_pedido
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
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido_combo pc
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = pc.id_cuenta AND cp.id_pedido = p_pedido
       WHERE pc.id_pedido = p_pedido
         AND pc.estado = 'A'
         AND pc.subtotal > 0
         AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido otro
       WHERE otro.id_mesa = v_pedido.id_mesa
         AND otro.id_pedido <> p_pedido
         AND otro.estado = 'A'
         AND otro.anulado = 'N'
         AND otro.facturado = 'N'
     ) THEN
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
  VALUES (p_usuario, 'PEDIDO', 'CERRAR_MESA', p_pedido, 'Participantes finalizados, cuentas con saldo pagadas y platos listos');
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
  WHERE id_pedido = p_pedido;

  IF NOT FOUND OR v_pedido.id_mesa IS NULL OR v_pedido.mesa_liquidada THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.pedido_finalizado IS NOT TRUE
  )
     OR NOT EXISTS (
       SELECT 1 FROM public.cuenta_participante cp WHERE cp.id_pedido = p_pedido
     )
     OR EXISTS (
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
     )
     OR EXISTS (
       SELECT 1
       FROM public.detalle_pedido dp
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = dp.id_cuenta AND cp.id_pedido = p_pedido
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
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido_combo pc
       LEFT JOIN public.cuenta_participante cp
         ON cp.id = pc.id_cuenta AND cp.id_pedido = p_pedido
       WHERE pc.id_pedido = p_pedido
         AND pc.estado = 'A'
         AND pc.subtotal > 0
         AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
     )
     OR EXISTS (
       SELECT 1
       FROM public.pedido otro
       WHERE otro.id_mesa = v_pedido.id_mesa
         AND otro.id_pedido <> p_pedido
         AND otro.estado = 'A'
         AND otro.anulado = 'N'
         AND otro.facturado = 'N'
     ) THEN
    RETURN;
  END IF;

  PERFORM public.fn_cerrar_mesa_cuentas_pagadas_mozo(p_pedido, p_usuario);
END;
$$;