ALTER TABLE public.usuario ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.usuario FROM anon, authenticated;
