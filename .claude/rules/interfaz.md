---
paths:
  - "src/app/**/*.tsx"
  - "src/components/**/*.tsx"
  - "src/**/*.css"
---
# Interfaz

- Busca en `DESIGN.md` la sección que afecta a tu cambio antes de escribir UI, y reutiliza los componentes que ya existen.
- Usa los tokens del sistema; nada de colores ni medidas sueltas. Comprueba claro y oscuro, y anchos de 390 y 1440 px.
- Errores: usa los componentes de `src/components/errors`; no inventes otro patrón.
- Todo se puede usar con teclado y tiene nombre accesible.
- La ficha del paciente (`/patients/[id]`) tiene un presupuesto de tamaño en CI: pestañas y diálogos nuevos se cargan bajo demanda (`patient-lazy-tabs.tsx`, `dynamic`).
- Si cambian los roles de una ruta: actualiza el menú y `src/lib/auth/route-access.snapshot.json`.
- Fechas en la zona de la sede y dinero con su moneda.
