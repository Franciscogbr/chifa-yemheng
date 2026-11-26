DROP TRIGGER IF EXISTS trg_promocion_capturar_descuento_manual ON public.detalle_pedido;
DROP TRIGGER IF EXISTS trg_promocion_aplicar_detalle_insert ON public.detalle_pedido;
DROP TRIGGER IF EXISTS trg_promocion_aplicar_detalle_update ON public.detalle_pedido;
DROP TRIGGER IF EXISTS trg_promocion_vincular_venta ON public.venta;
DROP TRIGGER IF EXISTS trg_promocion_revertir_pedido ON public.pedido;
DROP TRIGGER IF EXISTS trg_promocion_revertir_venta ON public.venta;

DROP FUNCTION IF EXISTS public.fn_aplicar_promociones_pedido(integer);
DROP FUNCTION IF EXISTS public.fn_promocion_capturar_descuento_manual();
DROP FUNCTION IF EXISTS public.fn_promocion_al_insertar_detalle();
DROP FUNCTION IF EXISTS public.fn_promocion_vincular_venta();
DROP FUNCTION IF EXISTS public.fn_promocion_revertir_pedido();
DROP FUNCTION IF EXISTS public.fn_promocion_revertir_venta();
DROP FUNCTION IF EXISTS public.fn_reporte_promociones(integer[]);
DROP FUNCTION IF EXISTS public.fn_guardar_promocion(
  integer, varchar, integer, integer, timestamptz, timestamptz,
  integer, integer, character, integer[], varchar, varchar
);

DO $$
DECLARE
  v_pedido integer;
BEGIN
  FOR v_pedido IN
    SELECT DISTINCT dp.id_pedido
    FROM public.detalle_pedido AS dp
    JOIN public.pedido AS p ON p.id_pedido = dp.id_pedido
    WHERE p.facturado <> 'S'
      AND p.anulado <> 'S'
      AND dp.estado = 'A'
      AND dp.descuento IS DISTINCT FROM dp.descuento_manual
  LOOP
    UPDATE public.detalle_pedido
    SET descuento = descuento_manual
    WHERE id_pedido = v_pedido
      AND estado = 'A'
      AND descuento IS DISTINCT FROM descuento_manual;

    PERFORM public.fn_recalcular_pedido(v_pedido);
  END LOOP;
END;
$$;

ALTER TABLE public.detalle_pedido
  DROP COLUMN IF EXISTS descuento_manual,
  DROP COLUMN IF EXISTS descuento_promocion,
  DROP COLUMN IF EXISTS id_promocion;

DROP TABLE IF EXISTS public.promocion_aplicada;
DROP TABLE IF EXISTS public.promocion_producto_excluido;
DROP TABLE IF EXISTS public.promocion;
