SET lock_timeout = '5s';

DROP VIEW IF EXISTS public.vw_comanda_cocina;

ALTER TABLE public.categoria_producto
  DROP CONSTRAINT IF EXISTS ck_catprod_area,
  DROP COLUMN IF EXISTS area_despacho;

CREATE VIEW public.vw_comanda_cocina AS
SELECT
  p.id_pedido,
  p.numero_pedido,
  COALESCE(m.numero, 'S/M'::character varying) AS mesa,
  a.n_ambiente,
  pr.n_producto,
  dp.cantidad,
  dp.nota_cocina,
  dp.estado_preparacion,
  dp.f_solicitud,
  ((EXTRACT(epoch FROM (CURRENT_TIMESTAMP - dp.f_solicitud::timestamp with time zone)) / 60::numeric))::integer AS minutos_espera
FROM public.detalle_pedido AS dp
JOIN public.pedido AS p ON p.id_pedido = dp.id_pedido
JOIN public.producto AS pr ON pr.id_producto = dp.id_producto
LEFT JOIN public.mesa AS m ON m.id_mesa = p.id_mesa
LEFT JOIN public.ambiente AS a ON a.id_ambiente = m.id_ambiente
WHERE dp.estado_preparacion = ANY (ARRAY['P'::bpchar, 'E'::bpchar])
  AND p.anulado = 'N'::bpchar;

GRANT ALL ON TABLE public.vw_comanda_cocina TO anon, authenticated, service_role;

RESET lock_timeout;