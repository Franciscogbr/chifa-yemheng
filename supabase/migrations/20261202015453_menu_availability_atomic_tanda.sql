CREATE OR REPLACE FUNCTION public.fn_validar_disponibilidad_carta(
  p_producto integer,
  p_cantidad numeric
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_producto public.producto%ROWTYPE;
  v_estado_categoria character(1);
  v_usa_receta boolean;
BEGIN
  IF p_producto IS NULL OR p_producto <= 0
    OR p_cantidad IS NULL OR p_cantidad <= 0
  THEN
    RETURN 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  SELECT producto.*
    INTO v_producto
  FROM public.producto AS producto
  WHERE producto.id_producto = p_producto;

  IF NOT FOUND
    OR v_producto.estado <> 'A'
    OR v_producto.disponible <> 'S'
    OR v_producto.tipo_producto NOT IN ('P', 'B')
  THEN
    RETURN 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  SELECT categoria.estado
    INTO v_estado_categoria
  FROM public.categoria_producto AS categoria
  WHERE categoria.id_categoriaproducto = v_producto.id_categoriaproducto;

  IF NOT FOUND OR v_estado_categoria <> 'A' THEN
    RETURN 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  SELECT COALESCE(v_producto.estado_receta = 'A' AND EXISTS (
    SELECT 1
    FROM public.receta AS receta
    WHERE receta.id_producto = p_producto
      AND receta.estado = 'A'
  ), false)
  INTO v_usa_receta;

  IF v_producto.tipo_producto = 'P' AND NOT v_usa_receta THEN
    RETURN 'RECETA_NO_CONFIGURADA';
  END IF;

  IF v_usa_receta THEN
    IF EXISTS (
      SELECT 1
      FROM public.receta AS receta
      LEFT JOIN public.producto AS insumo
        ON insumo.id_producto = receta.id_insumo
      WHERE receta.id_producto = p_producto
        AND receta.estado = 'A'
        AND (
          insumo.id_producto IS NULL
          OR insumo.estado <> 'A'
          OR insumo.tipo_producto <> 'I'
        )
    ) THEN
      RETURN 'INSUMO_INVALIDO';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.receta AS receta
      JOIN public.producto AS insumo
        ON insumo.id_producto = receta.id_insumo
      LEFT JOIN (
        SELECT reserva.id_insumo, SUM(reserva.cantidad) AS cantidad
        FROM public.pedido_insumo_reserva AS reserva
        WHERE reserva.estado = 'R'
        GROUP BY reserva.id_insumo
      ) AS reservado
        ON reservado.id_insumo = receta.id_insumo
      WHERE receta.id_producto = p_producto
        AND receta.estado = 'A'
        AND insumo.controla_stock = 'S'
      GROUP BY insumo.id_producto, insumo.stock_actual, reservado.cantidad
      HAVING COALESCE(insumo.stock_actual, 0) - COALESCE(reservado.cantidad, 0)
        < SUM(ROUND(receta.cantidad * p_cantidad, 3))
    ) THEN
      RETURN 'STOCK_INSUFICIENTE';
    END IF;
  ELSIF v_producto.controla_stock = 'S' THEN
    IF COALESCE(v_producto.stock_actual, 0) - COALESCE((
      SELECT SUM(reserva.cantidad)
      FROM public.pedido_insumo_reserva AS reserva
      WHERE reserva.id_insumo = p_producto
        AND reserva.estado = 'R'
    ), 0) < p_cantidad THEN
      RETURN 'STOCK_INSUFICIENTE';
    END IF;
  END IF;

  RETURN 'OK';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_disponibilidad_carta(integer, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_validar_disponibilidad_carta(integer, numeric)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_listar_productos_carta(
  p_page integer,
  p_limit integer,
  p_nombre character varying,
  p_categoria integer
)
RETURNS TABLE (id_producto integer, total bigint)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  RETURN QUERY
  WITH disponibles AS MATERIALIZED (
    SELECT producto.id_producto
    FROM public.producto AS producto
    WHERE producto.estado = 'A'
      AND producto.disponible = 'S'
      AND producto.tipo_producto IN ('P', 'B')
      AND (p_nombre IS NULL OR producto.n_producto ILIKE '%' || p_nombre || '%')
      AND (p_categoria IS NULL OR producto.id_categoriaproducto = p_categoria)
      AND public.fn_validar_disponibilidad_carta(producto.id_producto, 1) = 'OK'
  ),
  pagina AS (
    SELECT disponibles.id_producto
    FROM disponibles
    ORDER BY disponibles.id_producto
    LIMIT p_limit
    OFFSET (p_page::bigint - 1) * p_limit
  ),
  cantidad_total AS (
    SELECT COUNT(*)::bigint AS total
    FROM disponibles
  )
  SELECT pagina.id_producto, cantidad_total.total
  FROM cantidad_total
  LEFT JOIN pagina ON true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_listar_productos_carta(integer, integer, character varying, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_listar_productos_carta(integer, integer, character varying, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_reservar_stock_detalle(p_detalle integer)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_detalle public.detalle_pedido%ROWTYPE;
  v_producto public.producto%ROWTYPE;
  v_insumo record;
  v_reservado numeric(12,3);
  v_disponibilidad text;
BEGIN
  PERFORM pg_advisory_xact_lock(741902, 1);

  SELECT * INTO v_detalle
  FROM public.detalle_pedido
  WHERE id_detallepedido = p_detalle
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'DETALLE_NO_REGISTRADO';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_insumo_reserva
    WHERE id_detallepedido = p_detalle
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.pedido_insumo_reserva
      WHERE id_detallepedido = p_detalle
        AND estado = 'R'
    ) THEN
      RETURN;
    END IF;
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_STOCK_CERRADA';
  END IF;

  SELECT * INTO v_producto
  FROM public.producto
  WHERE id_producto = v_detalle.id_producto
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  v_disponibilidad := public.fn_validar_disponibilidad_carta(
    v_producto.id_producto,
    v_detalle.cantidad
  );
  IF v_disponibilidad <> 'OK' THEN
    RAISE EXCEPTION USING MESSAGE = v_disponibilidad;
  END IF;

  IF v_producto.estado_receta = 'A' AND EXISTS (
    SELECT 1
    FROM public.receta
    WHERE id_producto = v_detalle.id_producto
      AND estado = 'A'
  ) THEN
    FOR v_insumo IN
      SELECT
        r.id_insumo,
        SUM(ROUND(r.cantidad * v_detalle.cantidad, 3))::numeric(12,3) AS cantidad
      FROM public.receta r
      WHERE r.id_producto = v_detalle.id_producto
        AND r.estado = 'A'
      GROUP BY r.id_insumo
      ORDER BY r.id_insumo
    LOOP
      SELECT * INTO v_producto
      FROM public.producto
      WHERE id_producto = v_insumo.id_insumo
      FOR UPDATE;

      IF v_producto.controla_stock = 'S' THEN
        SELECT COALESCE(SUM(r.cantidad), 0)
        INTO v_reservado
        FROM public.pedido_insumo_reserva r
        WHERE r.id_insumo = v_insumo.id_insumo
          AND r.estado = 'R';

        IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_insumo.cantidad THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;

        INSERT INTO public.pedido_insumo_reserva (
          id_detallepedido, id_insumo, cantidad
        ) VALUES (
          p_detalle, v_insumo.id_insumo, v_insumo.cantidad
        );
      END IF;
    END LOOP;
  ELSIF v_producto.tipo_producto = 'B' AND v_producto.controla_stock = 'S' THEN
    SELECT COALESCE(SUM(r.cantidad), 0)
    INTO v_reservado
    FROM public.pedido_insumo_reserva r
    WHERE r.id_insumo = v_producto.id_producto
      AND r.estado = 'R';

    IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_detalle.cantidad THEN
      RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
    END IF;

    INSERT INTO public.pedido_insumo_reserva (
      id_detallepedido, id_insumo, cantidad
    ) VALUES (
      p_detalle, v_producto.id_producto, ROUND(v_detalle.cantidad, 3)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reservar_stock_detalle(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reservar_stock_detalle(integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_agregar_tanda_cliente_atomica(
  p_mesa integer,
  p_reserva integer,
  p_cliente integer,
  p_usuario integer,
  p_comensales integer,
  p_obs character varying,
  p_detalles jsonb,
  p_combos jsonb
)
RETURNS TABLE (pedido_id integer, pedido_numero character varying)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_result record;
  v_detalle jsonb;
  v_combo jsonb;
  v_pedido_id integer;
  v_numero_pedido character varying;
  v_detalles_count integer;
  v_combos_count integer;
BEGIN
  IF (p_mesa IS NULL) = (p_reserva IS NULL)
    OR p_cliente IS NULL OR p_cliente <= 0
    OR p_usuario IS NULL OR p_usuario <= 0
    OR p_comensales IS NULL OR p_comensales < 1 OR p_comensales > 99
    OR p_detalles IS NULL OR jsonb_typeof(p_detalles) <> 'array'
    OR p_combos IS NULL OR jsonb_typeof(p_combos) <> 'array'
  THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  v_detalles_count := jsonb_array_length(p_detalles);
  v_combos_count := jsonb_array_length(p_combos);
  IF v_detalles_count + v_combos_count = 0 OR v_detalles_count + v_combos_count > 100 THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  IF p_reserva IS NOT NULL THEN
    SELECT *
      INTO v_result
    FROM public.fn_abrir_comanda_reserva_cliente(
      p_reserva, p_cliente, 1, p_usuario, COALESCE(p_obs, '')
    );
  ELSE
    SELECT *
      INTO v_result
    FROM public.fn_abrir_o_unirse_comanda_cliente_seguro(
      1, p_usuario, p_mesa, p_cliente, p_comensales, COALESCE(p_obs, '')
    );
  END IF;

  IF v_result.id_pedido IS NULL OR v_result.numero_pedido IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'DB_OPEN_FAIL';
  END IF;
  v_pedido_id := v_result.id_pedido;
  v_numero_pedido := v_result.numero_pedido;

  FOR v_detalle IN SELECT value FROM jsonb_array_elements(p_detalles) AS detalles(value)
  LOOP
    IF jsonb_typeof(v_detalle) IS DISTINCT FROM 'object'
      OR COALESCE(v_detalle ->> 'producto', '') !~ '^[1-9][0-9]*$'
      OR char_length(COALESCE(v_detalle ->> 'nota', '')) > 150
    THEN
      RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
    END IF;
    IF jsonb_typeof(v_detalle -> 'cantidad') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
    END IF;
    IF (v_detalle ->> 'cantidad')::numeric <= 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
    END IF;

    PERFORM public.fn_agregar_detalle_pedido_cliente(
      v_pedido_id,
      (v_detalle ->> 'producto')::integer,
      (v_detalle ->> 'cantidad')::numeric,
      COALESCE(v_detalle ->> 'nota', ''),
      COALESCE((v_detalle ->> 'descuento')::numeric, 0),
      p_cliente
    );
  END LOOP;

  FOR v_combo IN SELECT value FROM jsonb_array_elements(p_combos) AS combos(value)
  LOOP
    IF jsonb_typeof(v_combo) IS DISTINCT FROM 'object'
      OR COALESCE(v_combo ->> 'combo', '') !~ '^[1-9][0-9]*$'
      OR COALESCE(v_combo ->> 'cantidad', '') !~ '^[1-9][0-9]*$'
      OR char_length(COALESCE(v_combo ->> 'nota', '')) > 150
    THEN
      RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
    END IF;

    PERFORM public.fn_agregar_combo_a_pedido(
      v_pedido_id,
      p_cliente,
      (v_combo ->> 'combo')::integer,
      (v_combo ->> 'cantidad')::integer,
      COALESCE(v_combo ->> 'nota', '')
    );
  END LOOP;

  PERFORM public.fn_recalcular_pedido(v_pedido_id);
  RETURN QUERY SELECT v_pedido_id, v_numero_pedido;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_agregar_tanda_cliente_atomica(
  integer, integer, integer, integer, integer, character varying, jsonb, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_agregar_tanda_cliente_atomica(
  integer, integer, integer, integer, integer, character varying, jsonb, jsonb
) TO service_role;

NOTIFY pgrst, 'reload schema';