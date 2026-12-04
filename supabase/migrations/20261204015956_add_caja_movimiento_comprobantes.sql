ALTER TABLE public.movimiento_caja
  ADD COLUMN IF NOT EXISTS comprobante_path text;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'caja-comprobantes',
  'caja-comprobantes',
  false,
  8388608,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.fn_registrar_movimiento_caja_con_comprobante_atomic(
  p_apertura integer,
  p_usuario integer,
  p_concepto integer,
  p_metodo integer,
  p_monto numeric,
  p_descripcion character varying,
  p_referencia character varying,
  p_banco character varying,
  p_comprobante_path text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id integer;
  v_comprobante_path text;
BEGIN
  v_id := public.fn_registrar_movimiento_caja_atomic(
    p_apertura,
    p_usuario,
    p_concepto,
    p_metodo,
    p_monto,
    p_descripcion,
    p_referencia,
    p_banco
  );
  v_comprobante_path := NULLIF(BTRIM(COALESCE(p_comprobante_path, '')), '');

  IF v_comprobante_path IS NOT NULL THEN
    UPDATE public.movimiento_caja
    SET comprobante_path = v_comprobante_path
    WHERE id_movimientocaja = v_id
      AND estado = 'A';

    IF NOT FOUND THEN
      RAISE EXCEPTION USING MESSAGE = 'MOVIMIENTO_COMPROBANTE_NO_ENCONTRADO';
    END IF;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_registrar_movimiento_caja_con_comprobante_atomic(
  integer, integer, integer, integer, numeric, character varying, character varying, character varying, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_registrar_movimiento_caja_con_comprobante_atomic(
  integer, integer, integer, integer, numeric, character varying, character varying, character varying, text
) TO service_role;

CREATE OR REPLACE VIEW public.vw_reportes_movimientos_caja
WITH (security_invoker = true)
AS
SELECT
  mc.id_movimientocaja,
  mc.f_movimiento AS fecha,
  c.n_caja AS caja,
  ac.numero_turno AS turno,
  tm.n_tipomovimiento AS tipo_movimiento,
  cc.n_concepto AS concepto,
  mp.n_metodopago AS metodo_pago,
  mc.monto,
  mc.afecta_efectivo,
  mc.descripcion,
  mc.numero_operacion,
  mc.banco,
  u.id_usuario,
  u.logeo AS usuario,
  mc.comprobante_path
FROM public.movimiento_caja AS mc
JOIN public.apertura_caja AS ac ON ac.id_aperturacaja = mc.id_aperturacaja
JOIN public.caja AS c ON c.id_caja = ac.id_caja
JOIN public.tipo_movimiento_caja AS tm ON tm.id_tipomovimiento = mc.id_tipomovimiento
JOIN public.concepto_caja AS cc ON cc.id_concepto = mc.id_concepto
JOIN public.metodo_pago AS mp ON mp.id_metodopago = mc.id_metodopago
JOIN public.usuario AS u ON u.id_usuario = mc.id_usuario
WHERE mc.estado = 'A';

REVOKE ALL ON public.vw_reportes_movimientos_caja FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vw_reportes_movimientos_caja TO service_role;

NOTIFY pgrst, 'reload schema';