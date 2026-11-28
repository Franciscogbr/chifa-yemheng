-- Fase 3: incorporar p_combos dentro de fn_crear_delivery_cliente para que
-- la creación del pedido delivery y la adición de combos sean atómicas.
-- Si falla agregar cualquier combo, toda la transacción se revierte y el
-- cliente no queda con un delivery sin sus combos.
--
-- Cambios respecto a la versión anterior (20261028044355):
--   1. Se añade el parámetro opcional p_combos jsonb (array de {comboId, cantidad, nota}).
--   2. Si p_combos es un array no vacío, se invoca fn_agregar_combo_a_pedido
--      por cada elemento, dentro de la misma función (y por tanto la misma TX).
--   3. La firma original (sin p_combos) sigue siendo válida: el parámetro
--      tiene DEFAULT 'null'::jsonb, así que el repositorio puede pasarlo o no.

CREATE OR REPLACE FUNCTION public.fn_crear_delivery_cliente(
  p_cliente integer,
  p_usuario integer,
  p_distrito integer,
  p_direccion varchar,
  p_referencia varchar,
  p_telefono varchar,
  p_costo_envio numeric,
  p_lat_cliente numeric,
  p_lng_cliente numeric,
  p_items jsonb,
  p_pc varchar,
  p_combos jsonb DEFAULT NULL
)
RETURNS TABLE (
  id_pedidodelivery integer,
  situacion character,
  costo_envio numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_pedido integer;
  v_numero_pedido varchar(15);
  v_id_delivery integer;
  v_item jsonb;
  v_combo jsonb;
  v_actor varchar(30);
  v_pc varchar(30);
BEGIN
  -- Validaciones previas (igual que antes)
  IF NOT EXISTS (
    SELECT 1 FROM public.cliente
    WHERE id_cliente = p_cliente AND estado = 'A'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CLIENTE_NOT_FOUND';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.usuario
    WHERE id_usuario = p_usuario AND estado = 'A' AND bloqueado = 'N'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'AUTOSERVICIO_USER_NOT_READY';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.distrito
    WHERE id_distrito = p_distrito AND estado = 'A'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'DISTRITO_NOT_FOUND';
  END IF;

  IF p_direccion IS NULL OR btrim(p_direccion) = '' OR char_length(p_direccion) > 150
    OR p_referencia IS NOT NULL AND char_length(p_referencia) > 150
    OR p_telefono IS NULL OR p_telefono !~ '^[0-9]{9}$'
    OR p_costo_envio IS NULL OR p_costo_envio < 0
    OR (p_lat_cliente IS NULL) <> (p_lng_cliente IS NULL)
    OR p_lat_cliente IS NOT NULL AND p_lat_cliente NOT BETWEEN -90 AND 90
    OR p_lng_cliente IS NOT NULL AND p_lng_cliente NOT BETWEEN -180 AND 180
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_VALIDATION_ERROR';
  END IF;

  -- Validar items
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_ITEMS_INVALID';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_ITEMS_INVALID';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS items(value)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
      OR coalesce(v_item ->> 'productoId', '') !~ '^[1-9][0-9]*$'
      OR coalesce(v_item ->> 'cantidad', '') !~ '^[1-9][0-9]*$'
      OR char_length(coalesce(v_item ->> 'nota', '')) > 150
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_ITEMS_INVALID';
    END IF;
  END LOOP;

  -- Validar combos (si se proporcionan)
  IF p_combos IS NOT NULL THEN
    IF jsonb_typeof(p_combos) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_COMBOS_INVALID';
    END IF;
    FOR v_combo IN SELECT value FROM jsonb_array_elements(p_combos) AS combos(value)
    LOOP
      IF jsonb_typeof(v_combo) IS DISTINCT FROM 'object'
        OR coalesce(v_combo ->> 'comboId', '') !~ '^[1-9][0-9]*$'
        OR coalesce(v_combo ->> 'cantidad', '') !~ '^[1-9][0-9]*$'
        OR char_length(coalesce(v_combo ->> 'nota', '')) > 150
      THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DELIVERY_COMBOS_INVALID';
      END IF;
    END LOOP;
  END IF;

  v_actor := 'CLIENTE:' || p_cliente::text;
  v_pc := CASE WHEN char_length(coalesce(p_pc, '')) <= 30 THEN nullif(p_pc, '') ELSE NULL END;

  -- Abrir pedido
  SELECT opened.o_id, opened.o_num
  INTO v_id_pedido, v_numero_pedido
  FROM public.fn_abrir_pedido_validado(
    3, p_usuario, NULL, p_cliente, NULL, 1, 'Delivery: ' || p_direccion
  ) AS opened;

  UPDATE public.pedido
  SET usucre = v_actor,
      pccre = v_pc
  WHERE id_pedido = v_id_pedido;

  -- Agregar ítems de producto
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS items(value)
  LOOP
    PERFORM public.fn_agregar_detalle_pedido(
      v_id_pedido,
      (v_item ->> 'productoId')::integer,
      (v_item ->> 'cantidad')::numeric,
      nullif(v_item ->> 'nota', ''),
      0
    );
  END LOOP;

  -- Agregar combos atómicamente (dentro de la misma TX)
  IF p_combos IS NOT NULL AND jsonb_array_length(p_combos) > 0 THEN
    FOR v_combo IN SELECT value FROM jsonb_array_elements(p_combos) AS combos(value)
    LOOP
      PERFORM public.fn_agregar_combo_a_pedido(
        v_id_pedido,
        p_cliente,
        (v_combo ->> 'comboId')::integer,
        (v_combo ->> 'cantidad')::integer,
        coalesce(nullif(v_combo ->> 'nota', ''), '')
      );
    END LOOP;
  END IF;

  -- Crear delivery
  INSERT INTO public.pedido_delivery (
    id_pedido,
    id_distrito,
    direccion_entrega,
    referencia,
    telefono_contacto,
    costo_envio,
    costo_envio_confirmado,
    lat_cliente,
    lng_cliente,
    usucre,
    pccre
  )
  VALUES (
    v_id_pedido,
    p_distrito,
    btrim(p_direccion),
    nullif(btrim(p_referencia), ''),
    p_telefono,
    round(p_costo_envio, 2),
    false,
    p_lat_cliente,
    p_lng_cliente,
    v_actor,
    v_pc
  )
  RETURNING pedido_delivery.id_pedidodelivery INTO v_id_delivery;

  RETURN QUERY
  SELECT v_id_delivery, 'P'::character(1), round(p_costo_envio, 2);
END;
$$;

-- Mantener la misma firma larga de permisos (el GRANT incluye el nuevo parámetro)
REVOKE ALL ON FUNCTION public.fn_crear_delivery_cliente(
  integer, integer, integer, varchar, varchar, varchar, numeric, numeric, numeric, jsonb, varchar
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.fn_crear_delivery_cliente(
  integer, integer, integer, varchar, varchar, varchar, numeric, numeric, numeric, jsonb, varchar, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_crear_delivery_cliente(
  integer, integer, integer, varchar, varchar, varchar, numeric, numeric, numeric, jsonb, varchar, jsonb
) TO service_role;

NOTIFY pgrst, 'reload schema';
