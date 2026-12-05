# Parámetros

## Acceso

- Nombre en el menú lateral: **Parámetros**.
- Ruta actual: `/admin/parametros-delivery`.
- Disponible para el rol administrador.

## Configuración

La pantalla reúne la ubicación y dirección del local, la administración de delivery y el radio para pedidos QR. El mapa de ubicación está limitado a los límites geográficos de Perú.

- **Ubicación del local:** permite buscar la dirección, fijar las coordenadas en el mapa o usar la ubicación del dispositivo. La dirección, latitud y longitud se guardan desde **Guardar ubicación**.
- **Administrar delivery:** el modal **Abrir administración** contiene el radio máximo global de cobertura en kilómetros, separado de las tarifas por distrito, y permite filtrar, buscar y editar las tarifas. El radio global se guarda con **Guardar cobertura**; vacío o 0 significa sin límite. La tabla muestra 10 distritos por página.
- **Filtros geográficos:** al detectar o seleccionar la ubicación del local, se preseleccionan departamento, provincia y distrito cuando se reconocen en los datos maestros. Si no se pueden reconocer, los filtros pueden elegirse manualmente.
- **Radio para pedidos QR:** al seleccionar esta opción se resalta y el mapa actualiza el círculo al radio QR del local. Su modal se abre con **Configurar radio**; admite valores enteros de 1 a 5000 metros y usa 40 metros como valor predeterminado.

La cobertura global de delivery, las tarifas por distrito y el radio QR son configuraciones independientes. Se conservan las API y la configuración persistente existente para todas.
