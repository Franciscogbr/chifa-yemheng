ALTER TABLE public.configuracion_negocio
  ADD COLUMN radio_pedido_qr_metros integer NOT NULL DEFAULT 40,
  ADD CONSTRAINT ck_config_negocio_radio_pedido_qr
    CHECK (radio_pedido_qr_metros BETWEEN 1 AND 5000);