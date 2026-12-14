import { defineConfig, devices, type Project } from '@playwright/test';
import { E2E_BROWSER_LOCALE } from './e2e/support/regional';
import { WEB_PORT } from './e2e/support/urls';
import { SEDE_TODAY_TZ } from './e2e/support/clock';
import { FLAKY_RETRIES, loadFlakyList, withFlakyRetries } from './e2e/support/flaky-tests';

// DX-449: la zona «de hoy» se elige una vez, en el proceso principal; los
// workers la heredan por el entorno y todos los specs usan la misma.
process.env.E2E_SEDE_TODAY_TZ ??= SEDE_TODAY_TZ;

/**
 * Suite e2e de la web contra la API y la base reales.
 *
 * La API (y su base) NO las arranca este config: deben estar levantadas antes
 * (`cd ../dentalix-api && npm run start:dev`, Postgres en :5442), o se usa
 * `scripts/e2e-ci.sh`, que hace la misma secuencia que la CI (DX-070).
 *
 * La web, según `E2E_WEB_SERVER`:
 * - sin definir (local): `next dev` en WEB_PORT, reutilizando uno ya abierto;
 * - `start`: `next start` (requiere un `next build` previo);
 * - `none`: ya está arrancada (lo que hace `scripts/e2e-ci.sh`).
 */
const isCI = !!process.env.CI;
const jsonReport: ['json', { outputFile: string }] = ['json', { outputFile: 'playwright-results.json' }];
const webServerMode = process.env.E2E_WEB_SERVER ?? 'dev';
const webServerCommand: Record<string, string> = {
  dev: `npx next dev -p ${WEB_PORT}`,
  start: `npx next start -p ${WEB_PORT}`,
};
if (webServerMode !== 'none' && !webServerCommand[webServerMode]) {
  throw new Error(`E2E_WEB_SERVER="${webServerMode}" no es válido: usa dev, start o none.`);
}

// Chromium ya instalado en el sistema (p. ej. cuando no se puede descargar el
// de Playwright): PLAYWRIGHT_CHROMIUM_EXECUTABLE=/ruta/a/chrome.
const chromiumLaunchOptions = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
  : {};
// DX-419 (TST-051): solo los tests de e2e/flaky-tests.json (vigentes) se
// reintentan, una vez y solo en la CI; ver e2e/support/flaky-tests.ts. Una
// entrada caducada o mal formada no se reintenta (y pone rojo `jest --ci`).
const flaky = loadFlakyList(__dirname);
for (const problem of flaky.problems) console.warn(`[DX-419] e2e/flaky-tests.json: ${problem}`);

/** El único spec del proyecto `touch` (DX-485). */
const TOUCH_SPEC = /touch-targets\.spec\.ts$/;

/**
 * DX-336 (G6.2): con `E2E_OTHER_ZONE=1` la config expone SOLO el proyecto
 * `otra-zona`: el NAVEGADOR en Asia/Tokio con locale `ja-JP`, mientras las
 * sedes de la suite siguen en Caracas (`SEDE_TZ`, `E2E_REGION`). La UI tiene
 * que pintar horas, días y formatos de la SEDE, nunca los del navegador; un
 * spec o un componente que calcule con la zona o el idioma del navegador se
 * pone rojo aquí. Corre en su workflow (.github/workflows/e2e-otra-zona.yml:
 * nocturno, a mano y en los PR que tocan esta config o el reloj de los
 * specs), NO en la E2E de cada PR (tope de tiempo de los shards; DX-457,
 * DX-485). `E2E_SEDE_TODAY_TZ` y los helpers de e2e/support/clock.ts no
 * cambian: la zona de las sedes sale de ellos, no del navegador.
 */
const otherZone = process.env.E2E_OTHER_ZONE === '1';
const OTHER_ZONE_TIMEZONE = 'Asia/Tokyo';
const OTHER_ZONE_LOCALE = 'ja-JP';
/**
 * Subconjunto del proyecto `otra-zona` (lista explícita). Un spec que fija su
 * propio `timezoneId` con `test.use` (agenda-sede-clock, cash-sede-format y el
 * bloque de zona de payment-receipt) conserva esa zona; el locale `ja-JP` sí
 * le llega.
 */
