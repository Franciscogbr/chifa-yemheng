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

  IF COALESCE(cardinality(p_nombres_comensales), 0) > 99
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

COMMENT ON FUNCTION public.fn_abrir_pedido_mozo(
  integer, integer, integer, integer, character varying, text[], character varying, character varying
) IS 'Abre pedido presencial. Los nombres recibidos corresponden a titulares de cuentas separadas, no al total de comensales.';
