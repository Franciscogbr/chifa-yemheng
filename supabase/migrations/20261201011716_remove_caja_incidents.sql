CREATE OR REPLACE FUNCTION public.fn_solicitar_cierre_arqueo(
  p_apertura integer,
  p_usuario integer,
  p_denominaciones jsonb,
  p_observacion character varying
)
RETURNS TABLE (
  sistema numeric,
  declarado numeric,
  diferencia numeric,
  resultado character varying,
  id_incidencia bigint,
  requiere_supervisor boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  elem jsonb;
  v_contado numeric(12,2) := 0;
  v_sistema numeric(12,2) := 0;
  v_declarado numeric(12,2) := 0;
  v_diferencia numeric(12,2) := 0;
  v_estado character varying(10);
BEGIN
  SELECT ac.monto_sistema INTO v_sistema
  FROM public.apertura_caja AS ac
  WHERE ac.id_aperturacaja = p_apertura
    AND ac.situacion = 'A'
    AND ac.estado = 'A'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'TURNO_NO_ABIERTO';
  END IF;

  IF jsonb_typeof(p_denominaciones) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING MESSAGE = 'DENOMINACIONES_INVALIDAS';
  END IF;

  IF jsonb_array_length(p_denominaciones) = 0 THEN
    v_contado := v_sistema;
  ELSE
    FOR elem IN SELECT value FROM jsonb_array_elements(p_denominaciones)
    LOOP
      IF NOT (elem ? 'valor') OR NOT (elem ? 'cantidad')
         OR (elem ->> 'valor')::numeric <= 0
         OR (elem ->> 'cantidad')::int < 0
         OR COALESCE(elem ->> 'tipo', 'BILLETE') NOT IN ('BILLETE', 'MONEDA') THEN
        RAISE EXCEPTION USING MESSAGE = 'DENOMINACIONES_INVALIDAS';
      END IF;
    END LOOP;

    SELECT round(COALESCE(sum((e ->> 'valor')::numeric * (e ->> 'cantidad')::int), 0), 2)
    INTO v_contado
    FROM jsonb_array_elements(p_denominaciones) AS e;
  END IF;

  SELECT r.sistema, r.declarado, r.diferencia
  INTO v_sistema, v_declarado, v_diferencia
  FROM public.fn_solicitar_cierre_caja(
    p_apertura,
    p_usuario,
    v_contado,
    COALESCE(BTRIM(p_observacion), '')
  ) AS r;

  v_diferencia := round(COALESCE(v_diferencia, 0), 2);
  CASE
    WHEN v_diferencia < 0 THEN v_estado := 'FALTANTE';
    WHEN v_diferencia > 0 THEN v_estado := 'SOBRANTE';
    ELSE v_estado := 'CUADRADO';
  END CASE;

  IF v_estado <> 'CUADRADO'
     AND COALESCE(BTRIM(p_observacion), '') = '' THEN
    RAISE EXCEPTION USING MESSAGE = 'OBSERVACION_REQUERIDA';
  END IF;

  FOR elem IN SELECT value FROM jsonb_array_elements(p_denominaciones)
  LOOP
    INSERT INTO public.arqueo_denominacion (
      id_aperturacaja, valor, tipo, cantidad, fecmod, usumod
    ) VALUES (
      p_apertura,
      round((elem ->> 'valor')::numeric, 2),
      COALESCE(elem ->> 'tipo', 'BILLETE'),
      (elem ->> 'cantidad')::int,
      CURRENT_TIMESTAMP,
      current_user
    )
    ON CONFLICT (id_aperturacaja, valor)
    DO UPDATE SET cantidad = (elem ->> 'cantidad')::int,
                  tipo = COALESCE(elem ->> 'tipo', EXCLUDED.tipo),
                  fecmod = CURRENT_TIMESTAMP,
                  usumod = current_user;
  END LOOP;

  RETURN QUERY SELECT
    v_sistema,
    v_declarado,
    v_diferencia,
    CASE WHEN v_estado = 'CUADRADO' THEN 'CUADRADA' ELSE v_estado END,
    NULL::bigint,
    false;
END;
$$;

COMMENT ON FUNCTION public.fn_solicitar_cierre_arqueo(integer, integer, jsonb, character varying) IS
  'Registra el arqueo y cierra inmediatamente el turno sin aprobación. El saldo teórico, monto declarado y diferencia quedan registrados en apertura_caja.';

NOTIFY pgrst, 'reload schema';