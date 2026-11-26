-- Permite que los pedidos presenciales agreguen combos sin cliente al abrir.
ALTER TABLE public.pedido_combo
  ALTER COLUMN id_cliente DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_agregar_combo_a_pedido(
  p_pedido integer,
  p_cliente integer,
  p_combo integer,
  p_cantidad integer,
  p_nota character varying DEFAULT ''
)
RETURNS TABLE (
  out_pedido_combo bigint,
  out_total_combo numeric,
  out_mesa_id integer
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido public.pedido%ROWTYPE;
  v_combo public.combo%ROWTYPE;
  v_cuenta bigint;
  v_pedido_combo bigint;
  v_component record;
  v_detalle integer;
  v_unidad integer;
  v_total numeric(12,2);
BEGIN
  IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_CANTIDAD_INVALIDA';
  END IF;

  SELECT pd.*
  INTO v_pedido
  FROM public.pedido pd
  WHERE pd.id_pedido = p_pedido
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

  IF p_cliente IS NULL THEN
    IF v_pedido.id_mesa IS NULL
       OR v_pedido.canal_origen IS DISTINCT FROM 'PRESENCIAL'
       OR v_pedido.modo_pago_mesa <> 'CUENTA_UNICA' THEN
      RAISE EXCEPTION USING MESSAGE = 'COMBO_CLIENTE_REQUERIDO';
    END IF;
  ELSIF v_pedido.id_mesa IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.pedido_participante pp
    WHERE pp.id_pedido = p_pedido
      AND pp.id_cliente = p_cliente
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'NO_PARTICIPANTE';
  END IF;

  SELECT cb.*
  INTO v_combo
  FROM public.combo cb
  WHERE cb.id_combo = p_combo
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_NO_ENCONTRADO';
  END IF;
  IF v_combo.estado <> 'A' THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_INACTIVO';
  END IF;
  IF v_combo.fecha_inicio IS NOT NULL
     AND v_combo.fecha_inicio > CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_NO_INICIADO';
  END IF;
  IF v_combo.fecha_fin IS NOT NULL
     AND v_combo.fecha_fin < CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_FINALIZADO';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.combo_componente cc
    WHERE cc.id_combo = p_combo
      AND cc.estado = 'A'
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_SIN_COMPONENTES';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.combo_componente cc
    LEFT JOIN public.producto pr
      ON pr.id_producto = cc.id_producto
    WHERE cc.id_combo = p_combo
      AND cc.estado = 'A'
      AND (
        pr.id_producto IS NULL
        OR pr.estado <> 'A'
        OR pr.disponible <> 'S'
      )
  ) THEN
    RAISE EXCEPTION USING MESSAGE = 'COMBO_COMPONENTE_NO_DISPONIBLE';
  END IF;

  v_total := round(v_combo.precio * p_cantidad, 2);

  IF p_cliente IS NOT NULL THEN
    SELECT cp.id
    INTO v_cuenta
    FROM public.cuenta_participante cp
    WHERE cp.id_pedido = p_pedido
      AND cp.id_cliente = p_cliente
      AND cp.estado_cuenta = 'ABIERTA'
    LIMIT 1;

    IF v_cuenta IS NULL THEN
      INSERT INTO public.cuenta_participante (
        id_pedido,
        id_cliente,
        estado_cuenta
      ) VALUES (
        p_pedido,
        p_cliente,
        'ABIERTA'
      )
      RETURNING id INTO v_cuenta;
    END IF;
  END IF;

  INSERT INTO public.pedido_combo (
    id_pedido,
    id_cliente,
    id_cuenta,
    id_combo,
    nombre_combo,
    cantidad,
    precio_unitario,
    subtotal,
    estado
  ) VALUES (
    p_pedido,
    p_cliente,
    v_cuenta,
    p_combo,
    v_combo.nombre,
    p_cantidad,
    v_combo.precio,
    v_total,
    'A'
  )
  RETURNING id_pedido_combo INTO v_pedido_combo;

  FOR v_unidad IN 1..p_cantidad LOOP
    FOR v_component IN
      SELECT cc.id_producto, cc.cantidad, cc.nota, pr.n_producto
      FROM public.combo_componente cc
      JOIN public.producto pr
        ON pr.id_producto = cc.id_producto
      WHERE cc.id_combo = p_combo
        AND cc.estado = 'A'
      ORDER BY cc.id_combo_componente
    LOOP
      IF p_cliente IS NULL THEN
        PERFORM public.fn_agregar_detalle_pedido(
          p_pedido,
          v_component.id_producto,
          v_component.cantidad,
          COALESCE(
            NULLIF(btrim(p_nota), ''),
            v_component.nota,
            'Combo: ' || v_combo.nombre
          ),
          0
        );
      ELSE
        PERFORM public.fn_agregar_detalle_pedido_cliente(
          p_pedido,
          v_component.id_producto,
          v_component.cantidad,
          COALESCE(
            NULLIF(btrim(p_nota), ''),
            v_component.nota,
            'Combo: ' || v_combo.nombre
          ),
          0,
          p_cliente
        );
      END IF;

      v_detalle := currval(
        'public.detalle_pedido_id_detallepedido_seq'
      )::integer;

      UPDATE public.detalle_pedido dp
      SET id_pedido_combo = v_pedido_combo,
          id_combo = p_combo,
          nombre_combo_snapshot = v_combo.nombre,
          combo_numero_unidad = v_unidad,
          precio_unitario = 0,
          sub_total = DEFAULT,
          descuento = 0
      WHERE dp.id_detallepedido = v_detalle
        AND dp.id_pedido = p_pedido;

      INSERT INTO public.pedido_combo_componente (
        id_pedido_combo,
        numero_unidad,
        id_producto,
        cantidad,
        id_detallepedido,
        nombre_producto,
        estado
      ) VALUES (
        v_pedido_combo,
        v_unidad,
        v_component.id_producto,
        v_component.cantidad,
        v_detalle,
        v_component.n_producto,
        'A'
      );
    END LOOP;
  END LOOP;

  PERFORM public.fn_recalcular_pedido(p_pedido);

  out_pedido_combo := v_pedido_combo;
  out_total_combo := v_total;
  out_mesa_id := v_pedido.id_mesa;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_agregar_combo_a_pedido(
  integer, integer, integer, integer, character varying
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_agregar_combo_a_pedido(
  integer, integer, integer, integer, character varying
) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_asignar_combos_sin_cliente_a_organizador()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_cuenta bigint;
BEGIN
  IF NOT NEW.es_organizador OR NOT EXISTS (
    SELECT 1
    FROM public.pedido_combo
    WHERE id_pedido = NEW.id_pedido
      AND id_cliente IS NULL
  ) THEN
    RETURN NEW;
  END IF;

  SELECT cp.id
  INTO v_cuenta
  FROM public.cuenta_participante cp
  WHERE cp.id_pedido = NEW.id_pedido
    AND cp.id_cliente = NEW.id_cliente
    AND cp.estado_cuenta = 'ABIERTA'
  LIMIT 1;

  IF v_cuenta IS NULL THEN
    INSERT INTO public.cuenta_participante (
      id_pedido,
      id_cliente,
      estado_cuenta
    ) VALUES (
      NEW.id_pedido,
      NEW.id_cliente,
      'ABIERTA'
    )
    RETURNING id INTO v_cuenta;
  END IF;

  WITH combos_asignados AS (
    UPDATE public.pedido_combo
    SET id_cliente = NEW.id_cliente,
        id_cuenta = v_cuenta
    WHERE id_pedido = NEW.id_pedido
      AND id_cliente IS NULL
    RETURNING id_pedido_combo
  )
  UPDATE public.detalle_pedido dp
  SET id_cliente = NEW.id_cliente
  FROM combos_asignados ca
  WHERE dp.id_pedido_combo = ca.id_pedido_combo;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_asignar_combos_sin_cliente_a_organizador()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_asignar_combos_sin_cliente_a_organizador
  ON public.pedido_participante;

CREATE TRIGGER trg_asignar_combos_sin_cliente_a_organizador
AFTER INSERT ON public.pedido_participante
FOR EACH ROW
EXECUTE FUNCTION public.fn_asignar_combos_sin_cliente_a_organizador();

NOTIFY pgrst, 'reload schema';