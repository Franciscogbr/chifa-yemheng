CREATE OR REPLACE FUNCTION public.fn_anular_delivery_atomic(
  p_delivery integer,
  p_motivo character varying,
  p_actor character varying,
  p_pc character varying
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_pedido integer;
  v_actor character varying(30);
  v_pc character varying(30);
  v_motivo character varying(200);
BEGIN
  v_motivo := NULLIF(BTRIM(COALESCE(p_motivo, '')), '');
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'DELIVERY_MOTIVO_REQUIRED';
  END IF;

  v_actor := LEFT(COALESCE(NULLIF(BTRIM(p_actor), ''), 'DELIVERY'), 30);
  v_pc := CASE WHEN CHAR_LENGTH(COALESCE(p_pc, '')) <= 30 THEN NULLIF(p_pc, '') ELSE NULL END;

  SELECT pd.id_pedido
  INTO v_id_pedido
  FROM public.pedido_delivery pd
  WHERE pd.id_pedidodelivery = p_delivery
    AND pd.estado = 'A'
    AND pd.situacion = 'P'
  FOR UPDATE;

  IF v_id_pedido IS NULL THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.venta v
    WHERE v.id_pedido = v_id_pedido
      AND v.estado = 'A'
      AND v.anulada = 'N'
  ) THEN
    RETURN false;
  END IF;

  UPDATE public.pedido_delivery
  SET situacion = 'C',
      descripcion = v_motivo,
      usumod = v_actor,
      pcmod = v_pc,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedidodelivery = p_delivery
    AND estado = 'A'
    AND situacion = 'P';

  UPDATE public.pedido
  SET anulado = 'S',
      id_estadopedido = 5,
      motivo_anulacion = v_motivo,
      estado = 'I',
      usumod = v_actor,
      pcmod = v_pc,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedido = v_id_pedido
    AND estado = 'A'
    AND anulado = 'N';

  UPDATE public.detalle_pedido
  SET estado_preparacion = 'A',
      estado = 'I',
      usumod = v_actor,
      pcmod = v_pc,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_pedido = v_id_pedido
    AND estado = 'A';

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_anular_delivery_atomic(integer, character varying, character varying, character varying)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_anular_delivery_atomic(integer, character varying, character varying, character varying)
  TO service_role;

NOTIFY pgrst, 'reload schema';
