# Spec: reservas — implementado

## Estado actual

- Frontend: AdminReservasPage con vista Lista/Calendario, KPIs y modales de registrar llegada/anular.
- Backend: CRUD de reservas (listar, crear, registrar llegada, anular, reprogramar, disponibilidad).
- DB: Tabla `reserva` con estados P/C/A/X/N, campo `adelanto`, relación con `mesa` y `cliente`.
- Permisos: `RES_VER`, `RES_CREAR`, `RES_ANULAR`, `RES_ATENDER`, `RES_REPROGRAMAR`.

## Endpoints (REST — `authGuard` + permisos correspondientes)

### Listar

```http
GET /api/v1/reservas?fecha=&mesaId=&estado=&page=&limit=
```

- Filtros opcionales: `fecha` (formato YYYY-MM-DD), `mesaId` (número entero positivo), `estado` (`P`|`C`|`A`|`X`).
- Paginación: `page` (def 1), `limit` (def 20, máx 100).
- Orden: `f_reserva` DESC, `id_reserva` DESC.
- Retorna: `{ data: Reserva[], page, limit, total }`.

### Crear

```http
POST /api/v1/reservas
```

Cuerpo (JSON):
```json
{
  "clienteId": 1,
  "mesaId": 5,
  "fecha": "2026-12-20",
  "hora": "20:00",
  "comensales": 4,
  "observacion": "Cumpleaños",
  "adelanto": 20
}
```

- Valida que exista al menos una mesa operativa con capacidad suficiente y sin conflicto dentro de 135 minutos de protección.
- El cliente selecciona una mesa disponible; la reserva se crea con `situacion='C'`, el `id_mesa` elegido y una copia de la tolerancia de llegada configurada. La mesa todavía no se bloquea.
- Retorna: `201` con la reserva creada.

### Atender

```http
PATCH /api/v1/reservas/{id}/atender
```

- Disponible solo para personal con permiso `RES_ATENDER`; acepta reservas `C` y reservas históricas `P`.
- Efectos:
  - `situacion` → `A` (Atendida).
  - Registra la llegada sin liberar la mesa; queda protegida hasta abrir la comanda.
  - El titular ya no puede registrar su propia llegada desde QR.
- Retorna: `200` con la reserva atendida.

### Anular

```http
PATCH /api/v1/reservas/{id}/anular
```

- Efectos:
  - `situacion` → `X` (Cancelada).
  - `id_estadomesa` de la mesa → `1` (LIBRE).
- Retorna: `200` con la reserva anulada.

### Reprogramar

```http
PATCH /api/v1/reservas/{id}/reprogramar
```

Cuerpo (JSON):
```json
{
  "fecha": "2026-12-21",
  "hora": "19:00",
  "mesaId": 5,
  "comensales": 4,
  "observacion": "Cambio de fecha"
}
```

- Validaciones:
  - Si cambia de mesa: la nueva mesa debe estar operativa y tener `capacidad ≥ comensales`.
  - Si cambia fecha/hora: no debe solapar con otras reservas confirmadas/atendidas en ese horario.
- Efectos:
  - Actualiza `f_reserva` (fecha + hora).
  - Actualiza `id_mesa` si cambia.
  - La protección de la nueva asignación se aplica según la ventana de 135 minutos.
- Retorna: `200` con la reserva reprogramada.

### Disponibilidad

```http
GET /api/v1/reservas/disponibilidad?fecha=2026-12-20&hora=20:00&comensales=4
```

- Retorna lista de todas las mesas con `{ mesaId, numero, capacidad, ambiente, disponible, razon }`.
- `disponible=true` si tiene capacidad suficiente, está operativa y no existe otra reserva confirmada/atendida a menos de 135 minutos.
- `disponible=false` con `razon` explicativa (ocupada, capacidad insuficiente, fuera de servicio).

## Esquemas (Zod)

- `reservaQuerySchema`: `page`, `limit`, `fecha`, `mesaId`, `estado`.
- `reservaCreateSchema`: `clienteId`, `mesaId` (elegida por el cliente), `fecha`, `hora`, `comensales`, `observacion`, `adelanto` (≥0).
- `reservaReprogramarSchema`: `fecha` (opcional), `hora` (opcional), `mesaId` (opcional), `comensales` (opcional), `observación` (opcional).
- `disponibilidadQuerySchema`: `fecha`, `hora`, `mesaId` (opcional), `comensales` (def 1).

## Modelos

