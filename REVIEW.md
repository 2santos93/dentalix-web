# Qué revisar en este repo

Señala solo problemas con un caso concreto que falle. El formato y lo que ya comprueban lint, tipos y `src/architecture/` no hace falta comentarlo.

## Bloquea la fusión
- Datos de pacientes en URL, almacenamiento del navegador, logs o cachés compartidas entre clínicas.
- Acciones visibles para un rol que la API rechaza, o al revés.
- Importes sin moneda, mal redondeados o calculados en la web cuando ya los da la API.
- Pérdida de lo que el usuario ha escrito tras un error, un doble envío o una navegación.

## Importante
- Falta el estado de carga, vacío o error, o el error no dice qué hacer.
- No se puede usar con teclado, o falta el nombre accesible.
- Fechas en la zona del navegador en vez de la de la sede.
- Supuestos de un país concreto.
- Efectos o peticiones en cliente que podrían resolverse en el servidor.
- Comportamiento nuevo sin una prueba que falle al quitarlo.
