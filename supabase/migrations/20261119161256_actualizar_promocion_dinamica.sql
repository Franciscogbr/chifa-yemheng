DROP FUNCTION IF EXISTS public.fn_guardar_promocion(
  integer, varchar, varchar, timestamptz, timestamptz, integer, integer,
  character, integer[], varchar, varchar
);

CREATE OR REPLACE FUNCTION public.fn_guardar_promocion(
  p_id_promocion integer,
  p_nombre varchar,
  p_cantidad_compra integer,
  p_cantidad_gratis integer,
  p_fecha_inicio timestamptz,
  p_fecha_fin timestamptz,
  p_usos_maximos integer,
  p_usos_maximos_cliente integer,
  p_estado character,
  p_productos_excluidos integer[],
  p_usuario varchar,
  p_pc varchar
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_promocion integer;
  v_tipo varchar(22);
BEGIN
  IF p_nombre IS NULL OR btrim(p_nombre) = ''
    OR p_cantidad_compra IS NULL
    OR p_cantidad_gratis IS NULL
    OR p_cantidad_compra <= 1
    OR p_cantidad_gratis <= 0
    OR p_cantidad_gratis >= p_cantidad_compra
    OR p_estado NOT IN ('A', 'I')
    OR p_fecha_inicio IS NULL
    OR p_fecha_fin IS NULL
    OR p_fecha_inicio >= p_fecha_fin
    OR p_usos_maximos IS NOT NULL AND p_usos_maximos <= 0
    OR p_usos_maximos_cliente IS NOT NULL AND p_usos_maximos_cliente <= 0
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'PROMOCION_VALIDATION_ERROR';
  END IF;

  v_tipo := p_cantidad_compra::text || 'X' || p_cantidad_gratis::text;

  IF EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_productos_excluidos, ARRAY[]::integer[])) AS x(id_producto)
    LEFT JOIN public.producto AS prod ON prod.id_producto = x.id_producto
    WHERE prod.id_producto IS NULL OR prod.tipo_producto NOT IN ('P', 'B')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'PROMOCION_PRODUCTO_INVALIDO';
  END IF;

  IF p_id_promocion IS NULL THEN
    INSERT INTO public.promocion (
      nombre, tipo, cantidad_compra, cantidad_gratis, fecha_inicio, fecha_fin,
      usos_maximos, usos_maximos_cliente, estado, usucre, pccre
    )
    VALUES (
      btrim(p_nombre), v_tipo, p_cantidad_compra, p_cantidad_gratis, p_fecha_inicio, p_fecha_fin,
      p_usos_maximos, p_usos_maximos_cliente, p_estado, p_usuario, p_pc
    )
    RETURNING id_promocion INTO v_id_promocion;
  ELSE
    UPDATE public.promocion
    SET nombre = btrim(p_nombre),
        tipo = v_tipo,
        cantidad_compra = p_cantidad_compra,
        cantidad_gratis = p_cantidad_gratis,
        fecha_inicio = p_fecha_inicio,
        fecha_fin = p_fecha_fin,
        usos_maximos = p_usos_maximos,
        usos_maximos_cliente = p_usos_maximos_cliente,
        estado = p_estado,
        usumod = p_usuario,
        pcmod = p_pc,
        fecmod = CURRENT_TIMESTAMP
    WHERE id_promocion = p_id_promocion
    RETURNING id_promocion INTO v_id_promocion;

    IF v_id_promocion IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'PROMOCION_NOT_FOUND';
    END IF;
  END IF;

  DELETE FROM public.promocion_producto_excluido
  WHERE id_promocion = v_id_promocion;

  INSERT INTO public.promocion_producto_excluido (id_promocion, id_producto)
  SELECT v_id_promocion, x.id_producto
  FROM (
    SELECT DISTINCT unnest(COALESCE(p_productos_excluidos, ARRAY[]::integer[])) AS id_producto
  ) AS x;

  RETURN v_id_promocion;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guardar_promocion(
  integer, varchar, integer, integer, timestamptz, timestamptz, integer, integer,
  character, integer[], varchar, varchar
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_guardar_promocion(
  integer, varchar, integer, integer, timestamptz, timestamptz, integer, integer,
  character, integer[], varchar, varchar
) TO service_role;