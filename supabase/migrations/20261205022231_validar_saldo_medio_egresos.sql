CREATE OR REPLACE FUNCTION public.fn_registrar_movimiento_caja_atomic(
  p_apertura integer,
  p_usuario integer,
  p_concepto integer,
  p_metodo integer,
  p_monto numeric,
  p_descripcion character varying,
  p_referencia character varying,
  p_banco character varying
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_tipo integer;
  v_tipo_nombre character varying;
  v_concepto_afecta character(1);
  v_metodo_afecta character(1);
  v_metodo_referencia character(1);
  v_metodo_nombre character varying;
  v_afecta character(1);
  v_id integer;
  v_sistema numeric(12,2);
  v_monto_inicial numeric(12,2);
  v_saldo_metodo numeric(12,2);
BEGIN
  SELECT ac.monto_sistema, COALESCE(ac.monto_inicial, 0)
  INTO v_sistema, v_monto_inicial
  FROM public.apertura_caja AS ac
  WHERE ac.id_aperturacaja = p_apertura AND ac.situacion = 'A'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_CAJA_ABIERTA';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'MONTO_INVALIDO';
  END IF;
  IF BTRIM(COALESCE(p_descripcion, '')) = '' THEN
    RAISE EXCEPTION USING MESSAGE = 'DESCRIPCION_REQUERIDA';
  END IF;

  SELECT cc.id_tipomovimiento, tm.n_tipomovimiento, cc.afecta_efectivo,
         mp.afecta_efectivo, mp.n_metodopago, mp.requiere_referencia
  INTO v_tipo, v_tipo_nombre, v_concepto_afecta, v_metodo_afecta, v_metodo_nombre, v_metodo_referencia
  FROM public.concepto_caja AS cc
  JOIN public.tipo_movimiento_caja AS tm ON tm.id_tipomovimiento = cc.id_tipomovimiento
  JOIN public.metodo_pago AS mp ON mp.id_metodopago = p_metodo AND mp.estado = 'A'
  WHERE cc.id_concepto = p_concepto
    AND cc.estado = 'A'
    AND upper(cc.n_concepto) NOT IN (
      'VENTA AL CONTADO', 'COBRO CON TARJETA', 'COBRO BILLETERA DIGITAL'
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'MOVIMIENTO_INVALIDO';
  END IF;
  IF upper(v_tipo_nombre) LIKE '%INGRESO%' THEN
    v_tipo := 1;
  ELSIF upper(v_tipo_nombre) LIKE '%EGRESO%' THEN
    v_tipo := 2;
  ELSE
    RAISE EXCEPTION USING MESSAGE = 'MOVIMIENTO_INVALIDO';
  END IF;
  IF upper(v_metodo_nombre) LIKE '%TRANSF%'
     AND BTRIM(COALESCE(p_banco, '')) = '' THEN
    RAISE EXCEPTION USING MESSAGE = 'BANCO_REQUERIDO';
  END IF;
  IF v_metodo_referencia = 'S' AND BTRIM(COALESCE(p_referencia, '')) = '' THEN
    RAISE EXCEPTION USING MESSAGE = 'REFERENCIA_REQUERIDA';
  END IF;
  v_afecta := CASE WHEN v_concepto_afecta = 'S' AND v_metodo_afecta = 'S' THEN 'S' ELSE 'N' END;
  IF v_tipo = 2 AND v_afecta = 'S' AND v_sistema < p_monto THEN
    RAISE EXCEPTION USING MESSAGE = 'EFECTIVO_INSUFICIENTE';
  END IF;
  IF v_tipo = 2 THEN
    SELECT COALESCE(SUM(
      CASE
        WHEN upper(tm.n_tipomovimiento) LIKE '%INGRESO%' THEN mc.monto
        WHEN upper(tm.n_tipomovimiento) LIKE '%EGRESO%' THEN -mc.monto
        ELSE 0
      END
    ), 0)
    INTO v_saldo_metodo
    FROM public.movimiento_caja AS mc
    JOIN public.tipo_movimiento_caja AS tm ON tm.id_tipomovimiento = mc.id_tipomovimiento
    WHERE mc.id_aperturacaja = p_apertura
      AND mc.id_metodopago = p_metodo
      AND mc.estado = 'A';

    IF upper(BTRIM(v_metodo_nombre)) = 'EFECTIVO' THEN
      v_saldo_metodo := v_saldo_metodo + v_monto_inicial;
    END IF;
    IF v_saldo_metodo < p_monto THEN
      RAISE EXCEPTION USING MESSAGE = 'SALDO_MEDIO_INSUFICIENTE';
    END IF;
  END IF;

  INSERT INTO public.movimiento_caja (
    id_aperturacaja, id_tipomovimiento, id_concepto, id_metodopago,
    id_usuario, numero_operacion, banco, descripcion, monto,
    afecta_efectivo, documento, estado
  )
  VALUES (
    p_apertura, v_tipo, p_concepto, p_metodo, p_usuario,
    NULLIF(LEFT(BTRIM(COALESCE(p_referencia, '')), 30), ''),
    NULLIF(LEFT(BTRIM(COALESCE(p_banco, '')), 60), ''),
    LEFT(BTRIM(p_descripcion), 200), p_monto, v_afecta, 'N', 'A'
  )
  RETURNING id_movimientocaja INTO v_id;

  UPDATE public.apertura_caja AS ac
  SET total_ingresos = ac.total_ingresos + CASE WHEN v_tipo = 1 THEN p_monto ELSE 0 END,
      total_egresos = ac.total_egresos + CASE WHEN v_tipo = 2 THEN p_monto ELSE 0 END,
      monto_sistema = ac.monto_sistema + CASE
        WHEN v_afecta = 'N' THEN 0
        WHEN v_tipo = 1 THEN p_monto
        ELSE -p_monto
      END,
      usumod = CURRENT_USER,
      fecmod = CURRENT_TIMESTAMP
  WHERE ac.id_aperturacaja = p_apertura;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_registrar_movimiento_caja_atomic(integer, integer, integer, integer, numeric, character varying, character varying, character varying) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_registrar_movimiento_caja_atomic(integer, integer, integer, integer, numeric, character varying, character varying, character varying) TO service_role;

NOTIFY pgrst, 'reload schema';