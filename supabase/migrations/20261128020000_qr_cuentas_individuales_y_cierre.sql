CREATE OR REPLACE FUNCTION public.fn_pedir_cuenta_participante_cliente(
  p_pedido integer,
  p_cliente integer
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
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;
  IF v_pedido.canal_origen <> 'QR'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.id_cliente = p_cliente
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  IF v_pedido.modo_pago_mesa <> 'POR_CONSUMO' THEN
    UPDATE public.pedido
    SET modo_pago_mesa = 'POR_CONSUMO'
    WHERE id_pedido = p_pedido;
  END IF;

  SELECT * INTO v_cuenta
  FROM public.cuenta_participante cp
  WHERE cp.id_pedido = p_pedido
    AND cp.id_cliente = p_cliente
    AND cp.estado_cuenta = 'ABIERTA'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.cuenta_participante (id_pedido, id_cliente, estado_cuenta)
    VALUES (p_pedido, p_cliente, 'ABIERTA')
    RETURNING * INTO v_cuenta;
  END IF;

  UPDATE public.detalle_pedido dp
  SET id_cuenta = v_cuenta.id
  WHERE dp.id_pedido = p_pedido
    AND dp.id_cuenta IS NULL
    AND dp.estado = 'A'
    AND dp.estado_preparacion <> 'A'
    AND (
      dp.id_cliente = p_cliente
      OR (dp.id_cliente IS NULL AND v_pedido.id_cliente = p_cliente)
    );

  UPDATE public.pedido_combo pc
  SET id_cuenta = v_cuenta.id
  WHERE pc.id_pedido = p_pedido
    AND pc.id_cuenta IS NULL
    AND pc.estado = 'A'
    AND (
      pc.id_cliente = p_cliente
      OR (pc.id_cliente IS NULL AND v_pedido.id_cliente = p_cliente)
    );

  IF NOT EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    WHERE dp.id_cuenta = v_cuenta.id
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    WHERE pc.id_cuenta = v_cuenta.id
      AND pc.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    WHERE dp.id_cuenta = v_cuenta.id
      AND dp.estado = 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'L'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'PLATOS_PENDIENTES';
  END IF;

  UPDATE public.cuenta_participante
  SET solicitud_cuenta = COALESCE(solicitud_cuenta, CURRENT_TIMESTAMP)
  WHERE id = v_cuenta.id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_pedir_cuenta_participante_cliente(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_pedir_cuenta_participante_cliente(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_rechazar_consumo_despues_solicitud_cuenta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id_cliente IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = NEW.id_pedido
      AND cp.id_cliente = NEW.id_cliente
      AND cp.estado_cuenta = 'ABIERTA'
      AND cp.solicitud_cuenta IS NOT NULL
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_DISPONIBLE';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_rechazar_consumo_despues_solicitud_cuenta()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rechazar_detalle_despues_solicitud_cuenta
  ON public.detalle_pedido;
CREATE TRIGGER trg_rechazar_detalle_despues_solicitud_cuenta
BEFORE INSERT OR UPDATE OF id_cliente ON public.detalle_pedido
FOR EACH ROW
EXECUTE FUNCTION public.fn_rechazar_consumo_despues_solicitud_cuenta();

DROP TRIGGER IF EXISTS trg_rechazar_combo_despues_solicitud_cuenta
  ON public.pedido_combo;
CREATE TRIGGER trg_rechazar_combo_despues_solicitud_cuenta
BEFORE INSERT OR UPDATE OF id_cliente ON public.pedido_combo
FOR EACH ROW
EXECUTE FUNCTION public.fn_rechazar_consumo_despues_solicitud_cuenta();

CREATE OR REPLACE FUNCTION public.fn_validar_pago_cuenta_qr_solicitada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.estado_cuenta = 'PAGADA'
     AND OLD.estado_cuenta IS DISTINCT FROM 'PAGADA'
     AND EXISTS (
       SELECT 1
       FROM public.pedido p
       WHERE p.id_pedido = NEW.id_pedido
         AND p.canal_origen = 'QR'
     )
     AND OLD.solicitud_cuenta IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CUENTA_NO_SOLICITADA';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validar_pago_cuenta_qr_solicitada()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validar_pago_cuenta_qr_solicitada
  ON public.cuenta_participante;
CREATE TRIGGER trg_validar_pago_cuenta_qr_solicitada
BEFORE UPDATE OF estado_cuenta ON public.cuenta_participante
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_pago_cuenta_qr_solicitada();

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
  IF v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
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
  IF v_estado_mesa IS NULL OR v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR') THEN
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
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = dp.id_cuenta
     AND cp.id_pedido = p_pedido
    WHERE dp.id_pedido = p_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND (
        dp.estado_preparacion IS DISTINCT FROM 'L'
        OR cp.id IS NULL
        OR cp.estado_cuenta <> 'PAGADA'
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = pc.id_cuenta
     AND cp.id_pedido = p_pedido
    WHERE pc.id_pedido = p_pedido
      AND pc.estado = 'A'
      AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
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
  VALUES (p_usuario, 'PEDIDO', 'CERRAR_MESA', p_pedido, 'Todas las cuentas individuales pagadas y platos listos');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cerrar_mesa_cuentas_pagadas_mozo(integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_cerrar_mesa_tras_ultimo_pago_participante()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_usuario integer;
BEGIN
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = NEW.id_pedido;
  IF NOT FOUND
     OR v_pedido.canal_origen NOT IN ('PRESENCIAL', 'QR')
     OR v_pedido.modo_pago_mesa <> 'POR_CONSUMO'
     OR v_pedido.id_mesa IS NULL
     OR v_pedido.facturado = 'S'
     OR v_pedido.anulado = 'S'
     OR v_pedido.mesa_liquidada THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = NEW.id_pedido
      AND cp.estado_cuenta <> 'PAGADA'
  ) OR EXISTS (
    SELECT 1
    FROM public.detalle_pedido dp
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = dp.id_cuenta
     AND cp.id_pedido = NEW.id_pedido
    WHERE dp.id_pedido = NEW.id_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'A'
      AND (
        dp.estado_preparacion IS DISTINCT FROM 'L'
        OR cp.id IS NULL
        OR cp.estado_cuenta <> 'PAGADA'
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido_combo pc
    LEFT JOIN public.cuenta_participante cp
      ON cp.id = pc.id_cuenta
     AND cp.id_pedido = NEW.id_pedido
    WHERE pc.id_pedido = NEW.id_pedido
      AND pc.estado = 'A'
      AND (cp.id IS NULL OR cp.estado_cuenta <> 'PAGADA')
  ) OR EXISTS (
    SELECT 1
    FROM public.pedido otro
    WHERE otro.id_mesa = v_pedido.id_mesa
      AND otro.id_pedido <> NEW.id_pedido
      AND otro.estado = 'A'
      AND otro.anulado = 'N'
      AND otro.facturado = 'N'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT em.descripcion INTO v_estado_mesa
  FROM public.mesa m
  JOIN public.estado_mesa em ON em.id_estadomesa = m.id_estadomesa
  WHERE m.id_mesa = v_pedido.id_mesa;
  IF v_estado_mesa IS NULL OR v_estado_mesa NOT IN ('OCUPADA', 'POR COBRAR') THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(v.id_usuario, v_pedido.id_usuario)
  INTO v_usuario
  FROM public.venta v
  WHERE v.id_venta = NEW.id_venta;
  PERFORM public.fn_cerrar_mesa_cuentas_pagadas_mozo(
    NEW.id_pedido,
    COALESCE(v_usuario, v_pedido.id_usuario)
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cerrar_mesa_tras_ultimo_pago_participante()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cerrar_mesa_tras_ultimo_pago_participante
  ON public.cuenta_participante;
CREATE TRIGGER trg_cerrar_mesa_tras_ultimo_pago_participante
AFTER UPDATE OF estado_cuenta ON public.cuenta_participante
FOR EACH ROW
WHEN (OLD.estado_cuenta IS DISTINCT FROM 'PAGADA' AND NEW.estado_cuenta = 'PAGADA')
EXECUTE FUNCTION public.fn_cerrar_mesa_tras_ultimo_pago_participante();

CREATE OR REPLACE FUNCTION public.fn_cobrar_participante_atomic_cliente(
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
  v_cobro record;
BEGIN
  SELECT * INTO v_cobro
  FROM public.fn_cobrar_participante_atomic(
    p_pedido,
    p_cliente,
    p_usuario,
    p_apertura,
    p_tipodoc,
    p_pagos,
    p_empresa_id,
    p_documento,
    p_nombre_doc
  );
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'COBRO_SIN_RESULTADO';
  END IF;

  RETURN QUERY
  SELECT
    v_cobro.id_cuenta,
    v_cobro.id_venta,
    v_cobro.serie,
    v_cobro.numero,
    v_cobro.total,
    v_cobro.vuelto,
    COALESCE((
      SELECT p.mesa_liquidada
      FROM public.pedido p
      WHERE p.id_pedido = p_pedido
    ), false);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cobrar_participante_atomic_cliente(
  integer, integer, integer, integer, character varying, jsonb, integer, character varying, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cobrar_participante_atomic_cliente(
  integer, integer, integer, integer, character varying, jsonb, integer, character varying, character varying
) TO service_role;

NOTIFY pgrst, 'reload schema';
