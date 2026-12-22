@AGENTS.md

# dentalix-web

Next.js 16, React 19. Interfaz, commits y PR en español.
Si esto y el código discrepan, manda el código: corrige este fichero.

## Comandos
- `scripts/check.sh`: tipos, lint, guardas y tests de lo cambiado. El hook Stop lo ejecuta.
- `npx jest <ruta>`: tests de un fichero.
- Playwright necesita la API en marcha; la CI lo ejecuta contra la API de main.

## Código
- `src/lib/api/schema.d.ts` se genera desde la API: nunca lo edites a mano.
- No hay Prettier: no reformatees ficheros existentes, respeta su estilo.
- `src/architecture/` son guardas ejecutables. Si una falla, corrige el código; no añadas excepciones para que pase.
- Nada específico de un país. Ejemplos: Venezuela y USD.
- Interfaz: el producto está en `PRODUCT.md` y el diseño en `DESIGN.md`. Son largos: lee solo las secciones que necesites y solo si tocas UI.
