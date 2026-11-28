CREATE OR REPLACE FUNCTION public.fn_validar_receta_plato_listo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_debe_validar boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_debe_validar := NEW.estado_preparacion = 'L';
  ELSIF TG_OP = 'UPDATE' THEN
    v_debe_validar := NEW.estado_preparacion = 'L'
      AND OLD.estado_preparacion IS DISTINCT FROM 'L';
  END IF;

  IF v_debe_validar
    AND EXISTS (
      SELECT 1
      FROM public.producto
      WHERE id_producto = NEW.id_producto
        AND tipo_producto = 'P'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.receta
      WHERE id_producto = NEW.id_producto
        AND estado = 'A'
    )
  THEN
    RAISE EXCEPTION USING MESSAGE = 'RECETA_NO_CONFIGURADA';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_receta_plato_listo ON public.detalle_pedido;

CREATE TRIGGER trg_validar_receta_plato_listo
BEFORE INSERT OR UPDATE OF estado_preparacion
ON public.detalle_pedido
FOR EACH ROW
EXECUTE FUNCTION public.fn_validar_receta_plato_listo();
