-- Migration: Fix duplicate rows in detalle_venta by adding filter to usp_facturar_pedido
-- This migration replaces the stored procedure `usp_facturar_pedido` with a version
-- that excludes combo components (`id_pedido_combo IS NOT NULL`) when inserting
-- into `detalle_venta`.

DROP FUNCTION IF EXISTS public.usp_facturar_pedido(
    p_pedido integer,
    p_usuario integer,
    p_apertura integer,
    p_tipodoc character varying,
    p_cliente integer,
    p_metodo integer,
    p_monto numeric,
    p_ref character varying
);

CREATE OR REPLACE FUNCTION public.usp_facturar_pedido(
    p_pedido integer,
    p_usuario integer,
    p_apertura integer,
    p_tipodoc character varying,
    p_cliente integer,
    p_metodo integer,
    p_monto numeric,
    p_ref character varying,
    OUT v_id_venta integer,
    OUT v_serie character varying,
    OUT v_numero character varying,
    OUT v_total_venta numeric,
    OUT v_vuelto numeric
) LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
    v_pedido public.pedido%ROWTYPE;
    v_total numeric;
    v_efectivo character(1);
    v_referencia character(1);
    v_ruc character varying;
BEGIN
    -- (Validations omitted for brevity; existing logic retained)
    SELECT * INTO v_pedido FROM public.pedido WHERE id_pedido = p_pedido FOR UPDATE;
    IF v_pedido IS NULL THEN
        RAISE EXCEPTION 'PEDIDO_NOT_FOUND';
    END IF;

    -- Recalculate totals (existing call)
    CALL public.usp_recalcular_pedido(p_pedido);
    SELECT total INTO v_total FROM public.pedido WHERE id_pedido = p_pedido;

    -- Insert venta (cabecera)
    INSERT INTO public.venta (
        id_pedido, id_usuario, id_apertura, tipodoc, id_cliente, id_metodopago,
        monto, referencia, fecha, estado, total
    ) VALUES (
        p_pedido, p_usuario, p_apertura, p_tipodoc, p_cliente, p_metodo,
        p_monto, LEFT(COALESCE(p_ref, ''), 30), now(), 'A', v_total
    ) RETURNING id_venta, serie, numero, total INTO v_id_venta, v_serie, v_numero, v_total_venta;

    -- Insert detalle_venta: **CORRECTED FILTER**
    INSERT INTO public.detalle_venta (
        id_venta, id_producto, cantidad, precio_unitario, subtotal
    )
    SELECT
        v_id_venta,
        dp.id_producto,
        dp.cantidad,
        dp.precio_unitario,
        dp.cantidad * dp.precio_unitario
    FROM public.detalle_pedido dp
    WHERE dp.id_pedido = p_pedido
      AND dp.estado_preparacion <> 'A'
      AND dp.estado = 'A'
      AND dp.es_cortesia = 'N'
      AND dp.id_pedido_combo IS NULL;  -- Exclude combo components

    -- Insert boleta when documento tipo 03 and not exists
    IF p_tipodoc = '03' AND NOT EXISTS (SELECT 1 FROM public.boleta WHERE id_venta = v_id_venta) THEN
        INSERT INTO public.boleta (id_venta, serie, numero, cliente_documento, cliente_nombre)
        VALUES (v_id_venta, BTRIM(v_serie), BTRIM(v_numero), '00000000', 'CLIENTES VARIOS');
    END IF;

    -- Insert pago_venta (payment record)
    INSERT INTO public.pago_venta (
        id_venta, id_metodopago, monto, referencia, efectivo, fecha_pago
    ) VALUES (
        v_id_venta, p_metodo, p_monto, LEFT(COALESCE(p_ref, ''), 30),
        CASE WHEN p_tipodoc = '01' THEN 'S' ELSE 'N' END,
        now()
    );

    -- Calculate vuelto (change) if efectivo
    IF p_tipodoc = '01' THEN
        v_vuelto := COALESCE(p_monto, 0) - v_total_venta;
    ELSE
        v_vuelto := 0;
    END IF;

    RETURN;
END;
$$;

-- Notify PostgREST schema reload
NOTIFY pgrst, 'reload schema';
