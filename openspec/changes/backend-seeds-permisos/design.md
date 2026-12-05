# Diseño: Seeds Permisos Idempotentes

## Alcance

El script `specs/03_seeds_permisos.sql` asegura el catálogo de permisos que usan
las rutas del backend y establece una matriz mínima para los roles base. Resuelve
IDs mediante los nombres de roles, módulos y permisos; no depende del orden de
las secuencias.

El script conserva a `ADMINISTRADOR` con todos los permisos activos. Para los
demás roles base, activa solo los permisos incluidos en esta matriz y deja
revocados los permisos activos que no pertenecen a su alcance.

## Matriz de módulos y acciones

| Rol | Acceso previsto |
|---|---|
| ADMINISTRADOR | Todos los módulos y permisos activos |
| SUPERVISOR | Dashboard; categorías, carta y unidades; mesas y clientes; pedidos y ventas; caja y rendiciones; delivery operativo; reservas (ver, atender y reprogramar); inventario, Kardex, recetas y reportes |
| CAJERO | Clientes, lectura de productos y mesas; pedidos (ver, registrar, anular y descuentos); ventas; caja, arqueo y rendiciones; delivery operativo; reservas (incluye crear, confirmar, anular y configurar tolerancia) |
| MOZO | Comandas (ver, registrar, editar, descuentos y entrega), lectura de mesas y productos, lectura de delivery y reservas (ver y registrar llegada) |
| COCINA | Tablero de cocina y lectura de pedidos |
| DELIVERY | Entregas y consulta de sus pedidos |
| ALMACENERO | Lectura de inventario y registro de movimientos; sin acceso a recetas ni Kardex |

`MOZO` necesita `MESA_VER` para cargar el salón y `RES_VER` para consultar la
configuración de lectura de reservas. `SUPERVISOR` necesita `RES_VER` además de
los permisos operativos que ya tenía. `COCINA` no recibe permisos de clientes,
mesas, carta ni administración. `ALMACENERO` obtiene el módulo de inventario de
stock, separado de recetas y Kardex.

## Ejecución segura

- Script idempotente para tablas `permiso` y `rol_permiso`; no modifica esquema.
- Ejecutar como `postgres` o `supabase_admin` para respetar el trigger de control
  de asignación de permisos.
- El script no se ha aplicado a la base remota. Antes de ejecutarlo, revisar el
  resultado y respaldar `rol_permiso`.
- Después de aplicar los grants, el personal debe iniciar sesión nuevamente para
  recibir los permisos actualizados en su JWT.
