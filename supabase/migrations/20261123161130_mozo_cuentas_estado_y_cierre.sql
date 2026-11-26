ALTER TABLE public.cuenta_participante
  ADD COLUMN IF NOT EXISTS solicitud_cuenta timestamp without time zone;

CREATE OR REPLACE FUNCTION public.fn_saldo_participante(
  p_pedido integer,
  p_cliente integer
)
RETURNS TABLE (
  id_cuenta bigint,
  estado_cuenta character varying,
  consumo_abierto numeric,
  monto_pagado numeric,
  platos jsonb
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT
    cp.id,
    cp.estado_cuenta,
    CASE WHEN cp.estado_cuenta = 'ABIERTA' THEN
      COALESCE((
        SELECT SUM(dp.sub_total)
        FROM public.detalle_pedido dp
        WHERE dp.id_cuenta = cp.id
          AND dp.estado = 'A'
          AND dp.estado_preparacion <> 'A'
      ), 0) + COALESCE((
        SELECT SUM(pc.subtotal)
        FROM public.pedido_combo pc
        WHERE pc.id_cuenta = cp.id
          AND pc.estado = 'A'
      ), 0)
    ELSE 0 END,
    cp.monto_pagado,
    COALESCE((
      SELECT jsonb_agg(item ORDER BY orden)
      FROM (
        SELECT
          dp.id_detallepedido AS orden,
          jsonb_build_object(
            'id', dp.id_detallepedido,
            'producto', COALESCE(pr.n_producto, ''),
            'cantidad', dp.cantidad,
            'precioUnitario', dp.precio_unitario,
            'subTotal', dp.sub_total,
            'estadoPreparacion', dp.estado_preparacion
          ) AS item
        FROM public.detalle_pedido dp
        JOIN public.producto pr ON pr.id_producto = dp.id_producto
        WHERE dp.id_cuenta = cp.id
          AND dp.estado = 'A'
          AND dp.id_pedido_combo IS NULL
        UNION ALL
        SELECT
          pc.id_pedido_combo,
          jsonb_build_object(
            'id', pc.id_pedido_combo,
            'producto', pc.nombre_combo,
            'cantidad', pc.cantidad,
            'precioUnitario', pc.precio_unitario,
            'subTotal', pc.subtotal,
            'estadoPreparacion', CASE
              WHEN EXISTS (
                SELECT 1
                FROM public.pedido_combo_componente pcc
                JOIN public.detalle_pedido dp
                  ON dp.id_detallepedido = pcc.id_detallepedido
                WHERE pcc.id_pedido_combo = pc.id_pedido_combo
                  AND dp.estado = 'A'
                  AND dp.estado_preparacion = 'P'
              ) THEN 'P'
              ELSE 'L'
            END
          )
        FROM public.pedido_combo pc
        WHERE pc.id_cuenta = cp.id
          AND pc.estado = 'A'
      ) items
    ), '[]'::jsonb)
  FROM public.cuenta_participante cp
  WHERE cp.id_pedido = p_pedido
    AND cp.id_cliente = p_cliente
    AND (
      cp.estado_cuenta = 'ABIERTA'
      OR NOT EXISTS (
        SELECT 1 FROM public.cuenta_participante abierta
        WHERE abierta.id_pedido = p_pedido
          AND abierta.id_cliente = p_cliente
          AND abierta.estado_cuenta = 'ABIERTA'
      )
    )
  ORDER BY CASE WHEN cp.estado_cuenta = 'ABIERTA' THEN 0 ELSE 1 END, cp.id DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fn_estado_cuentas_mozo(p_pedido integer)
RETURNS TABLE (
  id_cuenta bigint,
  id_cliente integer,
  nombre text,
  estado_cuenta character varying,
  solicitud_cuenta timestamp without time zone,
  saldo_pendiente numeric,
  monto_pagado numeric,
  id_venta integer,
  serie_comprobante character varying,
  numero_comprobante character varying,
  items jsonb
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  SELECT
    cp.id,
    cp.id_cliente,
    btrim(concat_ws(' ', pe.nombre, pe.ap_paterno, pe.ap_materno)),
    cp.estado_cuenta,
    cp.solicitud_cuenta,
    CASE WHEN cp.estado_cuenta = 'ABIERTA' THEN
      COALESCE((
        SELECT SUM(dp.sub_total)
        FROM public.detalle_pedido dp
        WHERE dp.id_cuenta = cp.id
          AND dp.estado = 'A'
          AND dp.estado_preparacion <> 'A'
      ), 0) + COALESCE((
        SELECT SUM(pc.subtotal)
        FROM public.pedido_combo pc
        WHERE pc.id_cuenta = cp.id AND pc.estado = 'A'
      ), 0)
    ELSE 0 END,
    cp.monto_pagado,
    cp.id_venta,
    cp.serie_comprobante,
    cp.numero_comprobante,
    COALESCE((
      SELECT jsonb_agg(item ORDER BY orden)
      FROM (
        SELECT
          dp.id_detallepedido AS orden,
          jsonb_build_object(
            'id', dp.id_detallepedido,
            'nombre', COALESCE(pr.n_producto, ''),
            'cantidad', dp.cantidad,
            'subtotal', dp.sub_total,
            'estado_preparacion', dp.estado_preparacion,
            'combo', false
          ) AS item
        FROM public.detalle_pedido dp
        JOIN public.producto pr ON pr.id_producto = dp.id_producto
        WHERE dp.id_cuenta = cp.id
          AND dp.estado = 'A'
          AND dp.id_pedido_combo IS NULL
        UNION ALL
        SELECT
          pc.id_pedido_combo,
          jsonb_build_object(
            'id', pc.id_pedido_combo,
            'nombre', pc.nombre_combo,
            'cantidad', pc.cantidad,
            'subtotal', pc.subtotal,
            'estado_preparacion', CASE
              WHEN EXISTS (
                SELECT 1
                FROM public.pedido_combo_componente pcc
                JOIN public.detalle_pedido dp
                  ON dp.id_detallepedido = pcc.id_detallepedido
                WHERE pcc.id_pedido_combo = pc.id_pedido_combo
                  AND dp.estado = 'A'
                  AND dp.estado_preparacion = 'P'
              ) THEN 'P'
              ELSE 'L'
            END,
            'combo', true
          )
        FROM public.pedido_combo pc
        WHERE pc.id_cuenta = cp.id AND pc.estado = 'A'
      ) lineas
    ), '[]'::jsonb)
  FROM public.cuenta_participante cp
  JOIN public.cliente c ON c.id_cliente = cp.id_cliente
  LEFT JOIN public.persona pe ON pe.id_persona = c.id_persona
  WHERE cp.id_pedido = p_pedido
  ORDER BY cp.id_cliente, cp.id;
$$;

CREATE OR REPLACE FUNCTION public.fn_solicitar_cuenta_participante_mozo(
  p_pedido integer,
  p_cuenta bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_cuenta public.cuenta_participante%ROWTYPE;
BEGIN
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NOT_FOUND';
  END IF;
  IF v_pedido.canal_origen <> 'PRESENCIAL'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  SELECT * INTO v_cuenta
  FROM public.cuenta_participante cp
  WHERE cp.id = p_cuenta
    AND cp.id_pedido = p_pedido
  FOR UPDATE;

  IF NOT FOUND OR v_cuenta.estado_cuenta <> 'ABIERTA' THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    WHERE dp.id_cuenta = p_cuenta
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    WHERE pc.id_cuenta = p_cuenta
      AND pc.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  UPDATE public.cuenta_participante
  SET solicitud_cuenta = COALESCE(solicitud_cuenta, CURRENT_TIMESTAMP)
  WHERE id = p_cuenta;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(
  p_pedido integer,
  p_usuario integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
BEGIN
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NOT_FOUND';
  END IF;
  IF v_pedido.canal_origen <> 'PRESENCIAL'
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  SELECT em.descripcion INTO v_estado_mesa
  FROM public.mesa m
  JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa
  FOR UPDATE OF m;
  IF v_estado_mesa <> 'OCUPADA' THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
  ) OR EXISTS (
    SELECT 1
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
      AND cp.estado_cuenta <> 'PAGADA'
  ) OR EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
      AND dp.f_entrega_mozo IS NULL
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido AS otro
    WHERE otro.id_mesa = v_pedido.id_mesa
      AND otro.id_pedido <> p_pedido
      AND otro.estado = 'A'
      AND otro.anulado = 'N'
      AND otro.facturado = 'N'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CIERRE_MESA_NO_DISPONIBLE';
  END IF;

  UPDATE public.pedido
  SET mesa_liquidada = true,
      facturado = 'S',
      id_estadopedido = 4,
      f_cierre = CURRENT_TIMESTAMP,
      usumod = current_user,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedido = p_pedido;

  UPDATE public.mesa
  SET id_estadomesa = 1,
      usumod = current_user,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_mesa = v_pedido.id_mesa;

  INSERT INTO public.auditoria (id_usuario, n_tabla, accion, id_registro, valor_nuevo)
  VALUES (p_usuario, 'PEDIDO', 'CERRAR_MESA', p_pedido, 'Todas las cuentas individuales pagadas');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_cobrar_participante_atomic(
  p_pedido integer,
  p_cliente integer,
  p_usuario integer,
  p_apertura integer,
  p_tipodoc character varying,
  p_pagos jsonb,
  p_empresa_id integer DEFAULT NULL,
  p_documento character varying DEFAULT NULL,
  p_nombre_doc character varying DEFAULT NULL
)
RETURNS TABLE (
  id_cuenta bigint,
  id_venta integer,
  serie character varying,
  numero character varying,
  total numeric,
  vuelto numeric,
  mesa_liquidada boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_cuenta public.cuenta_participante%ROWTYPE;
  v_total numeric(12,2);
  v_total_centimos bigint;
  v_subtotal numeric(12,2);
  v_igv numeric(12,2);
  v_pago jsonb;
  v_metodo integer;
  v_metodo_nombre character varying;
  v_metodo_base integer;
  v_afecta_efectivo character(1);
  v_afecta_efectivo_base character(1);
  v_requiere_ref character(1);
  v_monto numeric(12,2);
  v_recibido numeric(12,2);
  v_suma_pagos bigint := 0;
  v_suma_efectivo numeric(12,2) := 0;
  v_vuelto numeric(12,2) := 0;
  v_concepto integer;
  v_serie character varying;
  v_numero character varying;
  v_correlativo integer;
  v_venta_id integer;
  v_liquidada boolean;
BEGIN
  IF jsonb_typeof(p_pagos) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_pagos) = 0
     OR jsonb_array_length(p_pagos) > 20 THEN
    RAISE EXCEPTION USING MESSAGE = 'PAGOS_INVALIDOS';
  END IF;
  IF p_tipodoc IS NULL OR p_tipodoc NOT IN ('01', '03') THEN
    RAISE EXCEPTION USING MESSAGE = 'TIPO_DOCUMENTO_INVALIDO';
  END IF;

  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NOT_FOUND';
  END IF;
  IF v_pedido.facturado = 'S' OR v_pedido.anulado = 'S' OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NO_COBRABLE';
  END IF;

  IF v_pedido.id_mesa IS NOT NULL THEN
    SELECT em.descripcion INTO v_estado_mesa
    FROM public.mesa m
    JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
    WHERE m.id_mesa = v_pedido.id_mesa
    FOR UPDATE OF m;
    IF v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR') THEN
      RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NO_POR_COBRAR';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.apertura_caja
    WHERE id_aperturacaja = p_apertura AND situacion = 'A'
    FOR UPDATE
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_CAJA_ABIERTA';
  END IF;

  SELECT * INTO v_cuenta
  FROM public.cuenta_participante cp
  WHERE cp.id_pedido = p_pedido
    AND cp.id_cliente = p_cliente
    AND cp.estado_cuenta = 'ABIERTA'
  FOR UPDATE;
  IF NOT FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.pedido_participante pp
      WHERE pp.id_pedido = p_pedido AND pp.id_cliente = p_cliente
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
    END IF;
    INSERT INTO public.cuenta_participante (id_pedido, id_cliente, estado_cuenta)
    VALUES (p_pedido, p_cliente, 'ABIERTA');
    SELECT * INTO v_cuenta
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
      AND cp.id_cliente = p_cliente
      AND cp.estado_cuenta = 'ABIERTA'
    FOR UPDATE;
  END IF;

  IF v_estado_mesa IS DISTINCT FROM 'POR COBRAR'
     AND v_cuenta.solicitud_cuenta IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_SOLICITADA';
  END IF;

  UPDATE public.detalle_pedido AS dp
  SET id_cuenta = v_cuenta.id
  WHERE dp.id_pedido = p_pedido
    AND dp.id_cliente = p_cliente
    AND dp.id_cuenta IS NULL
    AND dp.estado = 'A'
    AND dp.estado_preparacion <> 'A';

  SELECT round(
    COALESCE((
      SELECT SUM(dp.sub_total)
      FROM public.detalle_pedido dp
      WHERE dp.id_cuenta = v_cuenta.id
        AND dp.estado = 'A'
        AND dp.estado_preparacion <> 'A'
    ), 0) + COALESCE((
      SELECT SUM(pc.subtotal)
      FROM public.pedido_combo pc
      WHERE pc.id_cuenta = v_cuenta.id
        AND pc.estado = 'A'
    ), 0), 2
  ) INTO v_total;
  IF v_total <= 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'SALDO_CERO';
  END IF;
  v_total_centimos := round(v_total * 100)::bigint;

  FOR v_pago IN SELECT value FROM jsonb_array_elements(p_pagos)
  LOOP
    IF NOT (v_pago ? 'metodoPagoId')
       OR NOT (v_pago ? 'monto')
       OR (v_pago ->> 'monto')::numeric <= 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'PAGOS_INVALIDOS';
    END IF;
    v_metodo := (v_pago ->> 'metodoPagoId')::integer;
    v_monto := round((v_pago ->> 'monto')::numeric, 2);
    v_recibido := round(COALESCE(NULLIF(v_pago ->> 'montoRecibido', '')::numeric, v_monto), 2);

    SELECT mp.n_metodopago, mp.afecta_efectivo, mp.requiere_referencia
      INTO v_metodo_nombre, v_afecta_efectivo, v_requiere_ref
    FROM public.metodo_pago mp
    WHERE mp.id_metodopago = v_metodo AND mp.estado = 'A';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'METODO_PAGO_INVALIDO';
    END IF;
    IF v_requiere_ref = 'S' AND BTRIM(COALESCE(v_pago ->> 'referencia', '')) = '' THEN
      RAISE EXCEPTION USING MESSAGE = 'REFERENCIA_REQUERIDA';
    END IF;
    IF upper(v_metodo_nombre) LIKE '%TRANSF%' AND BTRIM(COALESCE(v_pago ->> 'banco', '')) = '' THEN
      RAISE EXCEPTION USING MESSAGE = 'BANCO_REQUERIDO';
    END IF;
    IF v_afecta_efectivo = 'S' THEN
      IF v_recibido < v_monto THEN
        RAISE EXCEPTION USING MESSAGE = 'EFECTIVO_INSUFICIENTE';
      END IF;
      v_suma_efectivo := v_suma_efectivo + v_monto;
      v_vuelto := v_vuelto + v_recibido - v_monto;
    ELSIF NULLIF(v_pago ->> 'montoRecibido', '') IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'MONTO_RECIBIDO_NO_APLICA';
    END IF;
    IF v_metodo_base IS NULL THEN
      v_metodo_base := v_metodo;
      v_afecta_efectivo_base := v_afecta_efectivo;
    END IF;
    v_suma_pagos := v_suma_pagos + round(v_monto * 100)::bigint;
  END LOOP;

  IF v_suma_pagos <> v_total_centimos THEN
    RAISE EXCEPTION USING MESSAGE = 'SALDO_SIN_CUBRIR';
  END IF;
  IF p_tipodoc = '01' AND p_empresa_id IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'EMPRESA_REQUERIDA';
  END IF;

  v_subtotal := round(v_total / 1.18, 2);
  v_igv := v_total - v_subtotal;

  UPDATE public.serie_documento sd
  SET correlativo = sd.correlativo + 1
  WHERE sd.id_serie = (
    SELECT s2.id_serie FROM public.serie_documento s2
    WHERE s2.tipo_documento = p_tipodoc AND s2.estado = 'A'
    ORDER BY s2.id_serie
    LIMIT 1
  )
  RETURNING sd.serie, sd.correlativo INTO v_serie, v_correlativo;
  IF v_serie IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'SERIE_NO_EXISTE';
  END IF;
  v_numero := lpad(v_correlativo::text, 8, '0');

  INSERT INTO public.venta AS ven (
    id_pedido, id_cliente, id_usuario, id_aperturacaja,
    tipodocumento, subtotal, descuento, servicio, igv,
    total, total_pagado, vuelto
  ) VALUES (
    p_pedido, p_cliente, p_usuario, p_apertura,
    p_tipodoc, v_subtotal, 0, 0, v_igv,
    v_total, v_total, v_vuelto
  )
  RETURNING ven.id_venta INTO v_venta_id;
  IF v_venta_id IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'COBRO_SIN_RESULTADO';
  END IF;

  FOR v_pago IN SELECT value FROM jsonb_array_elements(p_pagos)
  LOOP
    v_metodo := (v_pago ->> 'metodoPagoId')::integer;
    v_monto := round((v_pago ->> 'monto')::numeric, 2);
    INSERT INTO public.pago_venta (
      id_venta, id_metodopago, monto, referencia, banco, id_cliente_pagador
    ) VALUES (
      v_venta_id, v_metodo, v_monto,
      COALESCE(v_pago ->> 'referencia', ''),
      COALESCE(v_pago ->> 'banco', ''),
      p_cliente
    );
  END LOOP;

  IF p_tipodoc = '03' THEN
    INSERT INTO public.boleta (id_venta, serie, numero, cliente_documento, cliente_nombre)
    VALUES (
      v_venta_id, v_serie, v_numero,
      COALESCE(BTRIM(p_documento), '00000000'),
      COALESCE(BTRIM(p_nombre_doc), 'CLIENTES VARIOS')
    );
  ELSE
    INSERT INTO public.factura (id_venta, id_empresa, serie, numero, condicion_pago)
    VALUES (v_venta_id, p_empresa_id, v_serie, v_numero, 'CONTADO');
  END IF;

  SELECT cc.id_concepto INTO v_concepto
  FROM public.concepto_caja cc
  WHERE cc.estado = 'A'
    AND cc.id_tipomovimiento = 1
    AND upper(cc.n_concepto) = CASE
      WHEN v_afecta_efectivo_base = 'S' THEN 'VENTA AL CONTADO'
      WHEN upper((SELECT mp.n_metodopago FROM public.metodo_pago mp WHERE mp.id_metodopago = v_metodo_base))
        LIKE ANY (ARRAY['%VISA%', '%MASTER%', '%TARJ%']) THEN 'COBRO CON TARJETA'
      ELSE 'COBRO BILLETERA DIGITAL'
    END
  LIMIT 1;
  IF v_concepto IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CONCEPTO_COBRO_NO_CONFIGURADO';
  END IF;

  INSERT INTO public.movimiento_caja (
    id_aperturacaja, id_tipomovimiento, id_concepto, id_metodopago,
    id_usuario, id_pedido, id_venta, numero_operacion, banco,
    descripcion, monto, afecta_efectivo, documento, estado
  ) VALUES (
    p_apertura, 1, v_concepto, v_metodo_base, p_usuario, p_pedido, v_venta_id,
    NULL, NULL, 'Cobro cuenta participante', v_total,
    v_afecta_efectivo_base, 'N', 'A'
  );

  SELECT mp.afecta_efectivo INTO v_afecta_efectivo
  FROM public.metodo_pago mp
  WHERE mp.id_metodopago = v_metodo_base;
  UPDATE public.apertura_caja AS ac
  SET monto_sistema = ac.monto_sistema + v_suma_efectivo
    - (CASE WHEN v_afecta_efectivo = 'S' THEN v_total ELSE 0 END)
  WHERE ac.id_aperturacaja = p_apertura
    AND ac.situacion = 'A';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_CAJA_ABIERTA';
  END IF;

  UPDATE public.cuenta_participante
  SET estado_cuenta = 'PAGADA',
      monto_pagado = v_total,
      serie_comprobante = v_serie,
      numero_comprobante = v_numero,
      id_venta = v_venta_id,
      feccie = CURRENT_TIMESTAMP
  WHERE id = v_cuenta.id;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.cuenta_participante cp2
    WHERE cp2.id_pedido = p_pedido AND cp2.estado_cuenta = 'ABIERTA'
  ) INTO v_liquidada;

  RETURN QUERY SELECT
    v_cuenta.id, v_venta_id, v_serie, v_numero, v_total, v_vuelto, v_liquidada;
END;
$$;

COMMENT ON FUNCTION public.fn_cobrar_participante_atomic(
  integer, integer, integer, integer, character varying, jsonb, integer, character varying, character varying
) IS
  'Cobra una cuenta individual solicitada y conserva la mesa abierta; el cierre de la mesa es explícito y solo se permite cuando todas las cuentas están pagadas.';

REVOKE ALL ON FUNCTION public.fn_estado_cuentas_mozo(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_solicitar_cuenta_participante_mozo(integer, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_estado_cuentas_mozo(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_solicitar_cuenta_participante_mozo(integer, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
