CREATE OR REPLACE FUNCTION public.fn_reemplazar_receta_completa(
  p_producto integer,
  p_insumos jsonb,
  p_usucre character varying,
  p_pc character varying,
  p_solo_nueva boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_producto integer;
  v_insumo_ids integer[];
  v_total bigint;
  v_distintos bigint;
  v_insumo record;
BEGIN
  IF p_insumos IS NULL OR jsonb_typeof(p_insumos) <> 'array' THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  IF jsonb_array_length(p_insumos) = 0 OR jsonb_array_length(p_insumos) > 100 THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  SELECT producto.id_producto
    INTO v_producto
  FROM public.producto AS producto
  WHERE producto.id_producto = p_producto
    AND producto.estado = 'A'
    AND producto.tipo_producto <> 'I'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCTO_INVALIDO';
  END IF;

  IF p_solo_nueva AND EXISTS (
    SELECT 1
    FROM public.receta
    WHERE id_producto = p_producto
      AND estado IN ('A', 'I')
  ) THEN
    RAISE EXCEPTION 'RECETA_EXISTENTE';
  END IF;

  SELECT count(*), count(DISTINCT elemento."insumoId"), array_agg(elemento."insumoId")
    INTO v_total, v_distintos, v_insumo_ids
  FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric);

  IF v_total IS NULL OR v_total = 0
    OR v_total <> v_distintos
    OR EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric)
      WHERE elemento."insumoId" IS NULL
        OR elemento.cantidad IS NULL
        OR elemento.cantidad <= 0
        OR elemento.cantidad > 9999999.999
        OR trunc(elemento.cantidad, 3) <> elemento.cantidad
    )
  THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_insumo_ids) AS seleccionado(id_insumo)
    LEFT JOIN public.producto AS producto
      ON producto.id_producto = seleccionado.id_insumo
      AND producto.estado = 'A'
      AND producto.tipo_producto = 'I'
    WHERE producto.id_producto IS NULL
  ) THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  UPDATE public.receta AS receta
  SET estado = 'I',
      usumod = p_usucre,
      pcmod = left(p_pc, 30),
      fecmod = CURRENT_TIMESTAMP
  WHERE receta.id_producto = p_producto
    AND receta.estado IN ('A', 'I')
    AND NOT (receta.id_insumo = ANY(v_insumo_ids));

  FOR v_insumo IN
    SELECT elemento."insumoId" AS id_insumo, elemento.cantidad
    FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric)
  LOOP
    UPDATE public.receta
    SET cantidad = v_insumo.cantidad,
        estado = 'A',
        usumod = p_usucre,
        pcmod = left(p_pc, 30),
        fecmod = CURRENT_TIMESTAMP
    WHERE id_producto = p_producto
      AND id_insumo = v_insumo.id_insumo;

    IF NOT FOUND THEN
      INSERT INTO public.receta (
        id_producto, id_insumo, cantidad, usucre, pccre, feccre, estado
      ) VALUES (
        p_producto, v_insumo.id_insumo, v_insumo.cantidad, p_usucre,
        left(p_pc, 30), CURRENT_TIMESTAMP, 'A'
      );
    END IF;
  END LOOP;

  RETURN p_producto;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reemplazar_receta_completa(integer, jsonb, character varying, character varying, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reemplazar_receta_completa(integer, jsonb, character varying, character varying, boolean)
  TO service_role;