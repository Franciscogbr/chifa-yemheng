-- Preserve the deployed function body and fix its cash balance adjustment.
DO $migration$
DECLARE
  v_signature regprocedure :=
    'public.fn_cobrar_participante_atomic(integer,integer,integer,integer,character varying,jsonb,integer,character varying,character varying)'::regprocedure;
  v_definition text;
  v_updated_definition text;
  v_replacement_count integer;
  v_pattern constant text :=
    'v_suma_efectivo[[:space:]]*-[[:space:]]*\(CASE WHEN v_afecta_efectivo = ''S'' THEN v_total ELSE 0 END\)';
BEGIN
  v_definition := pg_get_functiondef(v_signature);

  SELECT count(*) INTO v_replacement_count
  FROM regexp_matches(v_definition, v_pattern, 'g');
  IF v_replacement_count <> 1 THEN
    RAISE EXCEPTION
      'Expected one participant cash balance expression, found %',
      v_replacement_count;
  END IF;

  v_updated_definition := regexp_replace(
    v_definition,
    v_pattern,
    'v_suma_efectivo',
    'g'
  );
  EXECUTE v_updated_definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
