ALTER TABLE public.usuario
  ADD COLUMN IF NOT EXISTS auth_user_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_usuario_auth_user'
      AND conrelid = 'public.usuario'::regclass
  ) THEN
    ALTER TABLE public.usuario
      ADD CONSTRAINT fk_usuario_auth_user
      FOREIGN KEY (auth_user_id)
      REFERENCES auth.users(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_usuario_auth_user_id
  ON public.usuario (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

COMMENT ON COLUMN public.usuario.auth_user_id IS
  'Identidad de Supabase Auth vinculada al usuario interno del personal';
