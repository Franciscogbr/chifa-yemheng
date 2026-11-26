DROP TRIGGER IF EXISTS trg_categoria_producto_insertar_al_inicio
  ON public.categoria_producto;

DROP FUNCTION IF EXISTS public.categoria_producto_insertar_al_inicio();
DROP FUNCTION IF EXISTS public.mover_categoria_producto(
  integer, text, character varying, character varying
);
DROP FUNCTION IF EXISTS public.fn_mover_categoria_orden(integer, text);

ALTER TABLE public.categoria_producto
  DROP COLUMN IF EXISTS orden_carta;