ALTER TABLE public.pedido_delivery ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.pedido_delivery
  FROM PUBLIC, anon, authenticated;