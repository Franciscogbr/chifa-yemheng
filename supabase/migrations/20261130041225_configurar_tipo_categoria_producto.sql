ALTER TABLE public.categoria_producto
  ADD COLUMN IF NOT EXISTS tipo_producto character(1);

WITH tipos_categoria AS (
  SELECT
    id_categoriaproducto,
    min(tipo_producto::text)::character(1) AS tipo_producto
  FROM public.producto
  GROUP BY id_categoriaproducto
  HAVING count(DISTINCT tipo_producto) = 1
)
UPDATE public.categoria_producto AS categoria
SET tipo_producto = tipos_categoria.tipo_producto
FROM tipos_categoria
WHERE categoria.id_categoriaproducto = tipos_categoria.id_categoriaproducto
  AND categoria.tipo_producto IS NULL;

UPDATE public.producto
SET tiempo_preparacion = NULL
WHERE tipo_producto <> 'P'
  AND tiempo_preparacion IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_categoria_producto_tipo'
      AND conrelid = 'public.categoria_producto'::regclass
  ) THEN
    ALTER TABLE public.categoria_producto
      ADD CONSTRAINT ck_categoria_producto_tipo
      CHECK (tipo_producto IS NULL OR tipo_producto IN ('P', 'B', 'I'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_categoria_producto_tipo'
      AND conrelid = 'public.categoria_producto'::regclass
  ) THEN
    ALTER TABLE public.categoria_producto
      ADD CONSTRAINT uq_categoria_producto_tipo
      UNIQUE (id_categoriaproducto, tipo_producto);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_producto_tiempo_por_tipo'
      AND conrelid = 'public.producto'::regclass
  ) THEN
    ALTER TABLE public.producto
      ADD CONSTRAINT ck_producto_tiempo_por_tipo
      CHECK (tipo_producto = 'P' OR tiempo_preparacion IS NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_producto_categoria_tipo'
      AND conrelid = 'public.producto'::regclass
  ) THEN
    ALTER TABLE public.producto
      ADD CONSTRAINT fk_producto_categoria_tipo
      FOREIGN KEY (id_categoriaproducto, tipo_producto)
      REFERENCES public.categoria_producto (id_categoriaproducto, tipo_producto)
      NOT VALID;
  END IF;
END
$$;

ALTER TABLE public.producto
  VALIDATE CONSTRAINT fk_producto_categoria_tipo;