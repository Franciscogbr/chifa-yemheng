-- Agrega imagen y nota a nivel combo, quita nota de componentes
ALTER TABLE public.combo
  ADD COLUMN IF NOT EXISTS imagen_url varchar(500),
  ADD COLUMN IF NOT EXISTS nota varchar(500);

-- La nota es solo del combo, no de cada componente
ALTER TABLE public.combo_componente
  DROP COLUMN IF EXISTS nota;

CREATE INDEX IF NOT EXISTS ix_combo_imagen_estado
  ON public.combo (estado, imagen_url);

COMMENT ON COLUMN public.combo.imagen_url IS 'URL de la imagen del combo (storage o externa)';
COMMENT ON COLUMN public.combo.nota IS 'Nota general del combo, no de sus componentes';
