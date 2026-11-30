DO $$
DECLARE
  v_faltantes text[];
BEGIN
  SELECT array_agg(seleccionado.nombre)
  INTO v_faltantes
  FROM (
    VALUES
      ('ARROZ GRANO LARGO'),
      ('PECHUGA DE POLLO'),
      ('ALITAS DE POLLO'),
      ('HUEVO'),
      ('FIDEO TALLARÍN'),
      ('CARNE DE RES'),
      ('CARNE DE CHANCHO'),
      ('CHANCHO ASADO')
  ) AS seleccionado(nombre)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.producto AS producto
    WHERE producto.tipo_producto = 'I'
      AND upper(btrim(producto.n_producto)) = seleccionado.nombre
  );

  IF COALESCE(cardinality(v_faltantes), 0) > 0 THEN
    RAISE EXCEPTION 'INSUMOS_CONTROLADOS_FALTANTES: %', array_to_string(v_faltantes, ', ');
  END IF;
END;
$$;

UPDATE public.producto AS producto
SET controla_stock = CASE
      WHEN upper(btrim(producto.n_producto)) IN (
        'ARROZ GRANO LARGO',
        'PECHUGA DE POLLO',
        'ALITAS DE POLLO',
        'HUEVO',
        'FIDEO TALLARÍN',
        'CARNE DE RES',
        'CARNE DE CHANCHO',
        'CHANCHO ASADO'
      ) THEN 'S'
      ELSE 'N'
    END,
    usumod = 'insumos-control-stock',
    pcmod = 'supabase-migration',
    fecmod = CURRENT_TIMESTAMP
WHERE producto.tipo_producto = 'I'
  AND producto.controla_stock IS DISTINCT FROM CASE
    WHEN upper(btrim(producto.n_producto)) IN (
      'ARROZ GRANO LARGO',
      'PECHUGA DE POLLO',
      'ALITAS DE POLLO',
      'HUEVO',
      'FIDEO TALLARÍN',
      'CARNE DE RES',
      'CARNE DE CHANCHO',
      'CHANCHO ASADO'
    ) THEN 'S'
    ELSE 'N'
  END;

UPDATE public.receta AS receta
SET estado = 'I',
    usumod = 'insumos-control-stock',
    pcmod = 'supabase-migration',
    fecmod = CURRENT_TIMESTAMP
FROM public.producto AS insumo,
     public.producto AS plato
WHERE receta.id_insumo = insumo.id_producto
  AND receta.id_producto = plato.id_producto
  AND receta.estado = 'A'
  AND insumo.tipo_producto = 'I'
  AND insumo.controla_stock = 'N'
  AND upper(btrim(plato.n_producto)) <> 'PLÁTANO FRITO CON MIEL';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.producto AS plato
    WHERE plato.estado = 'A'
      AND plato.tipo_producto IN ('P', 'B')
      AND upper(btrim(plato.n_producto)) <> 'PLÁTANO FRITO CON MIEL'
      AND NOT EXISTS (
        SELECT 1
        FROM public.receta AS receta
        WHERE receta.id_producto = plato.id_producto
          AND receta.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION 'RECETA_ACTIVA_SIN_INSUMOS_CONTROLADOS';
  END IF;
END;
$$;