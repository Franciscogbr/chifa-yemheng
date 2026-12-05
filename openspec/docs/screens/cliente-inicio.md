# Cliente Inicio

## Información General

### Nombre

Hub del Cliente (Post-Gmail)

### Ruta

```text
/cliente/inicio
```

> Archivo 7.1. Si entró por QR de mesa va directo a
> `/cliente/mesa/:id` (cliente-comanda.md); si entró por web,
> llega aquí.

### Shell

```text
PublicShell
```

### Feature

```text
features/cliente/inicio
```

### Roles Permitidos

```text
CLIENTE (Gmail obligatorio, ver login-cliente.md)
```

### Permisos

```text
CLIENTE_QR / CLIENTE_RESERVA / CLIENTE_PEDIDOS (propuestos)
```

---

# Objetivo

Hub cálido post-login: saludar y derivar a Reservar / Delivery / Mis reservas / Mis pedidos.

Permite:

- Ver saludo personalizado.
- Ir a Reservar mesa, Pedir delivery, Mis reservas, Mis pedidos.
- Ver estado resumido (reservas P/C, pedidos activos).

No pide ni cobra aquí.

---

# Layout

```text
┌─────────────────────────────────────────────┐
│ Hola, {nombre}                              │
├─────────────────────────────────────────────┤
│ [Reservar mesa] [Pedir delivery]            │
│ [Mis reservas]  [Mis pedidos]               │
└─────────────────────────────────────────────┘
```

Mobile-first, 2×2 cards.

---

# Secciones

## Perfil Resumen

```text
CLIENTE + PERSONA (nombre, email).
```

## Accesos

```text
→ /cliente/reservar (cliente-reservar.md)
→ /cliente/delivery (cliente-delivery.md)
→ /cliente/mis-reservas (mis-reservas.md)
→ /cliente/mis-pedidos (mis-pedidos.md)
```

## Resumen Vivo (opcional)

```text
Próxima reserva C + último pedido P/R/E.
```

---

# Reglas

```text
BR-ACC-044 (Gmail obligatorio), BR-INF-050 (identificación por correo).
```

## Entrada por QR de mesa

- Al elegir "Estoy en el local" o "Escanear QR de mesa", el inicio comprueba primero si puede obtener la ubicación.
- Si la ubicación ya está activa y permitida, valida proximidad automáticamente y abre el escáner sin pedir que el cliente active nada.
- Si no está disponible o el permiso fue denegado, indica activar la ubicación o permitir el acceso y ofrece reintentar.
- La cámara no se abre hasta que el cliente permita la ubicación y el backend confirme que está dentro del radio de pedidos QR.
- Si está fuera del radio, el modal le pide acercarse al local; la validación de proximidad sigue siendo obligatoria.
- Los demás accesos al escáner de mesa y la continuación de una reserva también exigen verificar la ubicación antes de abrir la cámara o entrar a la mesa.
- Durante la visita local se mantiene una comprobación de ubicación. Si se pierde el permiso, la señal o la proximidad, la actividad se bloquea con opciones para reintentar o volver al inicio.
- Esta comprobación previa corresponde al flujo del cliente; no obliga al personal administrativo a compartir su ubicación para usar escáneres.

---

# APIs / BD / Auditoría

```http
GET /api/cliente/resumen
```

```text
CLIENTE + PERSONA. Solo lectura. Sin auditoría salvo navegación.
```

---

# Criterios

```gherkin
Given cliente logueado con Gmail
When abre /cliente/inicio
Then ve su nombre y 4 accesos
```

```gherkin
Given el cliente elige escanear una mesa
When todavía no ha permitido o no está cerca de la ubicación del local
Then ve un modal explicativo y la cámara permanece cerrada
When permite la ubicación y está dentro del radio
Then se abre el escáner QR
```

```gherkin
Given una visita local ya iniciada
When se desactiva la ubicación o deja de confirmarse la proximidad
Then se bloquea la actividad local y se ofrecen reintento o volver al inicio
```