- `Reserva`: `id`, `clienteId`, `cliente`, `mesaId`, `mesa`, `fecha`, `hora`, `comensales`, `adelanto`, `observacion`, `estado` (`P`|`C`|`A`|`X`|`N`), `fechaCreacion`.
- `DisponibilidadMesa`: `mesaId`, `numero`, `capacidad`, `ambiente`, `disponible`, `razon`.
- `ReservaErrorCode`: `'NOT_FOUND' | 'VALIDATION_ERROR' | 'MESA_OCUPADA' | 'CAPACIDAD_INSUFICIENTE' | 'ESTADO_INVALIDO'`.

## Flujos Principales

### Flujo Reserva Online (Cliente)

1. Cliente entra a `/cliente/reservar`, completa fecha, hora y personas, y pulsa **Elegir mesa**.
2. El mapa muestra las mesas compatibles y disponibles; el cliente selecciona una antes de enviar.
3. La reserva se crea automáticamente en `C`, si la mesa seleccionada sigue disponible, con la tolerancia configurada guardada en la reserva.
4. La mesa se protege desde 135 minutos antes; los clientes ya sentados pueden terminar su atención.
5. Al llegar, el cliente avisa al personal; un usuario con permiso `RES_ATENDER` registra la llegada y cambia la reserva a `A`.
6. Solo después de que el personal registre la llegada, el titular puede activar la reserva por QR. Si su mesa está ocupada, puede escoger en el mapa otra mesa operativa, libre, con capacidad suficiente y sin conflicto; el servidor valida el cambio nuevamente.
7. La comanda queda vinculada a la reserva. Los acompañantes pueden unirse por QR a esa comanda; escanear el QR por sí solo no permite reclamar una reserva.
8. Al anular, `situacion='X'`, mesa a `LIBRE`.

### Flujo Reserva Staff

1. Al crear una reserva telefónica o presencial, el personal registra la mesa elegida con el cliente.
2. La reserva se crea en `C` conservando la mesa elegida y la tolerancia actual.
3. Solo el personal registra la llegada y cambia el estado a `A`. La mesa no se libera al marcar llegada.
4. Al abrir la comanda, la reserva queda vinculada al pedido; el cierre del pedido libera la mesa según el flujo de caja.
5. Anular cambia a `X` y libera la protección de la reserva.
6. Reprogramar cambia fecha/hora/mesa con validaciones.

## Estados de Reserva

| Código | Nombre | Significado | Transición |
|--------|--------|-------------|------------|
| `P` | Pendiente | Estado histórico de reservas creadas antes de la confirmación automática; el personal aún puede registrar su llegada. | `→ A` (registrar llegada), `→ N` (ausente), `→ X` (anular). |
| `C` | Confirmada | Reserva validada automáticamente al crearla; protegida desde 135 minutos antes y espera llegada del cliente. | `→ A` (personal registra llegada), `→ N` (ausente), `→ X` (anular). |
| `A` | Atendida | El personal registró la llegada; la mesa queda protegida hasta asociar la comanda. | `→ X` (anular). |
| `X` | Cancelada | Reserva cancelada. | Estado terminal. |

## KPIs (Admin)

- **Hoy**: total de reservas agendadas para la fecha actual.
- **Pendientes**: reservas históricas con estado `P` aún por atender.
- **Confirmadas**: reservas con estado `C` que esperan el registro de llegada.
- **Anuladas**: cantidad de reservas con estado `X` (canceladas).

## Permisos

| Acción | Clave | Módulo | Descripción |
|--------|-------|--------|-------------|
| Ver reservas | `RES_VER` | RESERVAS | Listar reservas. |
| Crear reservas | `RES_CREAR` | RESERVAS | Registrar presencial/online. |
| Atender reservas | `RES_ATENDER` | RESERVAS | Registrar la llegada del cliente sin liberar la mesa. |
| Anular reservas | `RES_ANULAR` | RESERVAS | Anular reserva (P→X, C→X). |

## Validaciones Negocio (alineadas a REGLAS_DE_NEGOCIO.md)

| Código | Regla | Implementación |
|--------|-------|----------------|
| **BR-RES-052** | Reserva online nace `C` con la mesa elegida por el cliente; el personal registra la llegada. Se protege físicamente 135 minutos antes. | La creación vuelve a validar capacidad y disponibilidad para la mesa seleccionada; un proceso periódico marca la mesa como reservada dentro de la ventana. |
| **VU-RES-006** | Una mesa no puede asignarse a reservas separadas por menos de 135 minutos. | Disponibilidad y trigger de base de datos validan el intervalo y serializan asignaciones concurrentes. |
| **VU-RES-007** | Crear una reserva válida cambia automáticamente su estado a `C`; solo el personal puede cambiarla a `A`. | `crearReserva` y la creación web fijan `situacion='C'`; `fn_registrar_llegada_reserva` requiere acceso de servicio y lo invoca la ruta protegida por `RES_ATENDER`. |
| **VU-RES-009** | Una reserva anulada no puede reactivarse. | Una vez `situacion='X'`, no hay endpoint para revertir a `P`/`C`/`.` |
| **BR-DER-053** | El adelanto de una reserva es opcional. Si se registra, se conserva su movimiento de caja con concepto `ADELANTO DE RESERVA`. | Al crear la reserva, si `adelanto > 0` y hay una caja abierta, inserta `MOVIMIENTO_CAJA` concepto `ADELANTO DE RESERVA`. |

