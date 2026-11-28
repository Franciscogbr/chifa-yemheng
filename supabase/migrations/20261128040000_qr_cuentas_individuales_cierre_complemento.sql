-- Migración complementaria: crea las funciones y triggers que faltaron
-- al aplicar parcialmente 20261128020000_qr_cuentas_individuales_y_cierre.sql.
-- Todas las sentencias son idempotentes (CREATE OR REPLACE / DROP IF EXISTS).

-- 1) Validación: no se puede pagar una cuenta QR si nunca se solicitó la cuenta.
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

-- 2) Cierre manual de mesa por parte del mozo cuando todas las cuentas están pagadas.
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

-- 3) Cierre automático de mesa tras el último pago de participante.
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

NOTIFY pgrst, 'reload schema';
