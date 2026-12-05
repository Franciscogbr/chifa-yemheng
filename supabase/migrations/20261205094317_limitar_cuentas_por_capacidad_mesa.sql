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
  WHERE m.id_mesa = p_mesa
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NOT_FOUND';
  END IF;

  IF v_capacidad IS NULL
     OR COALESCE(cardinality(p_nombres_comensales), 0) > v_capacidad THEN
    RAISE EXCEPTION USING MESSAGE = 'CAPACIDAD_INSUFICIENTE';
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

CREATE OR REPLACE FUNCTION public.fn_registrar_participante_comanda(
  p_pedido integer,
  p_cliente integer
)
RETURNS TABLE(
  organizador_cliente_id integer,
  es_organizador boolean,
  modo_pago_mesa character varying
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_capacidad integer;
  v_participantes_activos integer;
  v_es_organizador boolean;
  v_fecha_salida timestamptz;
  v_organizador integer;
BEGIN
  SELECT *
  INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND OR v_pedido.facturado = 'S' OR v_pedido.anulado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.cliente
    WHERE id_cliente = p_cliente
      AND estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  IF v_pedido.id_mesa IS NOT NULL THEN
    SELECT m.capacidad, em.descripcion
    INTO v_capacidad, v_estado_mesa
    FROM public.mesa m
    JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
    WHERE m.id_mesa = v_pedido.id_mesa
    FOR UPDATE OF m;
  END IF;

  SELECT pp.es_organizador, pp.fecha_salida
  INTO v_es_organizador, v_fecha_salida
  FROM public.pedido_participante pp
  WHERE pp.id_pedido = p_pedido
    AND pp.id_cliente = p_cliente;

  IF FOUND THEN
    IF v_fecha_salida IS NOT NULL
       OR EXISTS (
         SELECT 1
         FROM public.cuenta_participante cp
         WHERE cp.id_pedido = p_pedido
           AND cp.id_cliente = p_cliente
           AND cp.estado_cuenta = 'PAGADA'
       ) THEN
      RAISE EXCEPTION USING MESSAGE = 'PARTICIPANTE_RETIRADO';
    END IF;

    UPDATE public.pedido_participante
    SET fecha_ultima_actividad = CURRENT_TIMESTAMP
    WHERE id_pedido = p_pedido
      AND id_cliente = p_cliente
      AND fecha_salida IS NULL;
  ELSE
    IF NOT v_pedido.acepta_participantes THEN
      RAISE EXCEPTION USING MESSAGE = 'LA_MESA_NO_ADMITE_NUEVOS_PARTICIPANTES';
    END IF;
    IF v_estado_mesa = 'POR COBRAR' THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_POR_COBRAR';
    END IF;

    IF v_pedido.id_mesa IS NOT NULL THEN
      SELECT COUNT(*)
      INTO v_participantes_activos
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
        AND pp.fecha_salida IS NULL;

      IF v_capacidad IS NULL OR v_participantes_activos >= v_capacidad THEN
        RAISE EXCEPTION USING MESSAGE = 'CAPACIDAD_INSUFICIENTE';
      END IF;
    END IF;

    v_es_organizador := NOT EXISTS (
      SELECT 1
      FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido
    );

    INSERT INTO public.pedido_participante (id_pedido, id_cliente, es_organizador)
    VALUES (p_pedido, p_cliente, v_es_organizador)
    ON CONFLICT (id_pedido, id_cliente) DO NOTHING;

    SELECT pp.es_organizador, pp.fecha_salida
    INTO v_es_organizador, v_fecha_salida
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.id_cliente = p_cliente;

    IF v_fecha_salida IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'PARTICIPANTE_RETIRADO';
    END IF;

    UPDATE public.pedido_participante
    SET fecha_ultima_actividad = CURRENT_TIMESTAMP
    WHERE id_pedido = p_pedido
      AND id_cliente = p_cliente;
  END IF;

  IF v_pedido.canal_origen = 'QR' AND v_pedido.modo_pago_mesa <> 'POR_CONSUMO' THEN
    UPDATE public.pedido
    SET modo_pago_mesa = 'POR_CONSUMO'
    WHERE id_pedido = p_pedido;
    v_pedido.modo_pago_mesa := 'POR_CONSUMO';
  END IF;

  SELECT pp.id_cliente
  INTO v_organizador
  FROM public.pedido_participante pp
  WHERE pp.id_pedido = p_pedido
    AND pp.es_organizador;

  IF v_organizador IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;

  RETURN QUERY
  SELECT v_organizador, COALESCE(v_es_organizador, false), v_pedido.modo_pago_mesa;
END;
$$;