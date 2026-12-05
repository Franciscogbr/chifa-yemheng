-- Bebidas genéricas de varias presentaciones. Los precios son referenciales;
-- se pueden ajustar desde Administración > Productos. No se asigna stock sin
-- una cantidad confirmada por el negocio.
-- Imágenes genéricas CC0 1.0:
-- Soda bottles: https://wordpress.org/photos/photo/1626201895/
-- Water bottle: https://commons.wikimedia.org/wiki/File:Bottle_of_Water.jpg
-- Fruit lemonades: https://www.flickr.com/photos/135396164@N05/43522180855
-- Juice bottle: https://www.rawpixel.com/image/5920184/photo-image-background-public-domain-fruit
INSERT INTO public.categoria_producto (
  n_categoriaproducto,
  descripcion,
  tipo_producto
)
VALUES (
  'BEBIDAS EMBOTELLADAS',
  'Gaseosas, aguas, jugos y bebidas listas para tomar',
  'B'
)
ON CONFLICT (n_categoriaproducto) DO NOTHING;

UPDATE public.categoria_producto
SET tipo_producto = 'B'
WHERE n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
  AND tipo_producto IS NULL;

INSERT INTO public.unidad_medida (n_unidad, abreviatura, codigo_sunat)
VALUES ('BOTELLA', 'BOT', 'NIU')
ON CONFLICT (n_unidad) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.categoria_producto
    WHERE n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
      AND tipo_producto = 'B'
      AND estado = 'A'
  ) THEN
    RAISE EXCEPTION 'No existe una categoría activa de tipo bebida: BEBIDAS EMBOTELLADAS';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.unidad_medida
    WHERE n_unidad = 'BOTELLA'
      AND estado = 'A'
  ) THEN
    RAISE EXCEPTION 'No existe una unidad activa: BOTELLA';
  END IF;
END
$$;

WITH bebidas (
  nombre,
  detalle,
  precio,
  imagen
) AS (
  VALUES
    ('Gaseosa cola 300 ml', 'Botella de 300 ml.', 3.50, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa cola 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa cola 1.5 L', 'Botella familiar de 1.5 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa cola sin azúcar 300 ml', 'Botella de 300 ml.', 3.50, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa cola sin azúcar 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa cola sin azúcar 1.5 L', 'Botella familiar de 1.5 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa amarilla 300 ml', 'Botella de 300 ml.', 3.50, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa amarilla 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa amarilla 1.5 L', 'Botella familiar de 1.5 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa lima-limón 300 ml', 'Botella de 300 ml.', 3.50, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa lima-limón 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa lima-limón 1.5 L', 'Botella familiar de 1.5 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa naranja 300 ml', 'Botella de 300 ml.', 3.50, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa naranja 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Gaseosa naranja 1.5 L', 'Botella familiar de 1.5 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Agua sin gas 500 ml', 'Botella de 500 ml.', 2.50, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Agua sin gas 625 ml', 'Botella de 625 ml.', 3.00, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Agua sin gas 1.5 L', 'Botella familiar de 1.5 L.', 5.50, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Agua con gas 500 ml', 'Botella de 500 ml.', 3.50, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Agua con gas 1 L', 'Botella de 1 L.', 6.00, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Agua con gas 1.5 L', 'Botella familiar de 1.5 L.', 7.50, 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Bottle_of_Water.jpg'),
    ('Té helado limón 300 ml', 'Botella de 300 ml.', 4.00, 'https://live.staticflickr.com/1893/43522180855_b4a694a201_b.jpg'),
    ('Té helado limón 500 ml', 'Botella de 500 ml.', 5.50, 'https://live.staticflickr.com/1893/43522180855_b4a694a201_b.jpg'),
    ('Té helado limón 1 L', 'Botella de 1 L.', 9.00, 'https://live.staticflickr.com/1893/43522180855_b4a694a201_b.jpg'),
    ('Néctar de durazno 300 ml', 'Botella de 300 ml.', 4.00, 'https://images.rawpixel.com/editor_1024/czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg5NjQwMzgtaW1hZ2Uta3d2eDh5M2UuanBn.jpg'),
    ('Néctar de durazno 500 ml', 'Botella de 500 ml.', 5.50, 'https://images.rawpixel.com/editor_1024/czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg5NjQwMzgtaW1hZ2Uta3d2eDh5M2UuanBn.jpg'),
    ('Néctar de durazno 1 L', 'Botella de 1 L.', 9.00, 'https://images.rawpixel.com/editor_1024/czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg5NjQwMzgtaW1hZ2Uta3d2eDh5M2UuanBn.jpg'),
    ('Bebida isotónica 500 ml', 'Botella de 500 ml.', 5.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Bebida isotónica 625 ml', 'Botella de 625 ml.', 6.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg'),
    ('Bebida isotónica 1 L', 'Botella de 1 L.', 9.00, 'https://pd.w.org/2022/02/16262018950d1d524.04019505-2048x1536.jpeg')
)
INSERT INTO public.producto (
  id_categoriaproducto,
  id_unidad,
  n_producto,
  detalle,
  precio,
  costo,
  imagen,
  tipo_producto,
  controla_stock,
  stock_actual,
  afecto_igv,
  disponible,
  estado
)
SELECT
  categoria.id_categoriaproducto,
  unidad.id_unidad,
  bebida.nombre,
  bebida.detalle,
  bebida.precio,
  0,
  bebida.imagen,
  'B',
  'N',
  0,
  'S',
  'S',
  'A'
FROM bebidas AS bebida
CROSS JOIN public.categoria_producto AS categoria
CROSS JOIN public.unidad_medida AS unidad
WHERE categoria.n_categoriaproducto = 'BEBIDAS EMBOTELLADAS'
  AND categoria.tipo_producto = 'B'
  AND categoria.estado = 'A'
  AND unidad.n_unidad = 'BOTELLA'
  AND unidad.estado = 'A'
  AND NOT EXISTS (
    SELECT 1
    FROM public.producto AS existente
    WHERE existente.id_categoriaproducto = categoria.id_categoriaproducto
      AND existente.n_producto = bebida.nombre
  );