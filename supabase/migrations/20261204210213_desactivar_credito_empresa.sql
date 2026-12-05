DO $$
DECLARE
  v_metodos integer;
  v_desactivados integer;
BEGIN
  SELECT COUNT(*)
  INTO v_metodos
  FROM public.metodo_pago
  WHERE upper(btrim(n_metodopago)) = 'CREDITO EMPRESA';

  IF v_metodos <> 1 THEN
    RAISE EXCEPTION 'Se esperaba un único método CREDITO EMPRESA; se encontraron %.', v_metodos;
  END IF;

  UPDATE public.metodo_pago
  SET estado = 'I',
      usumod = 'desactivar-credito-empresa',
      pcmod = 'supabase-migration',
      fecmod = CURRENT_TIMESTAMP
  WHERE upper(btrim(n_metodopago)) = 'CREDITO EMPRESA'
    AND estado = 'A';

  GET DIAGNOSTICS v_desactivados = ROW_COUNT;
  IF v_desactivados NOT IN (0, 1) THEN
    RAISE EXCEPTION 'Se desactivaron % métodos; se esperaba uno como máximo.', v_desactivados;
  END IF;
END
$$;