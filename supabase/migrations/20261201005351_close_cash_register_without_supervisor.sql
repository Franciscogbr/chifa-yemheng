CREATE OR REPLACE FUNCTION public.fn_auditar_cierre_caja()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor integer;
  v_accion varchar(20);
  v_old jsonb;
  v_new jsonb;
  v_terminal text;
  v_auditoria_id bigint;
BEGIN
  IF OLD.situacion IS NOT DISTINCT FROM NEW.situacion THEN
    RETURN NULL;
  END IF;

  v_actor := COALESCE(NEW.id_usuariocierre, NEW.id_usuario_solicita_cierre, NEW.id_usuario);
  v_accion := CASE NEW.situacion
    WHEN 'P' THEN 'SOLICITUD_CIERRE'
    WHEN 'C' THEN
      CASE
        WHEN NEW.id_usuariocierre = NEW.id_usuario_solicita_cierre THEN 'CIERRE_DIRECTO'
        ELSE 'CIERRE_VALIDADO'
      END
    ELSE 'CAMBIO_ESTADO'
  END;
  v_terminal := LEFT(COALESCE(
    NULLIF(current_setting('app.audit_terminal', true), ''),
    NULLIF(NEW.pcmod, ''),
    NULLIF(NEW.pccre, '')
  ), 45);
  v_old := jsonb_build_object(
    'id_caja', OLD.id_caja,
    'id_usuario', OLD.id_usuario,
    'situacion', OLD.situacion,
    'monto_sistema', OLD.monto_sistema,
    'monto_declarado', OLD.monto_declarado,
    'diferencia', OLD.diferencia
  );
  v_new := jsonb_build_object(
    'id_caja', NEW.id_caja,
    'id_usuario', NEW.id_usuario,
    'id_usuario_solicita_cierre', NEW.id_usuario_solicita_cierre,
    'id_usuariocierre', NEW.id_usuariocierre,
    'situacion', NEW.situacion,
    'monto_sistema', NEW.monto_sistema,
    'monto_declarado', NEW.monto_declarado,
    'diferencia', NEW.diferencia,
    'f_solicitud_cierre', NEW.f_solicitud_cierre,
    'f_cierre', NEW.f_cierre
  );

  SELECT a.id_auditoria
  INTO v_auditoria_id
  FROM public.auditoria AS a
  WHERE a.n_tabla = 'APERTURA_CAJA'
    AND a.accion = v_accion
    AND a.id_registro = NEW.id_aperturacaja
    AND a.id_usuario = v_actor
    AND a.f_evento >= transaction_timestamp()
  ORDER BY a.id_auditoria DESC
  LIMIT 1;

  IF v_auditoria_id IS NOT NULL THEN
    UPDATE public.auditoria
    SET valor_anterior = v_old::text,
        valor_nuevo = v_new::text,
        terminal = COALESCE(terminal, v_terminal)
    WHERE id_auditoria = v_auditoria_id;
  ELSE
    INSERT INTO public.auditoria (
      id_usuario, n_tabla, accion, id_registro,
      valor_anterior, valor_nuevo, terminal
    )
    VALUES (
      v_actor, 'APERTURA_CAJA', v_accion, NEW.id_aperturacaja,
      v_old::text, v_new::text, v_terminal
    );
  END IF;

  RETURN NULL;
END;
$$;

WITH pendientes AS MATERIALIZED (
  SELECT ac.id_aperturacaja
  FROM public.apertura_caja AS ac
  WHERE ac.situacion = 'P'
    AND ac.estado = 'A'
),
cerrados AS (
  UPDATE public.apertura_caja AS ac
  SET situacion = 'C',
      id_usuariocierre = COALESCE(ac.id_usuario_solicita_cierre, ac.id_usuario),
      f_cierre = COALESCE(ac.f_cierre, ac.f_solicitud_cierre, transaction_timestamp()),
      usumod = COALESCE(ac.id_usuario_solicita_cierre, ac.id_usuario)::text,
      fecmod = transaction_timestamp()
  FROM pendientes AS p
  WHERE ac.id_aperturacaja = p.id_aperturacaja
  RETURNING ac.id_caja, ac.id_usuariocierre
)
UPDATE public.caja AS c
SET aperturada = 'N',
    usumod = cerrados.id_usuariocierre::text,
    fecmod = transaction_timestamp()
