DO $$
DECLARE
  v_old_role_id integer;
  v_delivery_role_id integer;
BEGIN
  PERFORM pg_advisory_xact_lock(724310, 2);

  SELECT id_rol INTO v_old_role_id
  FROM public.rol
  WHERE upper(btrim(n_rol)) = 'REPARTIDOR'
  FOR UPDATE;

  SELECT id_rol INTO v_delivery_role_id
  FROM public.rol
  WHERE upper(btrim(n_rol)) = 'DELIVERY'
  FOR UPDATE;

  IF v_old_role_id IS NOT NULL
     AND v_delivery_role_id IS NOT NULL
     AND v_old_role_id <> v_delivery_role_id THEN
    RAISE EXCEPTION USING
      MESSAGE = 'DELIVERY_ROLE_CONFLICT',
      DETAIL = 'Both REPARTIDOR and DELIVERY roles exist; merge their assignments before this migration.';
  END IF;

  IF v_old_role_id IS NOT NULL AND v_delivery_role_id IS NULL THEN
    UPDATE public.rol
    SET n_rol = 'DELIVERY',
        descripcion = 'Reparto delivery y rendición de efectivo',
        usumod = 'MIGRACION',
        fecmod = now()
    WHERE id_rol = v_old_role_id;
    v_delivery_role_id := v_old_role_id;
  ELSIF v_delivery_role_id IS NULL THEN
    INSERT INTO public.rol (n_rol, descripcion, nivel)
    VALUES ('DELIVERY', 'Reparto delivery y rendición de efectivo', 6)
    RETURNING id_rol INTO v_delivery_role_id;
  END IF;

  UPDATE public.tipo_usuario
  SET id_rol = v_delivery_role_id,
      usumod = 'MIGRACION',
      fecmod = now()
  WHERE upper(btrim(n_tipousuario)) = 'DELIVERY'
    AND id_rol IS DISTINCT FROM v_delivery_role_id;
END;
$$;

UPDATE public.rol_permiso AS rp
SET concedido = 'N',
    estado = 'I',
    usumod = 'MIGRACION',
    fecmod = now()
FROM public.permiso AS p, public.rol AS r
WHERE rp.id_permiso = p.id_permiso
  AND r.id_rol = rp.id_rol
  AND upper(btrim(r.n_rol)) = 'DELIVERY'
  AND p.clave IN ('PED_REGISTRAR', 'PED_DELIVERY')
  AND rp.estado = 'A'
  AND rp.concedido = 'S';
