DROP VIEW public.vw_clientes;

ALTER TABLE public.cliente
  DROP COLUMN puntos;

CREATE VIEW public.vw_clientes AS
SELECT
  c.id_cliente,
  c.codigo_cliente,
  c.tipo_cliente,
  CASE
    WHEN c.tipo_cliente = 'N'::bpchar THEN TRIM(BOTH FROM (((COALESCE(p.nombre, ''::character varying)::text || ' '::text) || COALESCE(p.ap_paterno, ''::character varying)::text) || ' '::text) || COALESCE(p.ap_materno, ''::character varying)::text)::character varying
    ELSE e.razon_social
  END AS cliente,
  CASE
    WHEN c.tipo_cliente = 'N'::bpchar THEN p.n_documento::bpchar
    ELSE e.ruc
  END AS documento,
  CASE
    WHEN c.tipo_cliente = 'N'::bpchar THEN p.direccion
    ELSE e.direccion
  END AS direccion,
  CASE
    WHEN c.tipo_cliente = 'N'::bpchar THEN p.celular::character varying
    ELSE e.telefono
  END AS telefono,
  c.estado
FROM public.cliente c
LEFT JOIN public.persona p ON p.id_persona = c.id_persona
LEFT JOIN public.empresa e ON e.id_empresa = c.id_empresa;

ALTER VIEW public.vw_clientes OWNER TO postgres;

GRANT ALL PRIVILEGES ON TABLE public.vw_clientes TO anon, authenticated, service_role;