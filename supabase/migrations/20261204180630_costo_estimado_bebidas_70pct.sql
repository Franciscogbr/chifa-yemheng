-- Costo provisional solicitado: 70% del precio de venta (margen bruto estimado 30%).
-- Reemplazar estos valores con los costos reales del proveedor cuando estén disponibles.
DO $$
DECLARE
  v_actualizados integer;
BEGIN
  IF (
    SELECT COUNT(*)
    FROM public.producto AS producto
    JOIN public.categoria_producto AS categoria
      ON categoria.id_categoriaproducto = producto.id_categoriaproducto
    WHERE categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
      AND producto.tipo_producto = 'B'
  ) <> 30 THEN
    RAISE EXCEPTION 'Se esperaban exactamente 30 bebidas embotelladas para calcular costos.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.producto AS producto
    JOIN public.categoria_producto AS categoria
      ON categoria.id_categoriaproducto = producto.id_categoriaproducto
    WHERE categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
      AND producto.tipo_producto = 'B'
      AND (producto.costo <> 0 OR producto.precio <= 0)
  ) THEN
    RAISE EXCEPTION 'Los costos o precios de las bebidas cambiaron; revise antes de aplicar la estimación.';
  END IF;

  UPDATE public.producto AS producto
  SET costo = ROUND(producto.precio * 0.70, 2),
      usumod = 'costo-estimado-bebidas',
      pcmod = 'supabase-migration',
      fecmod = CURRENT_TIMESTAMP
  FROM public.categoria_producto AS categoria
  WHERE categoria.id_categoriaproducto = producto.id_categoriaproducto
    AND categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
    AND producto.tipo_producto = 'B'
    AND producto.costo = 0;

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  IF v_actualizados <> 30 THEN
    RAISE EXCEPTION 'Se actualizaron % productos; se esperaban 30.', v_actualizados;
  END IF;
END
$$;