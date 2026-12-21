---
paths:
  - "e2e/**"
  - "playwright*.config.ts"
---
# Pruebas e2e

- Localiza por rol y nombre accesible, no por clases CSS. Sin esperas fijas.
- Cada spec crea sus propios datos: se reparten entre máquinas y no hay orden garantizado.
- No dependas de la hora ni de la zona de la máquina: también se ejecutan con Asia/Tokyo.
- La API es la de main. Si el cambio depende de una rama de la API, lanza `e2e.yml` con `api_ref`.
- No amplíes `allowed-skips.json` ni `flaky-tests.json` para poner la CI en verde.
