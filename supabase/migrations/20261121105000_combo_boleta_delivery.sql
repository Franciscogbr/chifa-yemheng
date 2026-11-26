ALTER TABLE public.detalle_venta
  ALTER COLUMN id_producto DROP NOT NULL;

ALTER TABLE public.detalle_venta
  ADD COLUMN IF NOT EXISTS id_pedido_combo bigint,
  ADD COLUMN IF NOT EXISTS id_combo bigint,
  ADD COLUMN IF NOT EXISTS nombre_combo varchar(100),
  ADD COLUMN IF NOT EXISTS es_combo_principal char(1) NOT NULL DEFAULT 'N'
    CHECK (es_combo_principal IN ('S', 'N'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_detalle_venta_pedido_combo'
      AND conrelid = 'public.detalle_venta'::regclass
  ) THEN
    ALTER TABLE public.detalle_venta
      ADD CONSTRAINT fk_detalle_venta_pedido_combo
      FOREIGN KEY (id_pedido_combo)
      REFERENCES public.pedido_combo(id_pedido_combo);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_detalle_venta_combo_catalogo'
      AND conrelid = 'public.detalle_venta'::regclass
  ) THEN
    ALTER TABLE public.detalle_venta
      ADD CONSTRAINT fk_detalle_venta_combo_catalogo
      FOREIGN KEY (id_combo)
      REFERENCES public.combo(id_combo);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS ix_detalle_venta_pedido_combo
  ON public.detalle_venta (id_pedido_combo);