const OTHER_ZONE_SPECS: RegExp[] = [
  // Agenda: alta de cita y cambio de estado; reloj y rótulos de la sede.
  /(^|\/)agenda\.spec\.ts$/,
  /(^|\/)agenda-sede-clock\.spec\.ts$/,
  // Caja: formato de la sede en caja y recibos; cobro de madrugada.
  /(^|\/)cash-sede-format\.spec\.ts$/,
  /(^|\/)cash-night-payment\.spec\.ts$/,
  // Receta: emisión y PDF.
  /(^|\/)prescriptions\.spec\.ts$/,
  // Recibo: recibo de pago y recibo no fiscal.
  /(^|\/)payment-receipt\.spec\.ts$/,
  /(^|\/)receipt-non-fiscal\.spec\.ts$/,
];

/** DX-336: el único proyecto con `E2E_OTHER_ZONE=1`. */
const otherZoneProjects: Project[] = [
  {
    name: 'otra-zona',
    testMatch: OTHER_ZONE_SPECS,
    use: {
      ...devices['Desktop Chrome'],
      timezoneId: OTHER_ZONE_TIMEZONE,
      locale: OTHER_ZONE_LOCALE,
      launchOptions: chromiumLaunchOptions,
    },
  },
];

export default defineConfig({
  testDir: './e2e',
  // DX-337: rojo si la suite deja sedes o personal de más en la clínica demo.
  globalTeardown: './e2e/support/global-teardown.ts',
  fullyParallel: false,
  forbidOnly: isCI,
  // DX-419: sin reintentos. Los tests de e2e/flaky-tests.json van en los
  // proyectos `*-reintento` (abajo), con un reintento solo en la CI; el
  // reporter los marca «flaky» y scripts/check-e2e-skips.mjs los nombra.
  retries: 0,
  workers: 1,
  // DX-252: en CI (y con E2E_REPORT_JSON, que pone scripts/e2e-ci.sh) también
  // el informe JSON, que lee scripts/check-e2e-skips.mjs para poner la E2E en
  // rojo si se salta un test fuera de e2e/allowed-skips.json.
  reporter: isCI
    ? [['github'], ['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], jsonReport]
    : process.env.E2E_REPORT_JSON
      ? [['list'], jsonReport]
      : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // La zona de la sede, no la del runner (en GitHub, UTC): así las fechas y
    // horas que pinta la UI no dependen de la máquina.
    timezoneId: 'America/Caracas',
    // Idioma sin región: la suite no recibe ninguna sugerencia de país (DX-312
    // P1). Ni `en-US` (del runner) ni otro con región, que sugeriría su país.
    locale: E2E_BROWSER_LOCALE,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: withFlakyRetries(otherZone ? otherZoneProjects : [
    {
      name: 'chromium',
      // DX-485: el spec táctil corre solo en su proyecto (abajo), no dos veces.
      testIgnore: TOUCH_SPEC,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: chromiumLaunchOptions,
      },
    },
    {
      // DX-485 (FE-098): un teléfono con dedo (`hasTouch` + `isMobile`, que
      // activan `pointer: coarse`) a 390 px. SOLO el spec de objetivos
      // táctiles: la suite entera no se repite aquí (duplicaría el tiempo de
      // cada shard de la E2E de CI, que tiene 35 min de tope; OPS-053, DX-457).
      name: 'touch',
      testMatch: TOUCH_SPEC,
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        launchOptions: chromiumLaunchOptions,
      },
    },
  ], flaky.active, { retries: isCI ? FLAKY_RETRIES : 0 }),
  webServer:
    webServerMode === 'none'
      ? undefined
      : {
          // Puerto configurable (ver e2e/support/urls.ts); por defecto el de `npm run dev`.
          command: webServerCommand[webServerMode],
          url: `http://localhost:${WEB_PORT}`,
          reuseExistingServer: !isCI,
          timeout: 120_000,
        },
});
