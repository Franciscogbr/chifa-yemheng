ALTER TABLE public.pedido_delivery
  ADD COLUMN IF NOT EXISTS id_cliente integer;

UPDATE public.pedido_delivery AS pd
SET id_cliente = p.id_cliente
FROM public.pedido AS p
WHERE pd.id_pedido = p.id_pedido
  AND pd.id_cliente IS DISTINCT FROM p.id_cliente;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_pedido_delivery_cliente'
      AND conrelid = 'public.pedido_delivery'::regclass
  ) THEN
    ALTER TABLE public.pedido_delivery
      ADD CONSTRAINT fk_pedido_delivery_cliente
      FOREIGN KEY (id_cliente) REFERENCES public.cliente(id_cliente);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_pedido_delivery_set_cliente()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  SELECT p.id_cliente
  INTO NEW.id_cliente
  FROM public.pedido AS p
  WHERE p.id_pedido = NEW.id_pedido;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_pedido_delivery_set_cliente()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_pedido_delivery_set_cliente ON public.pedido_delivery;
CREATE TRIGGER trg_pedido_delivery_set_cliente
  BEFORE INSERT OR UPDATE OF id_pedido
  ON public.pedido_delivery
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_pedido_delivery_set_cliente();

CREATE UNIQUE INDEX IF NOT EXISTS uq_pedido_delivery_cliente_activo
  ON public.pedido_delivery (id_cliente)
  WHERE id_cliente IS NOT NULL
    AND estado = 'A'
    AND estado_solicitud <> 'R'
    AND situacion IN ('P', 'R');

NOTIFY pgrst, 'reload schema';