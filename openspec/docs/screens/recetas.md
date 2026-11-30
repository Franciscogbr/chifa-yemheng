# Recetas

## Información General

### Nombre

Administración de Recetas (Plato → Insumos)

### Ruta

```text
/admin/recetas
```

### Shell

```text
AdminShell
```

### Feature

```text
features/admin/recetas
```

### Roles Permitidos

```text
ADMIN
GERENTE
SUPERVISOR
```

### Permisos

```text
REC_VER (propuesto)
REC_CREAR (propuesto)
REC_EDITAR (propuesto)
```

> Si no se dan de alta, mapear a PROD_VER/CREAR/EDITAR
> con nota de desdoble (receta ≠ producto).

---

# Objetivo

Definir qué insumos y en qué cantidad lleva cada producto preparado o bebida.

Permite:

- Listar una fila por plato con todos sus insumos y cantidades.
- Crear/editar receta (plato + N insumos + cantidad).
- Reemplazar la composición completa al guardar.
- Activar/desactivar la receta completa.
- Validar que el producto vendible sea P o B y los insumos I.
- Servir de base al consumo de insumos en inventario.

No permite:

- Mover stock (ver `inventario.md`).
- Vender insumos.
- Cambiar precio del plato (ver `productos.md`).

---

# Usuarios Objetivo

- ADMIN
- GERENTE
- SUPERVISOR

---

# Layout

## Tipo

```text
Listado agrupado por producto + modal de composición
```

## Estructura General

```text
┌─────────────────────────────────────────────┐
│ Header + [Nueva receta]                     │
├─────────────────────────────────────────────┤
│ Filtros (plato, estado)                     │
├──────────────────────┬──────────────────────┤
│ Un producto por fila con todos sus insumos  │
└─────────────────────────────────────────────┘
```

---

# Lista de Recetas

Columnas:

| Campo | Descripción |
|---------|---------|
| Producto | PRODUCTO Tipo P o B |
| Insumos | Todos los insumos y cantidades de la receta |
| Estado | Activa/Inactiva |
| Acciones | Editar / Costo / Activar o desactivar |

Fuente:

```text
RECETA agrupada por ID_PRODUCTO; la paginación se realiza por plato
para que sus insumos no se separen entre páginas.
```

El estado de la receta se guarda de forma independiente al estado de cada
insumo. Activar o desactivar una receta no modifica sus relaciones; solo los
insumos activos participan en el costo y consumo. Las relaciones inactivas se
conservan como historial.

---

Ejemplo:

```text
Chaufa Especial (P)
 → Arroz cocido (I) 0.30 kg
 → Pollo (I) 0.15 kg
 → Huevo (I) 1 und

Chicha morada (B)
 → Maíz morado (I) 0.20 kg
 → Azúcar (I) 0.05 kg
```

---

# Modal Crear/Editar

## Producto vendible

Tipo:

```text
Select, PRODUCTO Tipo_Producto IN ('P', 'B'), Estado='A'
```

Validación:

```text
Una receta agrupa sus insumos por producto.
Si el producto ya tiene receta, se edita; no se crea otra lista paralela.
```

---

## Dos grillas de insumos

```text
Disponibles (izquierda)        Seleccionados (derecha)
Insumos activos                 Insumos de la receta
Nombre | Stock | Agregar        Nombre | Cantidad requerida | Quitar
```

Los insumos seleccionados se cargan con toda la composición guardada. Se
pueden añadir o quitar; solo la cantidad requerida es editable. El nombre del
insumo en la grilla derecha es de solo lectura y la unidad se hereda del insumo.
Al agregar un insumo, este desaparece de la grilla izquierda.

Las líneas inactivas se conservan para historial, pero no participan en el
costo calculado ni en la reserva o consumo de stock.

La grilla de disponibles informa el stock actual de cada insumo y su unidad;
esa cifra es informativa. La cantidad que requiere la receta se ingresa en la
grilla de seleccionados, junto con la unidad del insumo.

Validaciones:

```text
Insumo ≠ plato.
Sin duplicados en la misma receta.
Cantidad > 0, máximo tres decimales y rango compatible con RECETA.CANTIDAD.
```

---

# Acciones Disponibles

## Crear / Editar / Desactivar

```text
Guardar reemplaza la composición completa en una única transacción.
Los insumos retirados quedan inactivos; los seleccionados quedan activos.
Desactivar = lógico, nunca DELETE.
```

---

# Reglas de Negocio

## BR-EST-010

```text
Una RECETA vincula un producto vendible preparado (Tipo_Producto='P' o 'B')
con uno o más insumos (Tipo_Producto='I') y la cantidad requerida.
(FK a PRODUCTO ×2, UQ producto + insumo)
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
REC_VER
REC_CREAR
REC_EDITAR
```

---

# APIs

## Listar

```http
GET /api/v1/inventario/recetas?texto=chaufa
```

La respuesta lista una receta agrupada por producto e incluye todos sus insumos.

---

## Detalle

```http
GET /api/v1/inventario/recetas?productoId={idProducto}
```

---

## Guardar

```http
POST /api/v1/inventario/recetas
Body: { productoId, insumos: [{ insumoId, cantidad }] }

PUT /api/v1/inventario/recetas/{idProducto}
Body: { insumos: [{ insumoId, cantidad }] }
```

---

## Estado

```http
PATCH /api/v1/inventario/recetas/{idProducto}
Body: { estado: "A" | "I" }
```

---

# Base de Datos

## Tablas

```text
RECETA (ID_ProductoPlato → PRODUCTO P/B,
ID_ProductoInsumo → PRODUCTO I,
Cantidad > 0,
Estado A/I, UQ(ID_ProductoPlato, ID_ProductoInsumo))
PRODUCTO (productos vendibles P/B e insumos I)
UNIDAD_MEDIDA (catálogo desplegable)
```

El reemplazo de composición usa `fn_reemplazar_receta_completa`, con
permisos de ejecución limitados a `service_role`.

Checks:

```text
CK_RECETA_CANTIDAD (Cantidad > 0)
CK_RECETA_DISTINTO (plato ≠ insumo)
UQ plato+insumo
```

---

# Consumo de Stock al Preparar

```text
Al marcar un detalle como Listo, una receta activa descuenta sus insumos
según cantidad requerida × cantidad pedida y registra cada salida en Kardex.
Si no hay receta y el producto controla stock, descuenta directamente el
producto vendido (por ejemplo, una botella). Si no controla stock, no modifica
existencias. El stock y el estado Listo se actualizan en una sola transacción;
si el stock es insuficiente, ambos cambios se cancelan.
```

---

# Auditoría

Registrar:

```text
Crear/editar/desactivar receta (plato, líneas, usuario).
```

---

# Estados de Pantalla

## Loading / Sin Datos / Error

```text
Skeleton / No existen recetas / No fue posible cargar.
```

Caso:

```text
Plato P sin receta → badge "Sin receta" + [Crear].
```

---

# Responsive

```text
Desktop maestro-detalle / Mobile tabs Plato | Insumos.
```

---

# Criterios de Aceptación

## Escenario 1

```gherkin
Given un producto P o B y dos insumos I
When crea la receta con cantidades > 0
Then queda activa y visible en lista
```

---

## Escenario 2

```gherkin
Given una receta existente
When intenta usar un insumo Tipo P
Then el sistema rechaza (BR-EST-010)
```

---

## Escenario 3

```gherkin
Given una receta con insumo duplicado
When guarda
Then rechaza por UQ
```
