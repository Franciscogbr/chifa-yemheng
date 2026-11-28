LOCK TABLE public.pedido, public.detalle_pedido, public.producto
  IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE public.pedido_insumo_reserva (
  id_detallepedido integer NOT NULL
    REFERENCES public.detalle_pedido(id_detallepedido) ON DELETE CASCADE,
  id_insumo integer NOT NULL REFERENCES public.producto(id_producto),
  cantidad numeric(12,3) NOT NULL CHECK (cantidad > 0),
  estado char(1) NOT NULL DEFAULT 'R' CHECK (estado IN ('R', 'C', 'L')),
  feccre timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecmod timestamptz,
  PRIMARY KEY (id_detallepedido, id_insumo)
);

CREATE INDEX ix_pedido_insumo_reserva_activa
  ON public.pedido_insumo_reserva (id_insumo)
  WHERE estado = 'R';

ALTER TABLE public.pedido_insumo_reserva ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pedido_insumo_reserva FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pedido_insumo_reserva TO service_role;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido d
    JOIN public.pedido p ON p.id_pedido = d.id_pedido
    JOIN public.producto pr ON pr.id_producto = d.id_producto
    WHERE d.estado = 'A'
      AND d.estado_preparacion = 'P'
      AND p.anulado IS DISTINCT FROM 'S'
      AND pr.tipo_producto = 'P'
      AND NOT EXISTS (
        SELECT 1
        FROM public.receta r
        WHERE r.id_producto = d.id_producto
          AND r.estado = 'A'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'RECETA_NO_CONFIGURADA';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido d
    JOIN public.pedido p ON p.id_pedido = d.id_pedido
    JOIN public.producto pr ON pr.id_producto = d.id_producto
    WHERE d.estado = 'A'
      AND d.estado_preparacion = 'P'
      AND p.anulado IS DISTINCT FROM 'S'
      AND pr.tipo_producto NOT IN ('P', 'B')
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.detalle_pedido d
    JOIN public.pedido p ON p.id_pedido = d.id_pedido
    JOIN public.receta r
      ON r.id_producto = d.id_producto
     AND r.estado = 'A'
    LEFT JOIN public.producto i ON i.id_producto = r.id_insumo
    WHERE d.estado = 'A'
      AND d.estado_preparacion = 'P'
      AND p.anulado IS DISTINCT FROM 'S'
      AND (
        i.id_producto IS NULL
        OR i.estado <> 'A'
        OR i.tipo_producto <> 'I'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
  END IF;

  INSERT INTO public.pedido_insumo_reserva (
    id_detallepedido, id_insumo, cantidad
  )
  SELECT d.id_detallepedido, r.id_insumo,
         SUM(ROUND(r.cantidad * d.cantidad, 3))::numeric(12,3)
  FROM public.detalle_pedido d
  JOIN public.pedido p ON p.id_pedido = d.id_pedido
  JOIN public.receta r
    ON r.id_producto = d.id_producto
   AND r.estado = 'A'
  JOIN public.producto i
    ON i.id_producto = r.id_insumo
   AND i.controla_stock = 'S'
  WHERE d.estado = 'A'
    AND d.estado_preparacion = 'P'
    AND p.anulado IS DISTINCT FROM 'S'
  GROUP BY d.id_detallepedido, r.id_insumo
  HAVING SUM(ROUND(r.cantidad * d.cantidad, 3)) > 0;

  INSERT INTO public.pedido_insumo_reserva (
    id_detallepedido, id_insumo, cantidad
  )
  SELECT d.id_detallepedido, d.id_producto, ROUND(d.cantidad, 3)
  FROM public.detalle_pedido d
  JOIN public.pedido p ON p.id_pedido = d.id_pedido
  JOIN public.producto pr ON pr.id_producto = d.id_producto
  WHERE d.estado = 'A'
    AND d.estado_preparacion = 'P'
    AND p.anulado IS DISTINCT FROM 'S'
    AND pr.tipo_producto = 'B'
    AND pr.controla_stock = 'S'
    AND NOT EXISTS (
      SELECT 1
      FROM public.receta r
      WHERE r.id_producto = d.id_producto
        AND r.estado = 'A'
    )
    AND ROUND(d.cantidad, 3) > 0;

  IF EXISTS (
    SELECT 1
    FROM public.producto i
    JOIN (
      SELECT r.id_insumo, SUM(r.cantidad) AS cantidad
      FROM public.pedido_insumo_reserva r
      WHERE r.estado = 'R'
      GROUP BY r.id_insumo
    ) r ON r.id_insumo = i.id_producto
    WHERE i.controla_stock = 'S'
      AND COALESCE(i.stock_actual, 0) < r.cantidad
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE_RESERVAS_EXISTENTES';
  END IF;
END;
$$;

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

  IF EXISTS (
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

CREATE OR REPLACE FUNCTION public.fn_validar_stock_detalle_con_reservas(p_detalle integer)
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
  SELECT * INTO v_detalle
  FROM public.detalle_pedido
  WHERE id_detallepedido = p_detalle
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NOT_FOUND';
  END IF;

  SELECT * INTO v_producto
  FROM public.producto
  WHERE id_producto = v_detalle.id_producto
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.receta
    WHERE id_producto = v_detalle.id_producto AND estado = 'A'
  ) THEN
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
      IF NOT FOUND OR v_producto.estado <> 'A' OR v_producto.tipo_producto <> 'I' THEN
        RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
      END IF;

      IF v_producto.controla_stock = 'S' THEN
        SELECT COALESCE(SUM(r.cantidad), 0)
        INTO v_reservado
        FROM public.pedido_insumo_reserva r
        WHERE r.id_insumo = v_insumo.id_insumo
          AND r.estado = 'R';
        IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_insumo.cantidad THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;
      END IF;
    END LOOP;
  ELSE
    IF v_producto.tipo_producto = 'P' THEN
      RAISE EXCEPTION USING MESSAGE = 'RECETA_NO_CONFIGURADA';
    END IF;
    IF v_producto.controla_stock = 'S' THEN
      SELECT COALESCE(SUM(r.cantidad), 0)
      INTO v_reservado
      FROM public.pedido_insumo_reserva r
      WHERE r.id_insumo = v_producto.id_producto
        AND r.estado = 'R';
      IF COALESCE(v_producto.stock_actual, 0) - v_reservado < v_detalle.cantidad THEN
        RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
      END IF;
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_consumir_reserva_stock_detalle(
  p_detalle integer,
  p_usuario integer,
  p_usucre character varying,
  p_pc character varying
)
RETURNS text[]
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_detalle public.detalle_pedido%ROWTYPE;
  v_insumo public.producto%ROWTYPE;
  v_id_insumo integer;
  v_cantidad numeric(12,3);
  v_reserva numeric(12,3);
  v_stock_nuevo numeric(12,3);
  v_reservado numeric(12,3);
  v_tiene_reserva boolean;
  v_tiene_receta boolean;
  v_actor character varying(30);
  v_documento character varying(50);
  v_descontados text[] := ARRAY[]::text[];
BEGIN
  IF p_detalle IS NULL OR p_detalle <= 0
    OR p_usuario IS NULL OR p_usuario <= 0
  THEN
    RAISE EXCEPTION USING MESSAGE = 'VALIDATION_ERROR';
  END IF;

  SELECT * INTO v_detalle
  FROM public.detalle_pedido
  WHERE id_detallepedido = p_detalle
  FOR UPDATE;
  IF NOT FOUND OR v_detalle.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'PRODUCTO_NO_DISPONIBLE';
  END IF;

  v_actor := LEFT(COALESCE(NULLIF(BTRIM(p_usucre), ''), current_user), 30);
  v_documento := 'DETALLE-' || p_detalle::text;
  PERFORM pg_advisory_xact_lock(741902, 1);

  SELECT EXISTS (
    SELECT 1 FROM public.receta
    WHERE id_producto = v_detalle.id_producto AND estado = 'A'
  ) INTO v_tiene_receta;

  IF NOT v_tiene_receta THEN
    FOR v_id_insumo IN
      SELECT r.id_insumo
      FROM public.pedido_insumo_reserva r
      WHERE r.id_detallepedido = p_detalle
        AND r.estado = 'R'
      ORDER BY r.id_insumo
    LOOP
      SELECT * INTO v_insumo
      FROM public.producto
      WHERE id_producto = v_id_insumo
      FOR UPDATE;

      SELECT r.cantidad INTO v_reserva
      FROM public.pedido_insumo_reserva r
      WHERE r.id_detallepedido = p_detalle
        AND r.id_insumo = v_id_insumo
        AND r.estado = 'R'
      FOR UPDATE;

      UPDATE public.pedido_insumo_reserva
      SET estado = 'C', fecmod = CURRENT_TIMESTAMP
      WHERE id_detallepedido = p_detalle
        AND id_insumo = v_id_insumo
        AND estado = 'R';

      v_stock_nuevo := COALESCE(v_insumo.stock_actual, 0);
      IF v_insumo.controla_stock = 'S' THEN
        SELECT COALESCE(SUM(r.cantidad), 0)
        INTO v_reservado
        FROM public.pedido_insumo_reserva r
        WHERE r.id_insumo = v_id_insumo
          AND r.estado = 'R';
        v_stock_nuevo := v_stock_nuevo - v_reserva;
        IF v_stock_nuevo < v_reservado THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;
        UPDATE public.producto
        SET stock_actual = v_stock_nuevo,
            usumod = v_actor,
            pcmod = LEFT(p_pc, 30),
            fecmod = CURRENT_TIMESTAMP
        WHERE id_producto = v_id_insumo;
      END IF;

      INSERT INTO public.movimiento_inventario (
        id_producto, id_usuario, id_pedido, tipo_movimiento, cantidad,
        stock_anterior, stock_nuevo, costo_unitario, documento, observacion,
        usucre, pccre
      ) VALUES (
        v_id_insumo, p_usuario, v_detalle.id_pedido, 'S', v_reserva,
        COALESCE(v_insumo.stock_actual, 0), v_stock_nuevo,
        COALESCE(v_insumo.costo, 0), v_documento,
        LEFT('Consumo de reserva - detalle ' || p_detalle::text || ' - ' || v_insumo.n_producto, 200),
        v_actor, LEFT(p_pc, 30)
      );
      v_descontados := array_append(v_descontados, v_insumo.n_producto);
    END LOOP;
  ELSE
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

    FOR v_id_insumo IN
      SELECT ids.id_insumo
      FROM (
        SELECT r.id_insumo
        FROM public.receta r
        WHERE r.id_producto = v_detalle.id_producto
          AND r.estado = 'A'
        UNION
        SELECT r.id_insumo
        FROM public.pedido_insumo_reserva r
        WHERE r.id_detallepedido = p_detalle
          AND r.estado = 'R'
      ) AS ids
      ORDER BY ids.id_insumo
    LOOP
      SELECT * INTO v_insumo
      FROM public.producto
      WHERE id_producto = v_id_insumo
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING MESSAGE = 'INSUMO_INVALIDO';
      END IF;

      SELECT r.cantidad INTO v_reserva
      FROM public.pedido_insumo_reserva r
      WHERE r.id_detallepedido = p_detalle
        AND r.id_insumo = v_id_insumo
        AND r.estado = 'R'
      FOR UPDATE;
      v_tiene_reserva := FOUND;

      IF v_tiene_reserva THEN
        v_cantidad := v_reserva;
        UPDATE public.pedido_insumo_reserva
        SET estado = 'C', fecmod = CURRENT_TIMESTAMP
        WHERE id_detallepedido = p_detalle
          AND id_insumo = v_id_insumo
          AND estado = 'R';
      ELSE
        SELECT COALESCE(SUM(ROUND(r.cantidad * v_detalle.cantidad, 3)), 0)
        INTO v_cantidad
        FROM public.receta r
        WHERE r.id_producto = v_detalle.id_producto
          AND r.id_insumo = v_id_insumo
          AND r.estado = 'A';
        IF v_cantidad = 0 THEN
          CONTINUE;
        END IF;
      END IF;

      v_stock_nuevo := COALESCE(v_insumo.stock_actual, 0);
      IF v_insumo.controla_stock = 'S' THEN
        SELECT COALESCE(SUM(r.cantidad), 0)
        INTO v_reservado
        FROM public.pedido_insumo_reserva r
        WHERE r.id_insumo = v_id_insumo
          AND r.estado = 'R';
        v_stock_nuevo := v_stock_nuevo - v_cantidad;
        IF v_stock_nuevo < v_reservado THEN
          RAISE EXCEPTION USING MESSAGE = 'STOCK_INSUFICIENTE';
        END IF;

        UPDATE public.producto
        SET stock_actual = v_stock_nuevo,
            usumod = v_actor,
            pcmod = LEFT(p_pc, 30),
            fecmod = CURRENT_TIMESTAMP
        WHERE id_producto = v_id_insumo;
      END IF;

      INSERT INTO public.movimiento_inventario (
        id_producto, id_usuario, id_pedido, tipo_movimiento, cantidad,
        stock_anterior, stock_nuevo, costo_unitario, documento, observacion,
        usucre, pccre
      ) VALUES (
        v_id_insumo, p_usuario, v_detalle.id_pedido, 'S', v_cantidad,
        COALESCE(v_insumo.stock_actual, 0), v_stock_nuevo,
        COALESCE(v_insumo.costo, 0), v_documento,
        LEFT('Consumo por receta - detalle ' || p_detalle::text || ' - ' || v_insumo.n_producto, 200),
        v_actor, LEFT(p_pc, 30)
      );
      v_descontados := array_append(v_descontados, v_insumo.n_producto);
    END LOOP;
  END IF;

  RETURN v_descontados;
END;
$$;

ALTER FUNCTION public.fn_cambiar_preparacion_con_stock(
  integer, character varying, integer, character varying, character varying
) RENAME TO fn_cambiar_preparacion_con_stock_sin_reserva;

CREATE OR REPLACE FUNCTION public.fn_cambiar_preparacion_con_stock(
  p_detalle integer,
  p_estado character varying,
  p_usuario integer,
  p_usucre character varying,
  p_pc character varying
)
RETURNS text[]
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_documento character varying(50);
  v_descontados text[] := ARRAY[]::text[];
  v_legacy text[] := ARRAY[]::text[];
BEGIN
  IF p_estado = 'L' THEN
    PERFORM pg_advisory_xact_lock(741902, 1);
    v_documento := 'DETALLE-' || p_detalle::text;

    IF EXISTS (
      SELECT 1
      FROM public.movimiento_inventario
      WHERE documento = v_documento
        AND tipo_movimiento = 'S'
        AND estado = 'A'
    ) THEN
      UPDATE public.pedido_insumo_reserva
      SET estado = 'C', fecmod = CURRENT_TIMESTAMP
      WHERE id_detallepedido = p_detalle
        AND estado = 'R';
      RETURN public.fn_cambiar_preparacion_con_stock_sin_reserva(
        p_detalle, p_estado, p_usuario, p_usucre, p_pc
      );
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.pedido_insumo_reserva
      WHERE id_detallepedido = p_detalle
        AND estado = 'R'
    ) THEN
      v_descontados := public.fn_consumir_reserva_stock_detalle(
        p_detalle, p_usuario, p_usucre, p_pc
      );
    ELSE
      PERFORM public.fn_validar_stock_detalle_con_reservas(p_detalle);
    END IF;
  END IF;

  v_legacy := public.fn_cambiar_preparacion_con_stock_sin_reserva(
    p_detalle, p_estado, p_usuario, p_usucre, p_pc
  );
  RETURN COALESCE(v_descontados, ARRAY[]::text[])
    || COALESCE(v_legacy, ARRAY[]::text[]);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_liberar_reserva_detalle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.estado <> 'A' OR NEW.estado_preparacion = 'A' THEN
    UPDATE public.pedido_insumo_reserva
    SET estado = 'L', fecmod = CURRENT_TIMESTAMP
    WHERE id_detallepedido = NEW.id_detallepedido
      AND estado = 'R';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_liberar_reserva_detalle ON public.detalle_pedido;
CREATE TRIGGER trg_liberar_reserva_detalle
AFTER UPDATE OF estado, estado_preparacion ON public.detalle_pedido
FOR EACH ROW
EXECUTE FUNCTION public.fn_liberar_reserva_detalle();

CREATE OR REPLACE FUNCTION public.fn_liberar_reservas_pedido_anulado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.anulado = 'S' AND OLD.anulado IS DISTINCT FROM NEW.anulado THEN
    UPDATE public.pedido_insumo_reserva r
    SET estado = 'L', fecmod = CURRENT_TIMESTAMP
    FROM public.detalle_pedido d
    WHERE d.id_pedido = NEW.id_pedido
      AND d.id_detallepedido = r.id_detallepedido
      AND r.estado = 'R';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_liberar_reservas_pedido_anulado ON public.pedido;
CREATE TRIGGER trg_liberar_reservas_pedido_anulado
AFTER UPDATE OF anulado ON public.pedido
FOR EACH ROW
EXECUTE FUNCTION public.fn_liberar_reservas_pedido_anulado();

CREATE OR REPLACE FUNCTION public.fn_evitar_stock_bajo_reservas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reservado numeric(12,3);
BEGIN
  IF NEW.stock_actual < OLD.stock_actual THEN
    SELECT COALESCE(SUM(r.cantidad), 0)
    INTO v_reservado
    FROM public.pedido_insumo_reserva r
    WHERE r.id_insumo = NEW.id_producto
      AND r.estado = 'R';
    IF NEW.stock_actual < v_reservado THEN
      RAISE EXCEPTION USING MESSAGE = 'STOCK_RESERVADO';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_evitar_stock_bajo_reservas ON public.producto;
CREATE TRIGGER trg_evitar_stock_bajo_reservas
BEFORE UPDATE OF stock_actual ON public.producto
FOR EACH ROW
EXECUTE FUNCTION public.fn_evitar_stock_bajo_reservas();

REVOKE ALL ON FUNCTION public.fn_liberar_reserva_detalle()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_liberar_reservas_pedido_anulado()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_evitar_stock_bajo_reservas()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_agregar_detalle_pedido(
  p_pedido integer,
  p_prod integer,
  p_cant numeric,
  p_nota character varying,
  p_desc numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_detalle integer;
BEGIN
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;
  IF v_pedido.facturado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_FACTURADO';
  END IF;
  IF v_pedido.anulado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_ANULADO';
  END IF;
  IF v_pedido.id_mesa IS NOT NULL THEN
    SELECT em.descripcion INTO v_estado_mesa
    FROM public.mesa AS m
    JOIN public.estado_mesa AS em ON em.id_estadomesa = m.id_estadomesa
    WHERE m.id_mesa = v_pedido.id_mesa
    FOR UPDATE OF m;
    IF v_estado_mesa = 'POR COBRAR' THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_POR_COBRAR';
    END IF;
  END IF;

  CALL public.usp_agregar_detalle_pedido(p_pedido, p_prod, p_cant, p_nota, p_desc);
  v_detalle := currval('public.detalle_pedido_id_detallepedido_seq'::regclass)::integer;
  PERFORM public.fn_reservar_stock_detalle(v_detalle);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_agregar_detalle_pedido_cliente(
  p_pedido integer,
  p_prod integer,
  p_cant numeric,
  p_nota character varying,
  p_desc numeric,
  p_cliente integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_estado_mesa character varying;
  v_detalle integer;
  v_cuenta_abierta bigint;
BEGIN
  SELECT * INTO v_pedido
  FROM public.pedido
  WHERE id_pedido = p_pedido
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_COMANDA_ACTIVA';
  END IF;
  IF v_pedido.facturado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_FACTURADO';
  END IF;
  IF v_pedido.anulado = 'S' THEN
    RAISE EXCEPTION USING MESSAGE = 'PEDIDO_ANULADO';
  END IF;
  IF v_pedido.id_mesa IS NOT NULL THEN
    SELECT em.descripcion INTO v_estado_mesa
    FROM public.mesa AS m
    JOIN public.estado_mesa AS em ON em.id_estadomesa = m.id_estadomesa
    WHERE m.id_mesa = v_pedido.id_mesa
    FOR UPDATE OF m;
    IF v_estado_mesa = 'POR COBRAR' THEN
      RAISE EXCEPTION USING MESSAGE = 'MESA_POR_COBRAR';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.pedido_participante
      WHERE id_pedido = p_pedido AND id_cliente = p_cliente
    ) THEN
      RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
    END IF;
  END IF;

  CALL public.usp_agregar_detalle_pedido(p_pedido, p_prod, p_cant, p_nota, p_desc);
  v_detalle := currval('public.detalle_pedido_id_detallepedido_seq'::regclass)::integer;
  UPDATE public.detalle_pedido
  SET id_cliente = p_cliente
  WHERE id_detallepedido = v_detalle
    AND id_pedido = p_pedido;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'DETALLE_NO_REGISTRADO';
  END IF;

  SELECT cp.id INTO v_cuenta_abierta
  FROM public.cuenta_participante AS cp
  WHERE cp.id_pedido = p_pedido
    AND cp.id_cliente = p_cliente
    AND cp.estado_cuenta = 'ABIERTA'
  LIMIT 1;
  IF v_cuenta_abierta IS NULL THEN
    INSERT INTO public.cuenta_participante (id_pedido, id_cliente, estado_cuenta)
    VALUES (p_pedido, p_cliente, 'ABIERTA')
    RETURNING id INTO v_cuenta_abierta;
  END IF;

  UPDATE public.detalle_pedido AS dp
  SET id_cuenta = v_cuenta_abierta
  WHERE dp.id_pedido = p_pedido
    AND dp.id_cliente = p_cliente
    AND dp.id_cuenta IS NULL
    AND dp.estado = 'A'
    AND dp.estado_preparacion <> 'A';

  UPDATE public.detalle_pedido AS dp
  SET id_cuenta = v_cuenta_abierta
  WHERE dp.id_detallepedido = v_detalle;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'DETALLE_NO_REGISTRADO';
  END IF;

  PERFORM public.fn_reservar_stock_detalle(v_detalle);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reservar_stock_detalle(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reservar_stock_detalle(integer) TO service_role;

REVOKE ALL ON FUNCTION public.fn_validar_stock_detalle_con_reservas(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_validar_stock_detalle_con_reservas(integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.fn_consumir_reserva_stock_detalle(integer, integer, character varying, character varying)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_consumir_reserva_stock_detalle(integer, integer, character varying, character varying)
  TO service_role;

REVOKE ALL ON FUNCTION public.fn_cambiar_preparacion_con_stock(
  integer, character varying, integer, character varying, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cambiar_preparacion_con_stock(
  integer, character varying, integer, character varying, character varying
) TO service_role;

REVOKE ALL ON FUNCTION public.fn_cambiar_preparacion_con_stock_sin_reserva(
  integer, character varying, integer, character varying, character varying
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cambiar_preparacion_con_stock_sin_reserva(
  integer, character varying, integer, character varying, character varying
) TO service_role;