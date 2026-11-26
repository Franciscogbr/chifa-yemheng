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
  IF p_actor_logeo IS DISTINCT FROM v_usuario.logeo THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'FORBIDDEN');
  END IF;
  IF v_usuario.bloqueado = 'S' THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'Usuario bloqueado');
  END IF;
  IF v_usuario.debe_cambiar_clave IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('ok', false, 'mensaje', 'No hay cambio obligatorio pendiente');
  END IF;

  PERFORM set_config('app.audit_temporary_password_change', 'on', true);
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

CREATE OR REPLACE FUNCTION public.fn_controlar_usuario_seguridad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_empleado_estado character(1);
  v_f_cese date;
  v_actor_logeo text;
  v_actor_id integer;
  v_cambio_acceso boolean;
  v_es_admin_objetivo boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_cambio_acceso := true;
  ELSE
    v_cambio_acceso := OLD.id_tipousuario IS DISTINCT FROM NEW.id_tipousuario
      OR OLD.id_empleado IS DISTINCT FROM NEW.id_empleado
      OR OLD.estado IS DISTINCT FROM NEW.estado
      OR OLD.bloqueado IS DISTINCT FROM NEW.bloqueado
      OR OLD.clave IS DISTINCT FROM NEW.clave;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT e.estado, e.f_cese
    INTO v_empleado_estado, v_f_cese
    FROM public.empleado AS e
    WHERE e.id_empleado = NEW.id_empleado
    FOR SHARE;

    IF NOT FOUND
       OR v_empleado_estado <> 'A'
       OR (v_f_cese IS NOT NULL AND v_f_cese <= CURRENT_DATE) THEN
      RAISE EXCEPTION USING MESSAGE = 'EMPLEADO_INACTIVO';
    END IF;
  ELSIF OLD.id_empleado IS DISTINCT FROM NEW.id_empleado
        OR (OLD.estado IS DISTINCT FROM NEW.estado AND NEW.estado = 'A') THEN
    SELECT e.estado, e.f_cese
    INTO v_empleado_estado, v_f_cese
    FROM public.empleado AS e
    WHERE e.id_empleado = NEW.id_empleado
    FOR SHARE;

    IF NOT FOUND
       OR v_empleado_estado <> 'A'
       OR (v_f_cese IS NOT NULL AND v_f_cese <= CURRENT_DATE) THEN
      RAISE EXCEPTION USING MESSAGE = 'EMPLEADO_INACTIVO';
    END IF;
  END IF;

  IF current_user NOT IN ('postgres', 'supabase_admin')
     AND current_setting('app.audit_auto_user_disable', true) IS DISTINCT FROM 'on'
     AND current_setting('app.audit_temporary_password_change', true) IS DISTINCT FROM 'on'
     AND v_cambio_acceso THEN
    v_actor_logeo := CASE WHEN TG_OP = 'INSERT' THEN NEW.usucre ELSE NEW.usumod END;
    SELECT u.id_usuario
    INTO v_actor_id
    FROM public.usuario AS u
    WHERE u.logeo = v_actor_logeo
      AND u.estado = 'A'
      AND u.bloqueado = 'N'
    LIMIT 1;

    IF v_actor_id IS NULL
       OR NOT public.fn_usuario_tiene_permiso_seguridad(v_actor_id, 'SEG_USUARIO') THEN
      RAISE EXCEPTION USING MESSAGE = 'FORBIDDEN';
    END IF;

    SELECT tu.n_tipousuario = 'ADMINISTRADOR'
    INTO v_es_admin_objetivo
    FROM public.tipo_usuario AS tu
    WHERE tu.id_tipousuario = NEW.id_tipousuario;
    IF COALESCE(v_es_admin_objetivo, false)
       AND NOT public.fn_usuario_es_administrador_activo(v_actor_id) THEN
      RAISE EXCEPTION USING MESSAGE = 'FORBIDDEN';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF public.fn_usuario_es_administrador_activo(OLD.id_usuario)
         AND NOT public.fn_usuario_es_administrador_activo(v_actor_id) THEN
        RAISE EXCEPTION USING MESSAGE = 'FORBIDDEN';
      END IF;
      IF v_actor_id = OLD.id_usuario THEN
        RAISE EXCEPTION USING MESSAGE = 'AUTO_MODIFICACION_PROHIBIDA';
      END IF;
      IF v_cambio_acceso
         AND length(btrim(COALESCE(NEW.motivo_ultimo_cambio, ''))) < 8 THEN
        RAISE EXCEPTION USING MESSAGE = 'MOTIVO_REQUERIDO';
      END IF;
    END IF;
  END IF;

  SELECT tu.n_tipousuario = 'ADMINISTRADOR'
  INTO v_es_admin_objetivo
  FROM public.tipo_usuario AS tu
  WHERE tu.id_tipousuario = NEW.id_tipousuario;
  IF TG_OP = 'INSERT' AND COALESCE(v_es_admin_objetivo, false) THEN
    PERFORM pg_advisory_xact_lock(724310, 1);
  ELSIF TG_OP = 'UPDATE'
        AND (
          COALESCE(v_es_admin_objetivo, false)
          OR public.fn_usuario_es_administrador_activo(OLD.id_usuario)
        ) THEN
    PERFORM pg_advisory_xact_lock(724310, 1);
  END IF;
  IF current_user NOT IN ('postgres', 'supabase_admin')
     AND current_setting('app.audit_temporary_password_change', true) IS DISTINCT FROM 'on' THEN
    IF TG_OP = 'INSERT' AND COALESCE(v_es_admin_objetivo, false) THEN
      IF NOT public.fn_usuario_es_administrador_activo(v_actor_id) THEN
        RAISE EXCEPTION USING MESSAGE = 'FORBIDDEN';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF COALESCE(v_es_admin_objetivo, false)
         OR public.fn_usuario_es_administrador_activo(OLD.id_usuario) THEN
        IF NOT public.fn_usuario_es_administrador_activo(v_actor_id) THEN
          RAISE EXCEPTION USING MESSAGE = 'FORBIDDEN';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF public.fn_usuario_es_administrador_activo(OLD.id_usuario)
       AND (
         OLD.id_tipousuario IS DISTINCT FROM NEW.id_tipousuario
         OR NEW.estado <> 'A'
         OR NEW.bloqueado = 'S'
       ) THEN
      PERFORM pg_advisory_xact_lock(724310, 1);
      IF NOT public.fn_hay_administrador_activo(OLD.id_usuario, NULL, NULL, NULL) THEN
        RAISE EXCEPTION USING MESSAGE = 'ULTIMO_ADMINISTRADOR';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.auth_version := COALESCE(NEW.auth_version, 0);
  ELSE
    NEW.auth_version := GREATEST(OLD.auth_version, COALESCE(NEW.auth_version, OLD.auth_version));
    IF OLD.id_tipousuario IS DISTINCT FROM NEW.id_tipousuario
       OR OLD.id_empleado IS DISTINCT FROM NEW.id_empleado
       OR OLD.estado IS DISTINCT FROM NEW.estado
       OR OLD.bloqueado IS DISTINCT FROM NEW.bloqueado
       OR OLD.clave IS DISTINCT FROM NEW.clave THEN
      NEW.auth_version := OLD.auth_version + 1;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;