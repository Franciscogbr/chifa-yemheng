CREATE OR REPLACE FUNCTION public.fn_cambiar_preparacion_con_stock(
  p_detalle integer,
  p_estado character varying,
  p_usuario integer,
  p_usucre character varying,
  p_pc character varying
)
RETURNS text[]
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_detalle public.detalle_pedido%ROWTYPE;
  v_producto public.producto%ROWTYPE;
  v_insumo record;
  v_tiene_receta boolean;
  v_stock_nuevo numeric(12,3);
  v_cantidad numeric(12,3);
  v_documento character varying(50);
  v_actor character varying(30);
  v_descontados text[] := ARRAY[]::text[];
BEGIN
  IF p_detalle IS NULL OR p_detalle <= 0
    OR p_usuario IS NULL OR p_usuario <= 0
    OR p_estado IS NULL OR p_estado NOT IN ('P', 'L', 'A')
  THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  SELECT *
    INTO v_detalle
  FROM public.detalle_pedido
  WHERE id_detallepedido = p_detalle
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NOT_FOUND';
  END IF;

  IF v_detalle.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  v_actor := LEFT(COALESCE(NULLIF(BTRIM(p_usucre), ''), current_user), 30);
  v_documento := 'DETALLE-' || p_detalle::text;

  IF p_estado = 'L' AND v_detalle.estado_preparacion <> 'L' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.movimiento_inventario
      WHERE documento = v_documento
        AND tipo_movimiento = 'S'
        AND estado = 'A'
    ) THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.receta
        WHERE id_producto = v_detalle.id_producto
          AND estado = 'A'
      )
      INTO v_tiene_receta;

      SELECT *
        INTO v_producto
      FROM public.producto
      WHERE id_producto = v_detalle.id_producto
      FOR UPDATE;

      IF NOT FOUND
        OR v_producto.estado <> 'A'
        OR v_producto.tipo_producto NOT IN ('P', 'B')
      THEN
        RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
      END IF;

      IF v_tiene_receta THEN
        IF EXISTS (
          SELECT 1
          FROM public.receta AS receta
          LEFT JOIN public.producto AS insumo
            ON insumo.id_producto = receta.id_insumo
          WHERE receta.id_producto = v_detalle.id_producto
            AND receta.estado = 'A'
            AND (
              insumo.id_producto IS NULL
              OR insumo.estado <> 'A'
              OR insumo.tipo_producto <> 'I'
            )
        ) THEN
          RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
        END IF;

        FOR v_insumo IN
          SELECT
            receta.id_insumo,
            receta.cantidad,
            insumo.n_producto,
            insumo.stock_actual,
            insumo.controla_stock,
            insumo.costo
          FROM public.receta AS receta
          JOIN public.producto AS insumo
            ON insumo.id_producto = receta.id_insumo
          WHERE receta.id_producto = v_detalle.id_producto
            AND receta.estado = 'A'
          ORDER BY receta.id_insumo
          FOR UPDATE OF insumo
        LOOP
          v_cantidad := ROUND(v_insumo.cantidad * v_detalle.cantidad, 3);
          v_stock_nuevo := COALESCE(v_insumo.stock_actual, 0);

          IF v_insumo.controla_stock = 'S' THEN
            v_stock_nuevo := v_stock_nuevo - v_cantidad;
            IF v_stock_nuevo < 0 THEN
              RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
            END IF;

            UPDATE public.producto
            SET stock_actual = v_stock_nuevo,
                usumod = v_actor,
                pcmod = LEFT(p_pc, 30),
                fecmod = CURRENT_TIMESTAMP
            WHERE id_producto = v_insumo.id_insumo;
          END IF;

          INSERT INTO public.movimiento_inventario (
            id_producto,
            id_usuario,
            id_pedido,
            tipo_movimiento,
            cantidad,
            stock_anterior,
            stock_nuevo,
            costo_unitario,
            documento,
            observacion,
            usucre,
            pccre
          )
          VALUES (
            v_insumo.id_insumo,
            p_usuario,
            v_detalle.id_pedido,
            'S',
            v_cantidad,
            COALESCE(v_insumo.stock_actual, 0),
            v_stock_nuevo,
            COALESCE(v_insumo.costo, 0),
            v_documento,
            LEFT('Consumo por receta - detalle ' || p_detalle::text || ' - ' || v_insumo.n_producto, 200),
            v_actor,
            LEFT(p_pc, 30)
          );

          v_descontados := array_append(v_descontados, v_insumo.n_producto);
        END LOOP;
      ELSE
        IF v_producto.controla_stock = 'S' THEN
          v_cantidad := ROUND(v_detalle.cantidad, 3);
          v_stock_nuevo := COALESCE(v_producto.stock_actual, 0) - v_cantidad;
          IF v_stock_nuevo < 0 THEN
            RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
          END IF;

          UPDATE public.producto
          SET stock_actual = v_stock_nuevo,
              usumod = v_actor,
              pcmod = LEFT(p_pc, 30),
              fecmod = CURRENT_TIMESTAMP
          WHERE id_producto = v_producto.id_producto;

          INSERT INTO public.movimiento_inventario (
            id_producto,
            id_usuario,
            id_pedido,
            tipo_movimiento,
            cantidad,
            stock_anterior,
            stock_nuevo,
            costo_unitario,
            documento,
            observacion,
            usucre,
            pccre
          )
          VALUES (
            v_producto.id_producto,
            p_usuario,
            v_detalle.id_pedido,
            'S',
            v_cantidad,
            COALESCE(v_producto.stock_actual, 0),
            v_stock_nuevo,
            COALESCE(v_producto.costo, 0),
            v_documento,
            LEFT('Consumo por venta - detalle ' || p_detalle::text || ' - ' || v_producto.n_producto, 200),
            v_actor,
            LEFT(p_pc, 30)
          );

          v_descontados := array_append(v_descontados, v_producto.n_producto);
        END IF;
      END IF;
    END IF;
  END IF;

  UPDATE public.detalle_pedido
  SET estado_preparacion = p_estado,
      f_atencion = CASE WHEN p_estado = 'L' THEN CURRENT_TIMESTAMP ELSE f_atencion END,
      usumod = v_actor,
      pcmod = LEFT(p_pc, 30),
      fecmod = CURRENT_TIMESTAMP
  WHERE id_detallepedido = p_detalle;

  RETURN v_descontados;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cambiar_preparacion_con_stock(
  integer, character varying, integer, character varying, character varying
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_cambiar_preparacion_con_stock(
  integer, character varying, integer, character varying, character varying
) TO service_role;