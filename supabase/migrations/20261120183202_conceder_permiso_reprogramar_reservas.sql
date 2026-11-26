ALTER TABLE public.rol_permiso DISABLE TRIGGER tr_proteger_permiso_admin;

INSERT INTO public.permiso (id_modulo, n_permiso, clave, descripcion)
SELECT m.id_modulo, 'Reprogramar reservas', 'RES_REPROGRAMAR',
       'Reprogramar reservas y configurar la tolerancia de llegada'
FROM public.modulo AS m
WHERE m.n_modulo = 'RESERVAS'
  AND NOT EXISTS (
    SELECT 1
    FROM public.permiso AS p
    WHERE p.clave = 'RES_REPROGRAMAR'
  );

INSERT INTO public.rol_permiso (
  id_rol, id_permiso, concedido, usucre, pccre, feccre, estado
)
SELECT r.id_rol, p.id_permiso, 'S', 'SISTEMA', NULL, now(), 'A'
FROM public.rol AS r
JOIN public.permiso AS p ON p.clave = 'RES_REPROGRAMAR'
WHERE r.n_rol IN ('ADMINISTRADOR', 'SUPERVISOR')
ON CONFLICT (id_rol, id_permiso) DO UPDATE
SET concedido = 'S',
    estado = 'A',
    usumod = 'SISTEMA',
    pcmod = NULL,
    fecmod = now();

ALTER TABLE public.rol_permiso ENABLE TRIGGER tr_proteger_permiso_admin;