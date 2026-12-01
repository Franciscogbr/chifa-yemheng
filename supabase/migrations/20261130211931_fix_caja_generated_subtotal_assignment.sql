DO $migration$
DECLARE
  v_signature text;
  v_definition text;
  v_old text;
  v_new text;
  v_replacements integer;
  v_signatures text[] := ARRAY[
    'public.fn_asignar_consumos_caja_unidades(integer,jsonb)',
    'public.fn_asignar_consumos_caja_unidades_parcial(integer,jsonb)'
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures
  LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_definition;
    v_definition := replace(v_definition, E'\r\n', E'\n');

    v_old := E'sub_total = v_subtotal,\n';
    v_replacements := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    IF v_replacements <> 1 THEN
      RAISE EXCEPTION 'Expected one generated subtotal update in %, found %', v_signature, v_replacements;
    END IF;
    v_definition := replace(v_definition, v_old, '');

    v_old := E'descuento, sub_total,\n          nota_cocina,';
    v_new := E'descuento,\n          nota_cocina,';
    v_replacements := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    IF v_replacements <> 1 THEN
      RAISE EXCEPTION 'Expected one generated subtotal insert column in %, found %', v_signature, v_replacements;
    END IF;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := 'v_descuento, v_subtotal, v_detalle.nota_cocina,';
    v_new := 'v_descuento, v_detalle.nota_cocina,';
    v_replacements := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    IF v_replacements <> 1 THEN
      RAISE EXCEPTION 'Expected one generated subtotal insert value in %, found %', v_signature, v_replacements;
    END IF;
    v_definition := replace(v_definition, v_old, v_new);

    EXECUTE v_definition;
  END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';