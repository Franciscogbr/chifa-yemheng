-- Keep recipe status independent from ingredient association status.
ALTER TABLE public.producto
  ADD COLUMN estado_receta character(1),
  ADD CONSTRAINT ck_producto_estado_receta
    CHECK (estado_receta IS NULL OR estado_receta IN ('A', 'I'));

UPDATE public.producto AS producto
SET estado_receta = CASE
  WHEN EXISTS (
    SELECT 1
    FROM public.receta AS receta
    WHERE receta.id_producto = producto.id_producto
      AND receta.estado = 'A'
  ) THEN 'A'
  ELSE 'I'
END
WHERE EXISTS (
  SELECT 1
  FROM public.receta AS receta
  WHERE receta.id_producto = producto.id_producto
    AND receta.estado IN ('A', 'I')
);

CREATE OR REPLACE FUNCTION public.fn_reemplazar_receta_completa(
  p_producto integer,
  p_insumos jsonb,
  p_usucre character varying,
  p_pc character varying,
  p_solo_nueva boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_producto integer;
  v_insumo_ids integer[];
  v_total bigint;
  v_distintos bigint;
  v_insumo record;
BEGIN
  IF p_insumos IS NULL OR jsonb_typeof(p_insumos) <> 'array' THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  IF jsonb_array_length(p_insumos) = 0 OR jsonb_array_length(p_insumos) > 100 THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  SELECT producto.id_producto
    INTO v_producto
  FROM public.producto AS producto
  WHERE producto.id_producto = p_producto
    AND producto.estado = 'A'
    AND producto.tipo_producto <> 'I'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCTO_INVALIDO';
  END IF;

  IF p_solo_nueva AND EXISTS (
    SELECT 1
    FROM public.receta
    WHERE id_producto = p_producto
      AND estado IN ('A', 'I')
  ) THEN
    RAISE EXCEPTION 'RECETA_EXISTENTE';
  END IF;

  SELECT count(*), count(DISTINCT elemento."insumoId"), array_agg(elemento."insumoId")
    INTO v_total, v_distintos, v_insumo_ids
  FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric);

  IF v_total IS NULL OR v_total = 0
    OR v_total <> v_distintos
    OR EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric)
      WHERE elemento."insumoId" IS NULL
        OR elemento.cantidad IS NULL
        OR elemento.cantidad <= 0
        OR elemento.cantidad > 9999999.999
        OR trunc(elemento.cantidad, 3) <> elemento.cantidad
    )
  THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_insumo_ids) AS seleccionado(id_insumo)
    LEFT JOIN public.producto AS producto
      ON producto.id_producto = seleccionado.id_insumo
      AND producto.estado = 'A'
      AND producto.tipo_producto = 'I'
    WHERE producto.id_producto IS NULL
  ) THEN
    RAISE EXCEPTION 'INSUMO_INVALIDO';
  END IF;

  UPDATE public.receta AS receta
  SET estado = 'I',
      usumod = p_usucre,
      pcmod = left(p_pc, 30),
      fecmod = CURRENT_TIMESTAMP
  WHERE receta.id_producto = p_producto
    AND receta.estado IN ('A', 'I')
    AND NOT (receta.id_insumo = ANY(v_insumo_ids));

  FOR v_insumo IN
    SELECT elemento."insumoId" AS id_insumo, elemento.cantidad
    FROM jsonb_to_recordset(p_insumos) AS elemento("insumoId" integer, cantidad numeric)
  LOOP
    UPDATE public.receta
    SET cantidad = v_insumo.cantidad,
        estado = 'A',
        usumod = p_usucre,
        pcmod = left(p_pc, 30),
        fecmod = CURRENT_TIMESTAMP
    WHERE id_producto = p_producto
      AND id_insumo = v_insumo.id_insumo;

    IF NOT FOUND THEN
      INSERT INTO public.receta (
        id_producto, id_insumo, cantidad, usucre, pccre, feccre, estado
      ) VALUES (
        p_producto, v_insumo.id_insumo, v_insumo.cantidad, p_usucre,
        left(p_pc, 30), CURRENT_TIMESTAMP, 'A'
      );
    END IF;
  END LOOP;

  UPDATE public.producto
  SET estado_receta = 'A',
      usumod = p_usucre,
      pcmod = left(p_pc, 30),
      fecmod = CURRENT_TIMESTAMP
  WHERE id_producto = p_producto;

  RETURN p_producto;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reemplazar_receta_completa(integer, jsonb, character varying, character varying, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reemplazar_receta_completa(integer, jsonb, character varying, character varying, boolean)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_actualizar_estado_receta(
  p_producto integer,
  p_estado character varying,
  p_usumod character varying,
  p_pc character varying
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_producto public.producto%ROWTYPE;
BEGIN
  IF p_producto IS NULL OR p_producto <= 0 OR p_estado IS NULL OR p_estado NOT IN ('A', 'I') THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  SELECT *
  INTO v_producto
  FROM public.producto
  WHERE id_producto = p_producto
  FOR UPDATE;

  IF NOT FOUND OR v_producto.tipo_producto = 'I' THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_INVALIDO';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.receta
    WHERE id_producto = p_producto
      AND estado IN ('A', 'I')
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'RECETA_NO_CONFIGURADA';
  END IF;

  IF p_estado = 'A' THEN
    IF v_producto.estado <> 'A' THEN
      RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_INVALIDO';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.receta
      WHERE id_producto = p_producto
        AND estado = 'A'
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'RECETA_SIN_INSUMOS_ACTIVOS';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.receta AS receta
      LEFT JOIN public.producto AS insumo
        ON insumo.id_producto = receta.id_insumo
      WHERE receta.id_producto = p_producto
        AND receta.estado = 'A'
        AND (
          insumo.id_producto IS NULL
          OR insumo.estado <> 'A'
          OR insumo.tipo_producto <> 'I'
        )
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
    END IF;
  END IF;

  UPDATE public.producto
  SET estado_receta = p_estado,
      usumod = p_usumod,
      pcmod = left(p_pc, 30),
      fecmod = CURRENT_TIMESTAMP
  WHERE id_producto = p_producto;

  RETURN p_producto;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_actualizar_estado_receta(integer, character varying, character varying, character varying)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_estado_receta(integer, character varying, character varying, character varying)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_reservar_stock_detalle(p_detalle integer)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_detalle public.detalle_pedido%ROWTYPE;
  v_producto public.producto%ROWTYPE;
  v_insumo record;
  v_reservado numeric(12,3);
BEGIN
  PERFORM pg_advisory_xact_lock(741902, 1);

  SELECT * INTO v_detalle
  FROM public.detalle_pedido
  WHERE id_detallepedido = p_detalle
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'DETALLE_NO_REGISTRADO';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pedido_insumo_reserva
    WHERE id_detallepedido = p_detalle
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.pedido_insumo_reserva
      WHERE id_detallepedido = p_detalle
        AND estado = 'R'
    ) THEN
      RETURN;
    END IF;
    RAISE EXCEPTION USING MESSAGE = 'RESERVA_STOCK_CERRADA';
  END IF;

  SELECT * INTO v_producto
  FROM public.producto
  WHERE id_producto = v_detalle.id_producto
  FOR UPDATE;
  IF NOT FOUND OR v_producto.estado <> 'A'
    OR v_producto.tipo_producto NOT IN ('P', 'B')
  THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  IF v_producto.estado_receta = 'A' AND EXISTS (
    SELECT 1
    FROM public.receta
    WHERE id_producto = v_detalle.id_producto
      AND estado = 'A'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.receta r
      LEFT JOIN public.producto i ON i.id_producto = r.id_insumo
      WHERE r.id_producto = v_detalle.id_producto
        AND r.estado = 'A'
        AND (i.id_producto IS NULL OR i.estado <> 'A' OR i.tipo_producto <> 'I')
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
    END IF;

    FOR v_insumo IN
      SELECT
        r.id_insumo,
        SUM(ROUND(r.cantidad * v_detalle.cantidad, 3))::numeric(12,3) AS cantidad
      FROM public.receta r
      WHERE r.id_producto = v_detalle.id_producto
        AND r.estado = 'A'
      GROUP BY r.id_insumo
      ORDER BY r.id_insumo
    LOOP
      SELECT * INTO v_producto
      FROM public.producto
      WHERE id_producto = v_insumo.id_insumo
      FOR UPDATE;

      IF v_producto.controla_stock = 'S' THEN
        SELECT COALESCE(SUM(r.cantidad), 0)
        INTO v_reservado
        FROM public.pedido_insumo_reserva r
        WHERE r.id_insumo = v_insumo.id_insumo
          AND r.estado = 'R';

        IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_insumo.cantidad THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;

        INSERT INTO public.pedido_insumo_reserva (
          id_detallepedido, id_insumo, cantidad
        ) VALUES (
          p_detalle, v_insumo.id_insumo, v_insumo.cantidad
        );
      END IF;
    END LOOP;
  ELSIF v_producto.tipo_producto = 'P' THEN
    RAISE EXCEPTION USING MESSAGE = 'RECETA_NO_CONFIGURADA';
  ELSIF v_producto.controla_stock = 'S' THEN
    SELECT COALESCE(SUM(r.cantidad), 0)
    INTO v_reservado
    FROM public.pedido_insumo_reserva r
    WHERE r.id_insumo = v_producto.id_producto
      AND r.estado = 'R';

    IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_detalle.cantidad THEN
      RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
    END IF;

    INSERT INTO public.pedido_insumo_reserva (
      id_detallepedido, id_insumo, cantidad
    ) VALUES (
      p_detalle, v_producto.id_producto, ROUND(v_detalle.cantidad, 3)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reservar_stock_detalle(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reservar_stock_detalle(integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_consumir_insumos_venta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_venta public.venta%ROWTYPE;
  v_producto public.producto%ROWTYPE;
  v_insumo record;
  v_stock_nuevo numeric(12,3);
  v_cantidad numeric(12,3);
  v_tiene_receta boolean;
BEGIN
  SELECT * INTO v_venta
  FROM public.venta
  WHERE id_venta = NEW.id_venta;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'VENTA_NO_ENCONTRADA';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.producto AS producto
    WHERE producto.id_producto = NEW.id_producto
      AND producto.estado_receta = 'A'
      AND EXISTS (
        SELECT 1 FROM public.receta
        WHERE id_producto = producto.id_producto
          AND estado = 'A'
      )
  ) INTO v_tiene_receta;

  IF v_tiene_receta THEN
    IF EXISTS (
      SELECT 1
      FROM public.receta AS receta
      LEFT JOIN public.producto AS insumo ON insumo.id_producto = receta.id_insumo
      WHERE receta.id_producto = NEW.id_producto
        AND receta.estado = 'A'
        AND (insumo.id_producto IS NULL OR insumo.estado <> 'A')
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
    END IF;

    FOR v_insumo IN
      SELECT
        receta.id_insumo,
        receta.cantidad,
        insumo.stock_actual,
        insumo.controla_stock,
        insumo.costo,
        insumo.estado
      FROM public.receta AS receta
      JOIN public.producto AS insumo ON insumo.id_producto = receta.id_insumo
      WHERE receta.id_producto = NEW.id_producto
        AND receta.estado = 'A'
      ORDER BY receta.id_insumo
      FOR UPDATE OF insumo
    LOOP
      IF v_insumo.estado <> 'A' THEN
        RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
      END IF;
      IF v_insumo.controla_stock = 'S' THEN
        v_cantidad := round(v_insumo.cantidad * NEW.cantidad, 3);
        v_stock_nuevo := COALESCE(v_insumo.stock_actual, 0) - v_cantidad;
        IF v_stock_nuevo < 0 THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;
        UPDATE public.producto
        SET stock_actual = v_stock_nuevo,
            usumod = current_user,
            pcmod = NULL,
            fecmod = CURRENT_TIMESTAMP
        WHERE id_producto = v_insumo.id_insumo;
        INSERT INTO public.movimiento_inventario (
          id_producto, id_usuario, id_pedido, tipo_movimiento, cantidad,
          stock_anterior, stock_nuevo, costo_unitario, documento, observacion
        )
        VALUES (
          v_insumo.id_insumo, v_venta.id_usuario, v_venta.id_pedido, 'S', v_cantidad,
          COALESCE(v_insumo.stock_actual, 0), v_stock_nuevo, COALESCE(v_insumo.costo, 0),
          'VENTA ' || v_venta.id_venta, 'Consumo por receta en venta ' || v_venta.id_venta
        );
      END IF;
    END LOOP;
  ELSE
    SELECT * INTO v_producto
    FROM public.producto
    WHERE id_producto = NEW.id_producto
    FOR UPDATE;
    IF FOUND AND v_producto.controla_stock = 'S' THEN
      v_cantidad := NEW.cantidad;
      v_stock_nuevo := COALESCE(v_producto.stock_actual, 0) - v_cantidad;
      IF v_stock_nuevo < 0 THEN
        RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
      END IF;
      UPDATE public.producto
      SET stock_actual = v_stock_nuevo,
          usumod = current_user,
          pcmod = NULL,
          fecmod = CURRENT_TIMESTAMP
      WHERE id_producto = NEW.id_producto;
      INSERT INTO public.movimiento_inventario (
        id_producto, id_usuario, id_pedido, tipo_movimiento, cantidad,
        stock_anterior, stock_nuevo, costo_unitario, documento, observacion
      )
      VALUES (
        NEW.id_producto, v_venta.id_usuario, v_venta.id_pedido, 'S', v_cantidad,
        COALESCE(v_producto.stock_actual, 0), v_stock_nuevo, COALESCE(v_producto.costo, 0),
        'VENTA ' || v_venta.id_venta, 'Consumo por venta ' || v_venta.id_venta
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_consumir_insumos_venta()
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';