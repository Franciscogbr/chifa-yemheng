DO $migration$
DECLARE
  v_signature regprocedure := 'public.fn_asignar_consumos_caja_unidades_parcial(integer,jsonb)'::regprocedure;
  v_definition text;
  v_prefix text;
  v_combo_loop text;
  v_marker text := E'  FOR v_combo_asignacion IN\n    SELECT asignacion.value, combo.value::integer AS combo_id';
  v_marker_position integer;
  v_stale_references integer;
BEGIN
  SELECT pg_get_functiondef(v_signature) INTO v_definition;
  v_definition := replace(v_definition, E'\r\n', E'\n');

  v_marker_position := strpos(v_definition, v_marker);
  IF v_marker_position = 0 THEN
    RAISE EXCEPTION 'Could not locate combo assignment loop in %', v_signature;
  END IF;

  v_prefix := substring(v_definition FROM 1 FOR v_marker_position - 1);
  v_combo_loop := substring(v_definition FROM v_marker_position);

  SELECT count(*) INTO v_stale_references
  FROM regexp_matches(v_combo_loop, E'\\mv_id\\M', 'g');
  IF v_stale_references <> 4 THEN
    RAISE EXCEPTION 'Expected four stale detail-ID references in combo assignment loop, found %',
      v_stale_references;
  END IF;

  v_combo_loop := regexp_replace(v_combo_loop, E'\\mv_id\\M', 'v_combo_id', 'g');
  EXECUTE v_prefix || v_combo_loop;
END;
$migration$;

NOTIFY pgrst, 'reload schema';