-- Activa el control de stock y establece 20 unidades iniciales por cada bebida.
DO $$
DECLARE
  v_actualizados integer;
BEGIN
  IF (
    SELECT COUNT(DISTINCT producto.n_producto)
    FROM public.producto AS producto
    JOIN public.categoria_producto AS categoria
      ON categoria.id_categoriaproducto = producto.id_categoriaproducto
    WHERE categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
      AND producto.tipo_producto = 'B'
      AND producto.n_producto IN (
        'Gaseosa cola 300 ml',
        'Gaseosa cola 500 ml',
        'Gaseosa cola 1.5 L',
        'Gaseosa cola sin azúcar 300 ml',
        'Gaseosa cola sin azúcar 500 ml',
        'Gaseosa cola sin azúcar 1.5 L',
        'Gaseosa amarilla 300 ml',
        'Gaseosa amarilla 500 ml',
        'Gaseosa amarilla 1.5 L',
        'Gaseosa lima-limón 300 ml',
        'Gaseosa lima-limón 500 ml',
        'Gaseosa lima-limón 1.5 L',
        'Gaseosa naranja 300 ml',
        'Gaseosa naranja 500 ml',
        'Gaseosa naranja 1.5 L',
        'Agua sin gas 500 ml',
        'Agua sin gas 625 ml',
        'Agua sin gas 1.5 L',
        'Agua con gas 500 ml',
        'Agua con gas 1 L',
        'Agua con gas 1.5 L',
        'Té helado limón 300 ml',
        'Té helado limón 500 ml',
        'Té helado limón 1 L',
        'Néctar de durazno 300 ml',
        'Néctar de durazno 500 ml',
        'Néctar de durazno 1 L',
        'Bebida isotónica 500 ml',
        'Bebida isotónica 625 ml',
        'Bebida isotónica 1 L'
      )
  ) <> 30 THEN
    RAISE EXCEPTION 'Se esperaban 30 bebidas embotelladas para cargar el stock inicial.';
  END IF;

  UPDATE public.producto AS producto
  SET controla_stock = 'S',
      stock_actual = 20,
      usumod = 'stock-inicial-bebidas',
      pcmod = 'supabase-migration',
      fecmod = CURRENT_TIMESTAMP
  FROM public.categoria_producto AS categoria
  WHERE categoria.id_categoriaproducto = producto.id_categoriaproducto
    AND categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
    AND producto.tipo_producto = 'B'
    AND producto.n_producto IN (
      'Gaseosa cola 300 ml',
      'Gaseosa cola 500 ml',
      'Gaseosa cola 1.5 L',
      'Gaseosa cola sin azúcar 300 ml',
      'Gaseosa cola sin azúcar 500 ml',
      'Gaseosa cola sin azúcar 1.5 L',
      'Gaseosa amarilla 300 ml',
      'Gaseosa amarilla 500 ml',
      'Gaseosa amarilla 1.5 L',
      'Gaseosa lima-limón 300 ml',
      'Gaseosa lima-limón 500 ml',
      'Gaseosa lima-limón 1.5 L',
      'Gaseosa naranja 300 ml',
      'Gaseosa naranja 500 ml',
      'Gaseosa naranja 1.5 L',
      'Agua sin gas 500 ml',
      'Agua sin gas 625 ml',
      'Agua sin gas 1.5 L',
      'Agua con gas 500 ml',
      'Agua con gas 1 L',
      'Agua con gas 1.5 L',
      'Té helado limón 300 ml',
      'Té helado limón 500 ml',
      'Té helado limón 1 L',
      'Néctar de durazno 300 ml',
      'Néctar de durazno 500 ml',
      'Néctar de durazno 1 L',
      'Bebida isotónica 500 ml',
      'Bebida isotónica 625 ml',
      'Bebida isotónica 1 L'
    )
    AND producto.controla_stock = 'N'
    AND COALESCE(producto.stock_actual, 0) = 0;

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  IF v_actualizados <> 30 THEN
    RAISE EXCEPTION 'Se actualizaron % productos; se esperaban 30.', v_actualizados;
  END IF;
END
$$;