FROM cerrados
WHERE c.id_caja = cerrados.id_caja
  AND NOT EXISTS (
    SELECT 1
    FROM public.apertura_caja AS abierta
    WHERE abierta.id_caja = c.id_caja
      AND abierta.estado = 'A'
      AND abierta.situacion = 'A'
  );

CREATE OR REPLACE FUNCTION public.fn_solicitar_cierre_caja(
  p_apertura integer,
  p_usuario integer,
  p_declarado numeric,
  p_observacion character varying
)
RETURNS TABLE (sistema numeric, declarado numeric, diferencia numeric)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caja integer;
  v_sistema numeric(12,2);
BEGIN
  SELECT ac.id_caja, ac.monto_sistema
  INTO v_caja, v_sistema
  FROM public.apertura_caja AS ac
  WHERE ac.id_aperturacaja = p_apertura
    AND ac.situacion = 'A'
    AND ac.estado = 'A'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TURNO_NO_ABIERTO';
  END IF;
  IF p_declarado IS NULL OR p_declarado < 0 THEN
    RAISE EXCEPTION 'MONTO_INVALIDO';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.pedido AS p
    JOIN public.mesa AS m ON m.id_mesa = p.id_mesa
    JOIN public.estado_mesa AS em ON em.id_estadomesa = m.id_estadomesa
    WHERE p.facturado = 'N'
      AND p.anulado = 'N'
      AND p.estado = 'A'
      AND em.descripcion = 'POR COBRAR'
  ) THEN
    RAISE EXCEPTION 'PEDIDOS_POR_COBRAR';
  END IF;

  UPDATE public.apertura_caja AS ac
  SET situacion = 'C',
      monto_declarado = p_declarado,
      diferencia = p_declarado - v_sistema,
      observacion = NULLIF(LEFT(BTRIM(p_observacion), 200), ''),
      id_usuario_solicita_cierre = p_usuario,
      f_solicitud_cierre = CURRENT_TIMESTAMP,
      id_usuariocierre = p_usuario,
      f_cierre = CURRENT_TIMESTAMP,
      usumod = p_usuario::text,
      fecmod = CURRENT_TIMESTAMP
  WHERE ac.id_aperturacaja = p_apertura;

  UPDATE public.caja AS c
  SET aperturada = 'N',
      usumod = p_usuario::text,
      fecmod = CURRENT_TIMESTAMP
  WHERE c.id_caja = v_caja;

  RETURN QUERY SELECT v_sistema, p_declarado, p_declarado - v_sistema;
END;
$$;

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
  v_id_incidencia bigint := NULL;
  v_nivel character varying(10);
  v_id_caja integer;
  v_id_cajero integer;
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

  SELECT ac.id_caja, ac.id_usuario
  INTO v_id_caja, v_id_cajero
  FROM public.apertura_caja AS ac
  WHERE ac.id_aperturacaja = p_apertura;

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

  IF abs(v_diferencia) > 50 THEN
    v_nivel := 'CRITICA';
  ELSIF abs(v_diferencia) > 10 THEN
    v_nivel := 'MEDIA';
  END IF;

  IF v_nivel IS NOT NULL AND v_id_caja IS NOT NULL THEN
    INSERT INTO public.incidencia_caja (
      id_aperturacaja, id_caja, id_cajero, diferencia, nivel, estado, motivo, feccre
    ) VALUES (
      p_apertura, v_id_caja, v_id_cajero,
      v_diferencia, v_nivel, 'PENDIENTE',
      COALESCE(BTRIM(p_observacion), ''),
      CURRENT_TIMESTAMP
    )
    RETURNING incidencia_caja.id INTO v_id_incidencia;
  END IF;

  RETURN QUERY SELECT
    v_sistema,
    v_declarado,
    v_diferencia,
    CASE WHEN v_estado = 'CUADRADO' THEN 'CUADRADA' ELSE v_estado END,
    v_id_incidencia,
    false;
END;
$$;

COMMENT ON FUNCTION public.fn_solicitar_cierre_arqueo(integer, integer, jsonb, character varying) IS
  'Registra el arqueo y cierra inmediatamente el turno sin aprobación. Las diferencias superiores a 10 generan incidencias para seguimiento, pero no bloquean el cierre.';

DROP FUNCTION IF EXISTS public.fn_confirmar_cierre_caja(integer, integer);
DROP FUNCTION IF EXISTS public.fn_rechazar_cierre_caja(integer, integer);

NOTIFY pgrst, 'reload schema';