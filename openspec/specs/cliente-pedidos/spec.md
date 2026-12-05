# Spec: cliente-pedidos — comanda del cliente (verdad actual)

Consolidada desde código actual. En caso de conflicto, manda el código.

## Endpoints (`/api/v1/cliente-pedidos`, `clienteAuthGuard`)

### POST / (abrir comanda)
- Body: `{ tipo, mesaId, comensales?, observacion? }`.
- 201 comanda creada o recuperada; para una mesa QR activa no duplica el pedido y registra/revalida al cliente como participante.

### POST /:id/detalles (agregar plato)
- Body: `{ productoId, cantidad, nota?, descuento? }`.
- 200 pedido actualizado.

## Verificación de ubicación para pedidos QR

- Antes de entrar al menú desde un QR de mesa, el navegador obtiene la ubicación actual y el backend valida el radio con `POST /api/v1/cliente/pedidos/validar-ubicacion-qr`. Si se deniega el permiso, no se abre el menú.
- Las operaciones de pedido del cliente envían latitud, longitud y precisión al backend; no se guardan las coordenadas del cliente.
- El backend compara la ubicación con `configuracion_negocio.lat_local/lng_local` y solo permite continuar si la precisión confirma que el cliente está dentro de `configuracion_negocio.radio_pedido_qr_metros`.
- La unión a comandas y la elección de atención por QR también requieren la validación del radio. El radio se configura en el modal de pedidos QR de la pantalla Parámetros, separado de la cobertura de delivery, y admite valores enteros de 1 a 5000 metros (por defecto, 40).
- Sin permiso, con ubicación imprecisa, fuera del radio o sin coordenadas configuradas para el local, la operación se rechaza. Los pedidos registrados por el personal no pasan por esta validación.

### POST /:id/recalcular
- 200 pedido con totales actualizados.

### GET /activos?mesaId=
- 200 `{ data: [pedidos abiertos de la mesa] }`.

### GET /comanda?mesaId=
- 200 comanda activa de la mesa, modo de pago, organizador, participantes y consumo estimado por participante (o `{}` si no hay).
- Registrar a un cliente nuevo como participante si la mesa aún admite incorporaciones; un participante existente puede recuperar el acceso a su comanda.

### GET /:id (detalle)
- 200 pedido con detalle. 403 `NO_PARTICIPANTE` si cliente no participa.

### PATCH /cuenta
- Body: `{ mesaId }`.
- 200 `{ ok: true }` — pide la cuenta (cambia a YA_POR_COBRAR).

### PATCH /:id/modo-pago
- Body: `{ modo: "CUENTA_UNICA" | "POR_CONSUMO" }`.
- Solo el organizador puede cambiarlo mientras la mesa no esté POR COBRAR.
- La asignación por consumo conserva una sola venta, comprobante y método de pago; Caja registra los aportes por participante y valida que cubran exactamente el total.