## APIs Cliente

- `GET /api/v1/cliente/reservas/{id}/continuar` → devuelve la mesa asignada al titular solo después de que el personal registró la llegada.
- `GET /api/v1/cliente/reservas/{id}/mesas` → devuelve las mesas disponibles únicamente después del registro de llegada y antes de abrir la comanda.
- El titular activa la reserva desde el QR de la mesa solo después del registro de llegada del personal; el servidor valida la capacidad, estado de mesa y conflicto horario de forma atómica.
- Si la mesa asignada está ocupada, el titular puede seleccionar una alternativa disponible. Los acompañantes pueden unirse a la comanda después de abrirse; el QR no les permite reclamar otra reserva.
- `POST /api/v1/cliente/reservas` (body: `fecha`, `hora`, `comensales`, `mesaId`, `observacion`, `adelanto?`) → crea reserva `C` con mesa elegida y la tolerancia actual, asociada al cliente autenticado.
- `GET /api/v1/cliente/reservas` → lista las reservas del cliente autenticado.

## Base de Datos

### Tablas relacionadas

- `RESERVA` (id_reserva, id_cliente, id_mesa, id_usuario, f_reserva, n_personas, adelanto, situacion, observacion, feccre, usucare/pccre/usumod/pcmod/fecmod).
- `MESA` (id_mesa, numero, capacidad, id_estadomesa, ...). Estados: `1=LIBRE`, `2=OCUPADA`, `3=RESERVADA`, `4=POR COBRAR`, `5=FUERA DE SERVICIO`.
- `CLIENTE`, `PERSONA`, `USUARIO` (relaciones de negocio).

### Movimiento Caja (adevanto)

- `MOVIMIENTO_CAJA` insertado cuando la reserva creada tiene `adelanto > 0` y hay una caja abierta:
  - `concepto`: `ADELANTO DE RESERVA`.
  - `signo`: `+` (ingreso).
  - `monto`: valor del adelanto.
  - `id_caja`: current open `apertura_caja`.

## Criterios de Aceptación

1. Given un cliente completa datos de reserva → When consulta disponibilidad → Then puede abrir el mapa, ver mesas compatibles y elegir una.
2. Given un cliente envía la solicitud → When el servidor valida la mesa elegida → Then la reserva queda confirmada (`C`) conservando ese `id_mesa`, o se rechaza si ya no está disponible.
3. Given una reserva confirmada → When el titular llega → Then solo el personal puede registrar su llegada (`A`) y el QR del cliente no puede adelantar ese cambio.
4. Given una mesa ya asignada a otra reserva a menos de 135 minutos → When se intenta crear o reprogramar → Then el sistema rechaza la operación con `MESA_NO_DISPONIBLE`.
5. Given una reserva con llegada registrada por el personal → When el titular escanea el QR → Then puede activar la atención; si su mesa está ocupada, solo puede elegir otra mesa disponible desde el mapa.
6. Given una reserva pendiente → When el usuario la anula → Then el sistema registra la anulación y actualiza el estado a `Cancelada` (`X`), mesa a `LIBRE`.
7. Given los KPIs de reservas → When el admin consulta el dashboard → Then muestra Hoy/Pendientes/Confirmadas/Anuladas con conteo correcto.
8. Given una fecha y hora solicitada → When se consulta disponibilidad → Then el sistema muestra mesas operativas con capacidad suficiente y sin conflicto dentro de 135 minutos.

## Estados de Pantalla

- **Loading**: Skeleton de calendario y tabla.
- **Sin Datos**: "No existen reservas registradas."
- **Error**: "No fue posible cargar las reservas."
- **Responsive**:
  - Desktop: Calendario y tabla simultáneos.
  - Tablet: Calendario arriba, tabla abajo.
  - Mobile: Vista agenda tipo cards.

## Criterios de Prueba

- Unit tests: repo/servicio (crear confirmada, impedir continuación antes de llegada, atender, anular, reprogramar, disponibilidad).
- E2E: flujo cliente (login Gmail → crear reserva C → admin registra llegada → vista mis reservas → activar por QR).
- Cobertura de tests ≥ 80%.

---

*Documento generado a partir de la implementación real del módulo reservas al 2026-10-24.*