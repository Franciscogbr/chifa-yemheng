-- Rendición de delivery: Caja marca manualmente los pedidos en efectivo que
-- el repartidor NO rindió (no devolvió el dinero). El estado "rendido" sigue
-- derivándose de rendicion_delivery_detalle; "no rindió" se persiste aquí.
ALTER TABLE public.pedido_delivery
  ADD COLUMN IF NOT EXISTS f_no_rendido timestamp without time zone,
  ADD COLUMN IF NOT EXISTS id_usuario_no_rendido integer
    REFERENCES public.usuario(id_usuario),
  ADD COLUMN IF NOT EXISTS motivo_no_rendido varchar(500);

CREATE OR REPLACE FUNCTION public.fn_marcar_no_rendido_delivery(
  p_id_empleado integer,
  p_ids_delivery integer[],
  p_motivo varchar,
  p_id_usuario integer,
  p_logeo varchar,
  p_pc varchar
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ids integer[];
  v_marcados integer;
BEGIN
  IF p_id_empleado IS NULL OR p_id_empleado <= 0
    OR p_id_usuario IS NULL OR p_id_usuario <= 0
    OR NULLIF(BTRIM(p_logeo), '') IS NULL
    OR p_ids_delivery IS NULL OR CARDINALITY(p_ids_delivery) = 0
    OR CARDINALITY(p_ids_delivery) > 100
    OR ARRAY_POSITION(p_ids_delivery, NULL::integer) IS NOT NULL
    OR CHAR_LENGTH(COALESCE(p_motivo, '')) > 500 THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  SELECT ARRAY(SELECT DISTINCT pedido_id FROM UNNEST(p_ids_delivery) AS pedidos(pedido_id))
    INTO v_ids;
  IF CARDINALITY(v_ids) <> CARDINALITY(p_ids_delivery) THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_DUPLICADO';
  END IF;

  -- Bloquea y valida elegibilidad: entregado, en efectivo, sin rendir y sin marca previa.
  PERFORM pd.id_pedidodelivery
    FROM public.pedido_delivery AS pd
    WHERE pd.id_pedidodelivery = ANY (v_ids)
      AND pd.id_empleado = p_id_empleado
      AND pd.situacion = 'E'
      AND pd.estado = 'A'
      AND pd.f_no_rendido IS NULL
      AND NOT EXISTS (
        SELECT 1
          FROM public.rendicion_delivery_detalle AS detalle
          WHERE detalle.id_pedidodelivery = pd.id_pedidodelivery
      )
      AND EXISTS (
        SELECT 1
          FROM public.pago_venta AS pg
          JOIN public.venta AS venta
            ON venta.id_venta = pg.id_venta
           AND venta.id_pedido = pd.id_pedido
           AND venta.estado = 'A'
           AND venta.anulada = 'N'
          JOIN public.metodo_pago AS mp
            ON mp.id_metodopago = pg.id_metodopago
           AND mp.estado = 'A'
           AND mp.afecta_efectivo = 'S'
          WHERE pg.estado = 'A'
      )
    ORDER BY pd.id_pedidodelivery
    FOR UPDATE;

  UPDATE public.pedido_delivery AS pd
    SET f_no_rendido = CURRENT_TIMESTAMP,
        id_usuario_no_rendido = p_id_usuario,
        motivo_no_rendido = NULLIF(BTRIM(p_motivo), ''),
        usumod = LEFT(p_logeo, 30),
        pcmod = NULLIF(LEFT(p_pc, 30), ''),
        fecmod = CURRENT_TIMESTAMP
    WHERE pd.id_pedidodelivery = ANY (v_ids)
      AND pd.id_empleado = p_id_empleado
      AND pd.situacion = 'E'
      AND pd.estado = 'A'
      AND pd.f_no_rendido IS NULL
      AND NOT EXISTS (
        SELECT 1
          FROM public.rendicion_delivery_detalle AS detalle
          WHERE detalle.id_pedidodelivery = pd.id_pedidodelivery
      );
  GET DIAGNOSTICS v_marcados = ROW_COUNT;

  IF v_marcados <> CARDINALITY(v_ids) THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_NO_VALIDO';
  END IF;

  RETURN JSONB_BUILD_OBJECT('marcados', v_marcados);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_marcar_no_rendido_delivery(
  integer, integer[], varchar, integer, varchar, varchar
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_marcar_no_rendido_delivery(
  integer, integer[], varchar, integer, varchar, varchar
) TO service_role;

NOTIFY pgrst, 'reload schema';
