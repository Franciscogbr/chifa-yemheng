DO $migration$
DECLARE
  v_definition text;
  v_prefix text;
  v_combo text;
  v_marker text := E'  FOR v_asignacion IN\n    SELECT asignacion.value, combo.value::integer AS combo_id';
  v_marker_position integer;
  v_old text := 'v_asignacion.value ->>';
  v_expected_replacements integer;
BEGIN
  SELECT pg_get_functiondef(
    'public.fn_asignar_consumos_caja_unidades(integer,jsonb)'::regprocedure
  ) INTO v_definition;

  v_expected_replacements :=
    (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  IF v_expected_replacements <> 2 THEN
    RAISE EXCEPTION 'Unexpected assignment-variable references in fn_asignar_consumos_caja_unidades: %',
      v_expected_replacements;
  END IF;

  v_definition := replace(v_definition, v_old, 'v_asignacion ->>');
  EXECUTE v_definition;

  SELECT pg_get_functiondef(
    'public.fn_asignar_consumos_caja_unidades_parcial(integer,jsonb)'::regprocedure
  ) INTO v_definition;

  IF (length(v_definition) - length(replace(v_definition, '  v_asignacion jsonb;', ''))) /
     length('  v_asignacion jsonb;') <> 1 THEN
    RAISE EXCEPTION 'Could not locate assignment variable declaration in fn_asignar_consumos_caja_unidades_parcial';
  END IF;
  v_definition := replace(
    v_definition,
    '  v_asignacion jsonb;',
    '  v_asignacion jsonb;' || E'\n  v_combo_asignacion record;'
  );

  v_marker_position := strpos(v_definition, v_marker);
  IF v_marker_position = 0 THEN
    RAISE EXCEPTION 'Could not locate combo assignment loop in fn_asignar_consumos_caja_unidades_parcial';
  END IF;

  v_prefix := substring(v_definition FROM 1 FOR v_marker_position - 1);
  v_combo := substring(v_definition FROM v_marker_position);
  v_expected_replacements :=
    (length(v_prefix) - length(replace(v_prefix, v_old, ''))) / length(v_old);
  IF v_expected_replacements <> 2 THEN
    RAISE EXCEPTION 'Unexpected partial assignment-variable references before combo loop: %',
      v_expected_replacements;
  END IF;
  v_prefix := replace(v_prefix, v_old, 'v_asignacion ->>');

  IF strpos(v_combo, 'v_asignacion.combo_id') = 0
     OR strpos(v_combo, 'v_asignacion.value') = 0 THEN
    RAISE EXCEPTION 'Could not locate combo assignment record fields';
  END IF;
  v_combo := replace(v_combo, 'v_asignacion.combo_id', 'v_combo_asignacion.combo_id');
  v_combo := replace(v_combo, 'v_asignacion.value', 'v_combo_asignacion.value');
  v_combo := replace(v_combo, 'FOR v_asignacion IN', 'FOR v_combo_asignacion IN');

  EXECUTE v_prefix || v_combo;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
