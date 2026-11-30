# Inventario

## Información General

### Nombre

Gestión de Stock de Insumos

### Ruta

```text
/admin/inventario
```

### Shell

```text
AdminShell
```

### Feature

```text
features/admin/inventario
```

### Roles Permitidos

```text
ADMIN
GERENTE
SUPERVISOR
```

### Permisos

```text
INV_VER
INV_CREAR
INV_KARDEX
```

> Hoy citados en roles.md:406 como huérfanos.
> Este archivo + recetas.md los legitiman.

---

# Objetivo

Controlar existencias de insumos y mantener el Kardex de los productos vendibles
configurados con control de stock.

Permite:

- Ver el stock actual de insumos controlados.
- Mostrar por defecto solo insumos con control de stock; permitir consultar aparte los insumos sin control.
- Ver kardex (movimientos) por insumo.
- Registrar ajustes: entrada (compra) / salida (merma) / regularización.
- Descontar automáticamente los insumos de recetas y los productos vendibles con stock directo al marcar el detalle como Listo.

No permite:

- Vender insumos (Tipo_Producto='I' nunca en carta).
- Editar receta (ver `recetas.md`).

---

# Usuarios Objetivo

- ADMIN
- GERENTE
- SUPERVISOR

---

# Layout

## Tipo

```text
Stock + Kardex
```

## Estructura General

```text
┌─────────────────────────────────────────────┐
│ Header + filtros                            │
├─────────────────────────────────────────────┤
│ Filtros + [Nuevo movimiento]                │
├──────────────────────┬──────────────────────┤
│ Tabla Insumos        │ Kardex insumo sel.   │
└──────────────────────┴──────────────────────┘
```

---

# Sección 1: Resumen

Mostrar:

```text
Cantidad de insumos visibles según los filtros.
```

---

# Sección 2: Tabla Insumos

## Columnas

| Campo | Descripción |
|---------|---------|
| Insumo | Nombre PRODUCTO Tipo I |
| Unidad | UNIDAD_MEDIDA |
| Actual | Stock_Actual |
| Control de stock | CONTROLADO / SIN CONTROL |
| Acciones | Kardex / Ajustar |

Fuente:

```text
PRODUCTO (Tipo_Producto='I', Estado='A')
+ UNIDAD_MEDIDA
```

---

# Sección 3: Kardex

Columnas:

| Campo | Descripción |
|---------|---------|
| Fecha | F_Movimiento |
| Tipo | E (entrada) / S (salida) |
| Cantidad | > 0 |
| Motivo | Compra / Merma / Ajuste / Receta |
| Usuario | Responsable |
| Saldo | Resultante |

Fuente:

```text
MOVIMIENTO_INVENTARIO (ID_Producto, Tipo E/S,
Cantidad, Motivo, ID_Usuario, Fecha)
```

---

# Sección 4: Nuevo Movimiento (Modal)

Campos:

```text
Insumo* (Select solo Tipo I)
Tipo* (E/S)
Cantidad* (> 0)
Motivo* (COMPRA / MERMA / AJUSTE / CONSUMO_RECETA)
Observación
```

Efecto:

```text
INSERT MOVIMIENTO_INVENTARIO + UPDATE
PRODUCTO.Stock_Actual ± Cantidad.
Con trigger o USP transaccional.
```

Validación:

```text
Salida no deja stock negativo (rechaza o advierte
según política; recomendado rechazar).
```

---

# Reglas de Negocio (brecha §6 REGLAS)

```text
Al marcar un detalle como Listo, una transacción descuenta los insumos activos
de una receta cuyo estado sea activo o, si no existe una receta activa, el
producto vendido cuando controla stock.
Cada salida queda en MOVIMIENTO_INVENTARIO con el documento DETALLE-{id}.
```

Referencia:

```text
RECETA (recetas.md) como base del descuento.
```

---

# Seguridad

## Roles

```text
ADMIN
GERENTE
SUPERVISOR
```

## Permisos

```text
INV_VER
INV_CREAR (ajustes)
INV_KARDEX (ver kardex)
INV_EDITAR (si se separa corrección)
```

---

# APIs

## Stock

```http
GET /api/v1/inventario/stock?incluirSinControl=false
```

---

## Kardex

```http
GET /api/inventario/{idProducto}/kardex
```

---

## Ajuste

```http
POST /api/inventario/movimiento
Body: { idProducto, tipo: E|S, cantidad, motivo, observacion }
```

---

# Base de Datos

## Tablas

```text
PRODUCTO (Tipo_Producto='I', Stock_Actual,
ID_UnidadMedida, Disponible, Estado)
MOVIMIENTO_INVENTARIO (ID_Producto, Tipo E/S, Cantidad>0,
Motivo, ID_Usuario, Fecha)
RECETA (solo referencia, ver recetas.md)
UNIDAD_MEDIDA
```

---

# Auditoría

Registrar:

```text
Todo movimiento (insumo, tipo, cantidad, motivo, usuario).
```

> Crítico: sin auditoría no hay trazabilidad de mermas.

---

# Estados de Pantalla

## Loading / Sin Datos / Error

```text
Skeleton / No existen insumos / No fue posible cargar.
```

---

# Responsive

```text
Desktop tabla+kardex / Mobile tabs Stock | Kardex.
```

---

# Criterios de Aceptación

## Escenario 1

```gherkin
Given una salida mayor al stock
When intenta registrar
Then el sistema rechaza para no negativizar
```

---

## Escenario 2

```gherkin
Given un ajuste registrado
When consulta kardex
Then ve el movimiento con usuario y saldo resultante
```
