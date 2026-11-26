ALTER TABLE public.pedido_delivery
  ADD COLUMN IF NOT EXISTS aceptado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS estado_solicitud character(1);

UPDATE public.pedido_delivery
SET estado_solicitud = CASE
  WHEN situacion <> 'P' OR aceptado THEN 'A'
  ELSE 'P'
END
WHERE estado_solicitud IS NULL;

ALTER TABLE public.pedido_delivery
  ALTER COLUMN estado_solicitud SET DEFAULT 'P',
  ALTER COLUMN estado_solicitud SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_pedido_delivery_estado_solicitud'
      AND conrelid = 'public.pedido_delivery'::regclass
  ) THEN
    ALTER TABLE public.pedido_delivery
      ADD CONSTRAINT ck_pedido_delivery_estado_solicitud
      CHECK (estado_solicitud IN ('P', 'A', 'R'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_pedido_delivery_solicitud_kds
  ON public.pedido_delivery (estado_solicitud, id_pedido)
  WHERE estado = 'A';

CREATE OR REPLACE FUNCTION public.fn_revisar_solicitud_delivery(
  p_delivery integer,
  p_estado_solicitud character,
  p_actor character varying,
  p_pc character varying
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actualizados integer;
  v_actor character varying(30);
  v_pc character varying(30);
BEGIN
  IF p_estado_solicitud NOT IN ('A', 'R') THEN
    RAISE EXCEPTION USING MESSAGE = 'DELIVERY_APPROVAL_INVALID';
  END IF;

  v_actor := LEFT(COALESCE(NULLIF(BTRIM(p_actor), ''), 'DELIVERY'), 30);
  v_pc := CASE WHEN CHAR_LENGTH(COALESCE(p_pc, '')) <= 30 THEN NULLIF(p_pc, '') ELSE NULL END;

  UPDATE public.pedido_delivery
  SET estado_solicitud = p_estado_solicitud,
      aceptado = p_estado_solicitud = 'A',
      usumod = v_actor,
      pcmod = v_pc,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedidodelivery = p_delivery
    AND estado_solicitud = 'P'
    AND situacion = 'P'
    AND estado = 'A';

  GET DIAGNOSTICS v_actualizados = ROW_COUNT;
  RETURN v_actualizados = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_revisar_solicitud_delivery(integer, character, character varying, character varying)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_revisar_solicitud_delivery(integer, character, character varying, character varying)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_designar_repartidor_delivery(
  p_delivery integer,
  p_repartidor integer,
  p_costo_envio numeric,
  p_actor character varying,
  p_pc character varying
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_delivery public.pedido_delivery%ROWTYPE;
  v_actor character varying(30);
  v_pc character varying(30);
BEGIN
  SELECT pd.*
  INTO v_delivery
  FROM public.pedido_delivery AS pd
  WHERE pd.id_pedidodelivery = p_delivery
    AND pd.estado = 'A'
  FOR UPDATE;

  IF NOT FOUND
    OR v_delivery.situacion <> 'P'
    OR v_delivery.estado_solicitud <> 'A'
    OR v_delivery.id_empleado IS NOT NULL
  THEN
    RETURN false;
  END IF;

  PERFORM dp.id_detallepedido
  FROM public.detalle_pedido AS dp
  WHERE dp.id_pedido = v_delivery.id_pedido
    AND dp.estado = 'A'
  FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1
    FROM public.detalle_pedido AS dp
    WHERE dp.id_pedido = v_delivery.id_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
  ) OR EXISTS (
    SELECT 1
    FROM public.detalle_pedido AS dp
    WHERE dp.id_pedido = v_delivery.id_pedido
      AND dp.estado = 'A'
      AND dp.estado_preparacion <> 'A'
      AND dp.estado_preparacion IS DISTINCT FROM 'L'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'DELIVERY_DISHES_NOT_READY';
  END IF;

  PERFORM e.id_empleado
  FROM public.empleado AS e
  INNER JOIN public.cargo AS c ON c.id_cargo = e.id_cargo
  WHERE e.id_empleado = p_repartidor
    AND e.estado = 'A'
    AND c.estado = 'A'
    AND UPPER(BTRIM(c.n_cargo)) = 'REPARTIDOR'
  FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'REPARTIDOR_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_delivery AS pd
    WHERE pd.id_empleado = p_repartidor
      AND pd.id_pedidodelivery <> p_delivery
      AND pd.estado = 'A'
      AND pd.situacion IN ('P', 'R')
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'REPARTIDOR_NO_DISPONIBLE';
  END IF;

  IF p_costo_envio IS NOT NULL AND p_costo_envio < 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'DELIVERY_COST_INVALID';
  END IF;

  v_actor := LEFT(COALESCE(NULLIF(BTRIM(p_actor), ''), 'DELIVERY'), 30);
  v_pc := CASE WHEN CHAR_LENGTH(COALESCE(p_pc, '')) <= 30 THEN NULLIF(p_pc, '') ELSE NULL END;

  UPDATE public.pedido_delivery
  SET id_empleado = p_repartidor,
      costo_envio = COALESCE(p_costo_envio, costo_envio),
      costo_envio_confirmado = true,
      usumod = v_actor,
      pcmod = v_pc,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedidodelivery = p_delivery;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_designar_repartidor_delivery(integer, integer, numeric, character varying, character varying)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_designar_repartidor_delivery(integer, integer, numeric, character varying, character varying)
  TO service_role;

NOTIFY pgrst, 'reload schema';
