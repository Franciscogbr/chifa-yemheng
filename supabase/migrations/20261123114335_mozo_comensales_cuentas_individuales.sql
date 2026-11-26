-- Keep temporary diner rows for receipt lineage; deactivate them after the table is settled.
ALTER TABLE public.cliente
  ADD COLUMN IF NOT EXISTS es_comensal_temporal boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.fn_abrir_pedido_mozo(
  p_tipo integer,
  p_usuario integer,
  p_mesa integer,
  p_comensales integer,
  p_obs character varying,
  p_nombres_comensales text[],
  p_logeo character varying,
  p_pc character varying
)
RETURNS TABLE (o_id integer, o_num character varying)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido_id integer;
  v_numero character varying;
  v_capacidad integer;
  v_nombre text;
  v_id_persona integer;
  v_id_cliente integer;
  v_nombre_normalizado text;
BEGIN
  IF p_tipo IS DISTINCT FROM 1
     OR p_mesa IS NULL
     OR p_comensales IS NULL
     OR p_comensales < 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  SELECT m.capacidad
    INTO v_capacidad
  FROM public.mesa AS m
  WHERE m.id_mesa = p_mesa;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NOT_FOUND';
  END IF;
  IF p_comensales > v_capacidad THEN
    RAISE EXCEPTION USING MESSAGE = 'CAPACIDAD_INSUFICIENTE';
  END IF;
  IF COALESCE(cardinality(p_nombres_comensales), 0) > p_comensales
     OR EXISTS (
       SELECT 1
       FROM unnest(COALESCE(p_nombres_comensales, ARRAY[]::text[])) AS nombre
       WHERE btrim(nombre) = ''
          OR length(btrim(nombre)) > 80
     ) THEN
    RAISE EXCEPTION USING MESSAGE = 'COMENSALES_INVALIDOS';
  END IF;

  SELECT opened.o_id, opened.o_num
    INTO v_pedido_id, v_numero
  FROM public.fn_abrir_pedido_validado(
    p_tipo, p_usuario, p_mesa, NULL, NULL, p_comensales, COALESCE(p_obs, '')
  ) AS opened;

  FOREACH v_nombre IN ARRAY COALESCE(p_nombres_comensales, ARRAY[]::text[])
  LOOP
    v_nombre_normalizado := btrim(v_nombre);

    INSERT INTO public.persona (
      id_persona, nombre, estado, usucre, pccre, feccre
    ) VALUES (
      nextval('public.persona_id_persona_seq'),
      v_nombre_normalizado,
      'A',
      p_logeo,
      NULLIF(p_pc, ''),
      CURRENT_TIMESTAMP
    )
    RETURNING id_persona INTO v_id_persona;

    INSERT INTO public.cliente (
      id_cliente, id_persona, id_empresa, tipo_cliente, estado,
      es_comensal_temporal, usucre, pccre, feccre
    ) VALUES (
      nextval('public.cliente_id_cliente_seq'),
      v_id_persona,
      NULL,
      'N',
      'A',
      true,
      p_logeo,
      NULLIF(p_pc, ''),
      CURRENT_TIMESTAMP
    )
    RETURNING id_cliente INTO v_id_cliente;

    PERFORM public.fn_registrar_participante_comanda(v_pedido_id, v_id_cliente);
  END LOOP;

  IF cardinality(COALESCE(p_nombres_comensales, ARRAY[]::text[])) > 0 THEN
    UPDATE public.pedido
    SET modo_pago_mesa = 'POR_CONSUMO',
        usumod = p_logeo,
        pcmod = NULLIF(p_pc, ''),
        fecmod = CURRENT_TIMESTAMP
    WHERE id_pedido = v_pedido_id;
  END IF;

  RETURN QUERY SELECT v_pedido_id, v_numero;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_abrir_pedido_mozo(
  integer, integer, integer, integer, character varying, text[], character varying, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_abrir_pedido_mozo(
  integer, integer, integer, integer, character varying, text[], character varying, character varying
) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_inactivar_comensales_temporales_pedido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.mesa_liquidada IS TRUE AND OLD.mesa_liquidada IS DISTINCT FROM TRUE THEN
    UPDATE public.cliente AS c
    SET estado = 'I',
        usumod = 'SYSTEM',
        fecmod = CURRENT_TIMESTAMP
    FROM public.pedido_participante AS pp
    WHERE pp.id_pedido = NEW.id_pedido
      AND pp.id_cliente = c.id_cliente
      AND c.es_comensal_temporal IS TRUE
      AND c.estado = 'A';

    UPDATE public.persona AS pe
    SET estado = 'I',
        usumod = 'SYSTEM',
        fecmod = CURRENT_TIMESTAMP
    FROM public.pedido_participante AS pp
    JOIN public.cliente AS c ON c.id_cliente = pp.id_cliente
    WHERE pp.id_pedido = NEW.id_pedido
      AND pe.id_persona = c.id_persona
      AND c.es_comensal_temporal IS TRUE
      AND pe.estado = 'A';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inactivar_comensales_temporales_pedido ON public.pedido;
CREATE TRIGGER trg_inactivar_comensales_temporales_pedido
AFTER UPDATE OF mesa_liquidada ON public.pedido
FOR EACH ROW
EXECUTE FUNCTION public.fn_inactivar_comensales_temporales_pedido();

REVOKE ALL ON FUNCTION public.fn_inactivar_comensales_temporales_pedido()
  FROM PUBLIC, anon, authenticated;