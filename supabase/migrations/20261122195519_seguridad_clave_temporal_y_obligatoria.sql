ALTER TABLE public.usuario
  ADD COLUMN IF NOT EXISTS debe_cambiar_clave boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.fn_cambiar_clave_temporal(
  p_id_usuario integer,
  p_clave_actual text,
  p_clave_nueva text,
  p_actor_logeo text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_usuario public.usuario%ROWTYPE;
  v_hash_nueva text;
BEGIN
  SELECT *
  INTO v_usuario
  FROM public.usuario
  WHERE id_usuario = p_id_usuario
  FOR UPDATE;

  IF NOT FOUND OR v_usuario.estado <> 'A' THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'Usuario inactivo');
  END IF;
  IF v_usuario.bloqueado = 'S' THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'Usuario bloqueado');
  END IF;
  IF v_usuario.debe_cambiar_clave IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'No hay cambio obligatorio pendiente');
  END IF;

  v_hash_nueva := encode(digest(p_clave_nueva, 'sha256'), 'hex');
  IF v_hash_nueva = v_usuario.clave THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'La nueva clave debe ser distinta a la actual');
  END IF;

  IF v_usuario.clave IS DISTINCT FROM encode(digest(p_clave_actual, 'sha256'), 'hex') THEN
    PERFORM set_config('app.audit_auto_user_disable', 'on', true);
    UPDATE public.usuario
    SET intentos = intentos + 1,
        bloqueado = CASE WHEN intentos + 1 >= 3 THEN 'S' ELSE 'N' END,
        motivo_ultimo_cambio = CASE WHEN intentos + 1 >= 3
          THEN 'Bloqueo automático tras 3 intentos fallidos al cambiar clave temporal'
          ELSE motivo_ultimo_cambio END,
        usumod = p_actor_logeo,
        pcmod = NULL,
        fecmod = CURRENT_TIMESTAMP
    WHERE id_usuario = p_id_usuario;
    RETURN jsonb_build_object('ok', false, 'mensaje', 'Clave actual incorrecta');
  END IF;

  PERFORM set_config('app.audit_auto_user_disable', 'on', true);
  UPDATE public.usuario
  SET clave = v_hash_nueva,
      debe_cambiar_clave = false,
      intentos = 0,
      motivo_ultimo_cambio = 'Cambio obligatorio de clave temporal completado',
      usumod = p_actor_logeo,
      pcmod = NULL,
      fecmod = CURRENT_TIMESTAMP
  WHERE id_usuario = p_id_usuario;

  RETURN jsonb_build_object('ok', true, 'mensaje', 'Clave actualizada');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cambiar_clave_temporal(integer, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cambiar_clave_temporal(integer, text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_auditar_motivo_seguridad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id_usuario integer;
  v_id_registro integer;
  v_actor_logeo text;
  v_tabla varchar(50);
  v_accion varchar(20);
  v_motivo text;
  v_terminal text;
  v_cambio_relevante boolean := false;
BEGIN
  v_actor_logeo := COALESCE(
    NULLIF(to_jsonb(NEW) ->> 'usumod', ''),
    NULLIF(to_jsonb(NEW) ->> 'usucre', '')
  );
  v_motivo := NULLIF(btrim(to_jsonb(NEW) ->> 'motivo_ultimo_cambio'), '');
  v_terminal := LEFT(COALESCE(
    NULLIF(to_jsonb(NEW) ->> 'pcmod', ''),
    NULLIF(to_jsonb(NEW) ->> 'pccre', '')
  ), 30);

  IF TG_TABLE_NAME = 'usuario' THEN
    v_tabla := 'USUARIO';
    v_id_registro := COALESCE((to_jsonb(NEW) ->> 'id_usuario')::integer, 0);
    IF TG_OP = 'INSERT' THEN
      v_cambio_relevante := v_motivo IS NOT NULL;
      v_accion := 'CREACION_USUARIO';
    ELSE
      v_cambio_relevante := OLD.id_tipousuario IS DISTINCT FROM NEW.id_tipousuario
        OR OLD.id_empleado IS DISTINCT FROM NEW.id_empleado
        OR OLD.estado IS DISTINCT FROM NEW.estado
        OR OLD.bloqueado IS DISTINCT FROM NEW.bloqueado
        OR OLD.clave IS DISTINCT FROM NEW.clave
        OR OLD.motivo_ultimo_cambio IS DISTINCT FROM NEW.motivo_ultimo_cambio;
      v_accion := CASE
        WHEN OLD.clave IS DISTINCT FROM NEW.clave
          AND to_jsonb(NEW) ->> 'debe_cambiar_clave' = 'true' THEN 'RESTABLECER_CLAVE'
        WHEN OLD.bloqueado = 'S' AND NEW.bloqueado = 'N' THEN 'DESBLOQUEO'
        WHEN OLD.estado = 'A' AND NEW.estado <> 'A' THEN 'DESACTIVACION'
        ELSE 'CAMBIO_ACCESO'
      END;
    END IF;
  ELSIF TG_TABLE_NAME = 'rol' THEN
    v_tabla := 'ROL';
    v_id_registro := COALESCE((to_jsonb(NEW) ->> 'id_rol')::integer, 0);
    IF TG_OP = 'INSERT' THEN
      v_cambio_relevante := v_motivo IS NOT NULL;
      v_accion := 'CREACION_ROL';
    ELSE
      v_cambio_relevante := OLD.n_rol IS DISTINCT FROM NEW.n_rol
        OR OLD.descripcion IS DISTINCT FROM NEW.descripcion
        OR OLD.estado IS DISTINCT FROM NEW.estado
        OR OLD.motivo_ultimo_cambio IS DISTINCT FROM NEW.motivo_ultimo_cambio;
      v_accion := 'CAMBIO_ROL';
    END IF;
  ELSE
    v_tabla := 'ROL_PERMISO';
    IF TG_OP = 'INSERT' THEN
      v_id_registro := COALESCE((to_jsonb(NEW) ->> 'id_rolpermiso')::integer, 0);
      v_cambio_relevante := true;
    ELSE
      v_id_registro := COALESCE((to_jsonb(NEW) ->> 'id_rolpermiso')::integer, (to_jsonb(OLD) ->> 'id_rolpermiso')::integer, 0);
      v_cambio_relevante := OLD.id_rol IS DISTINCT FROM NEW.id_rol
        OR OLD.id_permiso IS DISTINCT FROM NEW.id_permiso
        OR OLD.concedido IS DISTINCT FROM NEW.concedido
        OR OLD.estado IS DISTINCT FROM NEW.estado
        OR OLD.motivo_ultimo_cambio IS DISTINCT FROM NEW.motivo_ultimo_cambio;
    END IF;
    v_accion := 'ASIGNACION_PERMISOS';
  END IF;

  IF NOT v_cambio_relevante OR v_motivo IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT u.id_usuario
  INTO v_id_usuario
  FROM public.usuario AS u
  WHERE u.logeo = v_actor_logeo
  LIMIT 1;

  INSERT INTO public.auditoria (
    id_usuario, n_tabla, accion, id_registro, valor_anterior, valor_nuevo, terminal
  )
  VALUES (
    v_id_usuario,
    v_tabla,
    v_accion,
    v_id_registro,
    CASE WHEN TG_OP = 'INSERT' THEN NULL
      ELSE jsonb_build_object('motivo', OLD.motivo_ultimo_cambio)::text END,
    jsonb_build_object('motivo', v_motivo)::text,
    v_terminal
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_auditar_motivo_seguridad()
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';