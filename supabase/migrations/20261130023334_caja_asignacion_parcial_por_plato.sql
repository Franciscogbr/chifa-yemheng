CREATE OR REPLACE FUNCTION public.fn_asignar_consumos_caja_unidades_parcial(
  p_pedido integer,
  p_asignaciones jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_detalle public.detalle_pedido%ROWTYPE;
  v_asignacion jsonb;
  v_unidad jsonb;
  v_id integer;
  v_cliente integer;
  v_cliente_destino integer;
  v_cuenta_actual bigint;
  v_estado_cuenta character varying;
  v_solicitud timestamptz;
  v_cantidad numeric;
  v_cantidad_asignada numeric;
  v_subtotal_original numeric;
  v_descuento_original numeric;
  v_subtotal_restante numeric;
  v_descuento_restante numeric;
  v_subtotal numeric;
  v_descuento numeric;
  v_grupos integer;
  v_grupo integer;
  v_nuevo_detalle integer;
  v_combos_asignados integer[] := ARRAY[]::integer[];
  v_combo_id integer;
BEGIN
  IF jsonb_typeof(p_asignaciones) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_asignaciones) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
  END IF;

  SELECT * INTO v_pedido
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

  FOR v_asignacion IN SELECT value FROM jsonb_array_elements(p_asignaciones)
  LOOP
    IF jsonb_typeof(v_asignacion) IS DISTINCT FROM 'object'
       OR (
         jsonb_typeof(v_asignacion -> 'clienteId') IS DISTINCT FROM 'number'
         AND jsonb_typeof(v_asignacion -> 'clienteId') IS DISTINCT FROM 'null'
       )
       OR jsonb_typeof(v_asignacion -> 'detalleUnidades') IS DISTINCT FROM 'array'
       OR jsonb_typeof(v_asignacion -> 'comboIds') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
    END IF;

    v_cliente := NULLIF(v_asignacion ->> 'clienteId', '')::integer;
    IF v_cliente IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido AND pp.id_cliente = v_cliente
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
    END IF;

    FOR v_unidad IN SELECT value FROM jsonb_array_elements(v_asignacion -> 'detalleUnidades')
    LOOP
      IF jsonb_typeof(v_unidad) IS DISTINCT FROM 'object'
         OR jsonb_typeof(v_unidad -> 'id') IS DISTINCT FROM 'number'
         OR jsonb_typeof(v_unidad -> 'cantidad') IS DISTINCT FROM 'number'
         OR (v_unidad ->> 'cantidad')::numeric <= 0
         OR (v_unidad ->> 'cantidad')::numeric <> trunc((v_unidad ->> 'cantidad')::numeric) THEN
        RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
      END IF;
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    LEFT JOIN public.cuenta_participante cp ON cp.id = dp.id_cuenta
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
      AND dp.id_pedido_combo IS NULL
      AND (dp.id_cuenta IS NULL OR cp.estado_cuenta <> 'PAGADA')
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_asignaciones) asignacion
        CROSS JOIN LATERAL jsonb_array_elements(asignacion.value -> 'detalleUnidades') unidad
        WHERE (unidad.value ->> 'id')::integer = dp.id_detallepedido
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    LEFT JOIN public.cuenta_participante cp ON cp.id = pc.id_cuenta
    WHERE pc.id_pedido = p_pedido
      AND pc.estado = 'A'
      AND (pc.id_cuenta IS NULL OR cp.estado_cuenta <> 'PAGADA')
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_asignaciones) asignacion
        CROSS JOIN LATERAL jsonb_array_elements_text(asignacion.value -> 'comboIds') combo
        WHERE combo.value::integer = pc.id_pedido_combo
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INCOMPLETA';
  END IF;

  FOR v_id IN
    SELECT DISTINCT (unidad.value ->> 'id')::integer
    FROM jsonb_array_elements(p_asignaciones) asignacion
    CROSS JOIN LATERAL jsonb_array_elements(asignacion.value -> 'detalleUnidades') unidad
  LOOP
    SELECT * INTO v_detalle
    FROM public.detalle_pedido dp
    WHERE dp.id_detallepedido = v_id
      AND dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
      AND dp.id_pedido_combo IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'CONSUMO_NO_ENCONTRADO';
    END IF;
    IF v_detalle.cantidad <> trunc(v_detalle.cantidad) THEN
      RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INVALIDA';
    END IF;

    IF v_detalle.id_cuenta IS NOT NULL THEN
      SELECT cp.estado_cuenta, cp.solicitud_cuenta
      INTO v_estado_cuenta, v_solicitud
      FROM public.cuenta_participante cp
      WHERE cp.id = v_detalle.id_cuenta
        AND cp.id_pedido = p_pedido
      FOR UPDATE;
      IF NOT FOUND OR v_estado_cuenta <> 'ABIERTA' OR v_solicitud IS NOT NULL THEN
        RAISE EXCEPTION USING MESSAGE = 'CONSUMO_YA_COBRADO';
      END IF;
    END IF;

    SELECT COALESCE(SUM((unidad.value ->> 'cantidad')::numeric), 0),
           COUNT(DISTINCT COALESCE((asignacion.value ->> 'clienteId')::integer, 0))
    INTO v_cantidad_asignada, v_grupos
    FROM jsonb_array_elements(p_asignaciones) asignacion
    CROSS JOIN LATERAL jsonb_array_elements(asignacion.value -> 'detalleUnidades') unidad
    WHERE (unidad.value ->> 'id')::integer = v_id;

    IF v_cantidad_asignada <> v_detalle.cantidad THEN
      RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_INCOMPLETA';
    END IF;
    IF v_grupos > 1 AND v_detalle.estado_preparacion <> 'L' THEN
      RAISE EXCEPTION USING MESSAGE = 'PLATOS_PENDIENTES';
    END IF;

    v_subtotal_original := COALESCE(
      v_detalle.sub_total,
      (v_detalle.precio_unitario * v_detalle.cantidad) - v_detalle.descuento
    );
    v_descuento_original := v_detalle.descuento;
    v_subtotal_restante := v_subtotal_original;
    v_descuento_restante := v_descuento_original;
    v_grupo := 0;

    FOR v_asignacion IN
      SELECT jsonb_build_object(
        'clienteId', NULLIF(asignacion.value ->> 'clienteId', '')::integer,
        'cantidad', SUM((unidad.value ->> 'cantidad')::numeric)
      ) AS value
      FROM jsonb_array_elements(p_asignaciones) asignacion
      CROSS JOIN LATERAL jsonb_array_elements(asignacion.value -> 'detalleUnidades') unidad
      WHERE (unidad.value ->> 'id')::integer = v_id
      GROUP BY NULLIF(asignacion.value ->> 'clienteId', '')::integer
      ORDER BY NULLIF(asignacion.value ->> 'clienteId', '')::integer NULLS LAST
    LOOP
      v_cliente_destino := NULLIF(v_asignacion.value ->> 'clienteId', '')::integer;
      v_cantidad := (v_asignacion.value ->> 'cantidad')::numeric;
      v_grupo := v_grupo + 1;

      IF v_grupo = v_grupos THEN
        v_subtotal := v_subtotal_restante;
        v_descuento := v_descuento_restante;
      ELSE
        v_subtotal := round(v_subtotal_original * v_cantidad / v_detalle.cantidad, 2);
        v_descuento := round(v_descuento_original * v_cantidad / v_detalle.cantidad, 2);
      END IF;
      v_subtotal_restante := v_subtotal_restante - v_subtotal;
      v_descuento_restante := v_descuento_restante - v_descuento;

      IF v_grupo = 1 THEN
        v_nuevo_detalle := v_id;
        UPDATE public.detalle_pedido
        SET cantidad = v_cantidad,
            descuento = v_descuento,
            sub_total = v_subtotal,
            id_cuenta = NULL
        WHERE id_detallepedido = v_id;
      ELSE
        INSERT INTO public.detalle_pedido (
          id_pedido, id_producto, cantidad, precio_unitario, descuento, sub_total,
          nota_cocina, estado_preparacion, es_cortesia, f_solicitud, f_atencion,
          usucre, pccre, feccre, usumod, pcmod, fecmod, estado, id_cliente,
          f_entrega_mozo, id_usuario_entrega, id_cuenta, id_pedido_combo, id_combo,
          nombre_combo_snapshot, combo_numero_unidad
        ) VALUES (
          v_detalle.id_pedido, v_detalle.id_producto, v_cantidad, v_detalle.precio_unitario,
          v_descuento, v_subtotal, v_detalle.nota_cocina, v_detalle.estado_preparacion,
          v_detalle.es_cortesia, v_detalle.f_solicitud, v_detalle.f_atencion,
          v_detalle.usucre, v_detalle.pccre, CURRENT_TIMESTAMP, NULL, NULL, NULL,
          v_detalle.estado, v_detalle.id_cliente, v_detalle.f_entrega_mozo,
          v_detalle.id_usuario_entrega, NULL, NULL, v_detalle.id_combo,
          v_detalle.nombre_combo_snapshot, v_detalle.combo_numero_unidad
        )
        RETURNING id_detallepedido INTO v_nuevo_detalle;
      END IF;

      IF v_cliente_destino IS NOT NULL THEN
        PERFORM public.fn_asignar_consumos_caja_unidades(
          p_pedido,
          jsonb_build_array(jsonb_build_object(
            'clienteId', v_cliente_destino,
            'detalleUnidades', jsonb_build_array(jsonb_build_object(
              'id', v_nuevo_detalle,
              'cantidad', v_cantidad
            )),
            'comboIds', '[]'::jsonb
          ))
        );
      END IF;
    END LOOP;
  END LOOP;

  FOR v_asignacion IN
    SELECT asignacion.value, combo.value::integer AS combo_id
    FROM jsonb_array_elements(p_asignaciones) asignacion
    CROSS JOIN LATERAL jsonb_array_elements_text(asignacion.value -> 'comboIds') combo
  LOOP
    v_combo_id := (v_asignacion.combo_id)::integer;
    IF v_combo_id = ANY(v_combos_asignados) THEN
      RAISE EXCEPTION USING MESSAGE = 'ASIGNACION_DUPLICADA';
    END IF;
    v_combos_asignados := array_append(v_combos_asignados, v_combo_id);
    v_cliente_destino := NULLIF(v_asignacion.value ->> 'clienteId', '')::integer;

    SELECT pc.id_cuenta INTO v_cuenta_actual
    FROM public.pedido_combo pc
    WHERE pc.id_pedido_combo = v_combo_id
      AND pc.id_pedido = p_pedido
      AND pc.estado = 'A'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'CONSUMO_NO_ENCONTRADO';
    END IF;

    IF v_cuenta_actual IS NOT NULL THEN
      SELECT cp.estado_cuenta, cp.solicitud_cuenta
      INTO v_estado_cuenta, v_solicitud
      FROM public.cuenta_participante cp
      WHERE cp.id = v_cuenta_actual AND cp.id_pedido = p_pedido
      FOR UPDATE;
      IF NOT FOUND OR v_estado_cuenta <> 'ABIERTA' OR v_solicitud IS NOT NULL THEN
        RAISE EXCEPTION USING MESSAGE = 'CONSUMO_YA_COBRADO';
      END IF;
    END IF;

    UPDATE public.pedido_combo SET id_cuenta = NULL
    WHERE id_pedido_combo = v_combo_id;
    UPDATE public.detalle_pedido SET id_cuenta = NULL
    WHERE id_pedido_combo = v_combo_id AND id_pedido = p_pedido AND estado = 'A';

    IF v_cliente_destino IS NOT NULL THEN
      PERFORM public.fn_asignar_consumos_caja_unidades(
        p_pedido,
        jsonb_build_array(jsonb_build_object(
          'clienteId', v_cliente_destino,
          'detalleUnidades', '[]'::jsonb,
          'comboIds', jsonb_build_array(v_combo_id)
        ))
      );
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_asignar_consumos_caja_unidades_parcial(integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_asignar_consumos_caja_unidades_parcial(integer, jsonb)
  TO service_role;

NOTIFY pgrst, 'reload schema';