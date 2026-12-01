import { test, expect, type APIRequestContext, type Page } from './support/test';
import { randomUUID } from 'node:crypto';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { expectNoHorizontalScroll } from './support/layout';
import { E2E_REGION } from './support/regional';
import { regionalFormat } from '../src/lib/format/regional-format';
import { moneyWithCode } from '../src/lib/format/sede-number';
import { API_URL } from './support/urls';
import { fillDate } from './support/dates';

/**
 * e2e (DX-375): el aviso «sin tasa». Una clínica nueva por corrida, en tasa
 * MANUAL y sin ninguna tasa registrada; un plan en USD con un abono de hoy en
 * la moneda de la sede, que la API guarda «sin tasa».
 *
 *  1. ADMIN, plan de tratamiento: el aviso «1 abono sin tasa» va junto a las
 *     cifras, el abono lleva «Sin tasa» y el enlace lleva a Ajustes › Tasa de
 *     cambio, donde la tasa se registra y queda corregible (nadie la usó).
 *  2. RECEPCIÓN, estado de cuenta: el aviso, una sola vez arriba, sin enlace
 *     y diciendo que lo pida a un administrador; «Ver por ítem» solo remite a
 *     él (DX-472-bis).
 *  3. DX-386: otra clínica, con la fuente AUTOMÁTICA, que cobra en EUR (ver `AUTO_REGION`) y sin tasa del proveedor
 *     (la suite no tiene clave): el aviso del ADMIN no invita a registrar una
 *     tasa manual; dice que la del proveedor aún no está y explica pasar a
 *     manual. El importe del abono va con el código ISO de la sede.
 *  A 1440 y 390 px (sin desplazamiento lateral) y axe en claro y oscuro.
 */
const rawSuffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
// La sede cobra en VES: USD es la moneda base del proveedor y no admite tasa manual.
const REGION = { ...E2E_REGION, currency: 'VES' };
const LOCAL = REGION.currency;
const VIEWPORTS = [
  { name: 'escritorio', width: 1440, height: 900 },
  { name: 'móvil', width: 390, height: 844 },
] as const;

let origin: string;
let adminEmail: string;
let receptionEmail: string;
let patientId: string;
let autoOrigin: string;
let autoAdminEmail: string;
let autoPatientId: string;
/**
 * La clínica con la fuente AUTOMÁTICA cobra en EUR, no en VES.
 *
 * `exchange_rate_snapshots`, la caché del proveedor, es GLOBAL: no va por
 * clínica. `cash-change` y `payment-other-currency` siembran en ella la tasa
 * VES de hoy. Si este spec corría después de ellos en el mismo shard, el abono
 * en VES de la clínica automática encontraba esa tasa y quedaba congelado
 * (FROZEN) en vez de «sin tasa».
 *
 * Ningún spec siembra EUR (`git grep exchange_rate_snapshots e2e`). Un spec que
 * siembre en esa caché debe usar otra moneda o avisar aquí. No se borran filas
 * globales: otros specs corren en paralelo contra la misma base.
 */
const AUTO_REGION = { ...E2E_REGION, currency: 'EUR' };
/** DX-386: el abono con el formato de la sede y el código ISO («VES 200.000,00»). */
const PAYMENT_TEXT = moneyWithCode(200000, LOCAL, regionalFormat(REGION));
/** Lo mismo en la clínica automática («EUR 200.000,00»). */
const AUTO_PAYMENT_TEXT = moneyWithCode(200000, AUTO_REGION.currency, regionalFormat(AUTO_REGION));

/** Hoy en la zona de la sede de e2e. */
function sedeToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: E2E_REGION.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** El día anterior a `sedeToday()`: sin abonos en la clínica de este spec. */
function sedeYesterday(): string {
  const day = new Date(`${sedeToday()}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

async function put(request: APIRequestContext, session: ApiSession, path: string, data: object): Promise<void> {
  const res = await request.put(`${API_URL}${path}`, { headers: session.headers, data });
  expect(res.ok(), `PUT ${path} falló: ${await res.text()}`).toBeTruthy();
}

async function patch(request: APIRequestContext, session: ApiSession, path: string, data: object): Promise<void> {
  const res = await request.patch(`${API_URL}${path}`, { headers: session.headers, data });
  expect(res.ok(), `PATCH ${path} falló: ${await res.text()}`).toBeTruthy();
}

/** Un paciente con un plan en USD y un abono de hoy en la moneda de la sede, que la API guarda «sin tasa». */
async function seedPlanWithoutRate(
  request: APIRequestContext,
  admin: ApiSession,
  suffix: string,
  currency: string = LOCAL,
): Promise<string> {
  const patient = await apiPost<{ id: string }>(request, admin, '/patients', {
    firstName: 'Ana',
    lastName: `SinTasa${suffix.slice(0, 6)}`,
    docType: 'NATIONAL_ID',
    docNumber: `ST${suffix}`.slice(0, 20),
    sex: 'F',
  });
  // DX-513-bis: el catálogo en la moneda del plan (USD), fijado por la
  // clínica. Así el ítem se da de alta sin tasa (su referencia está en la
  // moneda del plan) con el mismo precio de siempre, y lo único «sin tasa» es
  // lo que este spec prueba: el abono de hoy en la moneda de la sede.
  await patch(request, admin, '/clinic/settings', { catalogCurrency: 'USD' });
  const catalog = await apiPost<{ id: string }>(request, admin, '/catalog/items', {
    code: `st-${suffix}`,
    kind: 'PROCEDURE',
    labelEs: `Corona-${suffix}`,
    color: '#3366CC',
    defaultPrice: 1000,
  });
  const plan = await apiPost<{ id: string }>(request, admin, `/patients/${patient.id}/treatment-plans`, {
    currency: 'USD',
  });
  const item = await apiPost<{ id: string }>(request, admin, `/treatment-plans/${plan.id}/items`, {
    toothNumber: '11',
    catalogItemId: catalog.id,
  });
  await patch(request, admin, `/treatment-plans/${plan.id}/items/${item.id}`, { status: 'ACCEPTED' });
  const payment = await apiPost<{ exchangeRateStatus: string }>(
    request,
    admin,
    `/treatment-plans/${plan.id}/payments`,
    { amount: 200000, currency, paidAt: sedeToday(), method: 'CASH' },
  );
  expect(payment.exchangeRateStatus, 'el abono debía quedar «sin tasa»').toBe('MISSING');
  return patient.id;
}

test.beforeAll(async ({ playwright }) => {
  const suffix = `${rawSuffix.slice(0, 10)}${randomUUID().slice(0, 6)}`;
  adminEmail = `admin.sintasa.${suffix}@example.com`;
  receptionEmail = `recepcion.sintasa.${suffix}@example.com`;
  autoAdminEmail = `admin.sintasa.auto.${suffix}@example.com`;
  const request = await playwright.request.newContext();
  try {
    const admin = await registerClinicViaApi(request, {
      subdomain: `sintasa-${suffix}`,
      clinicName: `Clinica Sin Tasa ${suffix}`,
      fullName: 'Dra Tasa',
      email: adminEmail,
      password,
      location: REGION,
    });
    origin = admin.origin;
    await addStaffViaApi(request, admin, {
      fullName: 'Recepción Tasa',
      email: receptionEmail,
      role: 'RECEPTION',
      password,
    });
    // Tasa manual desde hoy y ninguna registrada: el abono de hoy en la moneda
    // de la sede no tiene tasa.
    await put(request, admin, '/exchange/settings', { source: 'MANUAL' });
    patientId = await seedPlanWithoutRate(request, admin, suffix);

    // DX-386: la fuente con la que empieza toda clínica (automática); sin
    // clave del proveedor en la suite, el día queda sin tasa.
    const autoAdmin = await registerClinicViaApi(request, {
      subdomain: `sintasa-auto-${suffix}`,
      clinicName: `Clinica Sin Tasa Auto ${suffix}`,
      fullName: 'Dra Auto',
      email: autoAdminEmail,
      password,
      location: AUTO_REGION,
    });
    autoOrigin = autoAdmin.origin;
    autoPatientId = await seedPlanWithoutRate(request, autoAdmin, `a${suffix}`, AUTO_REGION.currency);
  } finally {
    await request.dispose();
  }
});

async function openPlanTab(page: Page, at = origin, patient = patientId) {
  await page.goto(`${at}/patients/${patient}?tab=treatment-plans`);
  const panel = page.locator('#tabpanel-treatment-plans');
  await expect(panel.getByText('1 abono sin tasa')).toBeVisible({ timeout: 15_000 });
  return panel;
}

for (const viewport of VIEWPORTS) {
  test(`ADMIN: el saldo del plan avisa «sin tasa» y enlaza a Ajustes › Tasa de cambio (${viewport.name})`, async ({
    page,
  }) => {
    // DX-394: ningún aviso de hidratación ni de anidación del DOM en la consola.
    const domWarnings: string[] = [];
    page.on('console', (msg) => {
      if (/hydrat|validateDOMNesting|cannot (be a descendant|contain)|In HTML, /i.test(msg.text())) {
        domWarnings.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      if (/hydrat/i.test(err.message)) domWarnings.push(err.message);
    });
    await page.setViewportSize(viewport);
    await loginAs(page, origin, adminEmail, password);
    const panel = await openPlanTab(page);
    const notice = panel.getByRole('status').filter({ hasText: '1 abono sin tasa' });
    await expect(notice).toContainText('El saldo todavía no los cuenta');
    await expectNoHorizontalScroll(page);
    const violations = await axeInBothThemes(page, notice);
    expect(violations.light).toEqual([]);
    expect(violations.dark).toEqual([]);

    // El abono lleva «Sin tasa» en la lista de abonos.
    const fold = panel.getByRole('button', { name: /^Abonos registrados/ });
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    await expect(panel.getByText(/^Sin tasa/).locator('visible=true').first()).toBeVisible();
    // DX-386: el importe del abono con el código ISO y el formato de la sede, sin símbolo.
    await expect(panel.getByText(PAYMENT_TEXT).locator('visible=true').first()).toBeVisible();
    // DX-394: ninguna cifra de la pestaña Plan lleva el símbolo «US$».
    expect(await panel.innerText()).not.toContain('US$');

    // DX-394: «Registrar abono» con botones del pie y «Cerrar» de al menos 44 px.
    await panel.getByRole('button', { name: 'Registrar abono' }).first().click();
    const modal = page.getByRole('dialog', { name: 'Registrar abono' });
    await expect(modal).toBeVisible();
    // Tras la animación de apertura (escala .98 → 1) el sondeo ve la medida final. A 1440 la X es de 24 px por
    // diseño: solo se mide a 390 (DX-395); los botones del pie, siempre.
    const targets = [
      modal.getByRole('button', { name: 'Cancelar' }),
      modal.getByRole('button', { name: 'Registrar abono' }),
      ...(viewport.width === 390 ? [modal.getByRole('button', { name: 'Cerrar' })] : []),
    ];
    const minHeight = viewport.width === 390 ? 44 : 32;
    for (const target of targets) {
      await expect.poll(async () => (await target.boundingBox())?.height ?? 0, { message: 'alto del botón' }).toBeGreaterThanOrEqual(minHeight);
      if (viewport.width === 390) {
        await expect.poll(async () => (await target.boundingBox())?.width ?? 0, { message: 'ancho del botón' }).toBeGreaterThanOrEqual(44);
      }
    }
    await modal.getByRole('button', { name: 'Cerrar' }).click();
    await expect(modal).toHaveCount(0);
    expect(domWarnings, 'avisos de hidratación/anidación').toEqual([]);

    await notice.getByRole('link', { name: 'Registrar la tasa en Ajustes › Tasa de cambio' }).click();
    await expect(page).toHaveURL(/\/settings\/tasa-de-cambio$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tasa de cambio' })).toBeVisible();
  });
}

test('ADMIN: la tasa registrada desde el aviso se puede corregir mientras ningún abono la use', async ({ page }) => {
  await loginAs(page, origin, adminEmail, password);
  await page.goto(`${origin}/settings/tasa-de-cambio`);
  await page.getByRole('button', { name: 'Registrar tasa' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Registrar tasa' });
  // DX-531: la tasa de ayer, no la de hoy. Registrar la de hoy adelanta el
  // barrido (DX-402), que la congela en el abono «sin tasa» de hoy; si llega
  // antes de «Corregir», la tasa ya está en uso y no se puede cambiar.
  await fillDate(dialog, 'Fecha', sedeYesterday());
  const currency = dialog.getByLabel('Moneda');
  await expect(currency.locator(`option[value="${LOCAL}"]`)).toHaveCount(1, { timeout: 15_000 });
  await currency.selectOption(LOCAL);
  await dialog.getByLabel(/^Tasa por 1 /).fill('4000');
  await dialog.getByRole('button', { name: 'Registrar tasa' }).click();
  await expect(dialog).toBeHidden();

  const table = page.getByRole('table', { name: 'Tasas manuales' });
  await table.getByRole('button', { name: new RegExp(`^Acciones de ${LOCAL} del `) }).click();
  await page.getByRole('menuitem', { name: 'Corregir' }).click();
  const correct = page.getByRole('dialog', { name: new RegExp(`^Corregir la tasa de ${LOCAL} del `) });
  await correct.getByLabel(/^Tasa por 1 /).fill('4100');
  await correct.getByRole('button', { name: 'Guardar tasa' }).click();
  await expect(correct).toBeHidden();
  await expect(page.getByText(`Tasa de ${LOCAL} corregida.`)).toBeVisible();
});

test('RECEPCIÓN: el estado de cuenta avisa «sin tasa» una vez, sin enlace, y «Ver por ítem» remite a ese aviso', async ({
  page,
}) => {
  await page.setViewportSize(VIEWPORTS[1]);
  await loginAs(page, origin, receptionEmail, password);
  await page.goto(`${origin}/patients/${patientId}?tab=account-statement`);
  const statement = page.locator('#tabpanel-account-statement');
  // DX-472 (A1) puso el aviso arriba del estado de cuenta. DX-472-bis: es el
  // único (DESIGN.md › Callout: lo que hay que saber en ESTA pantalla, una
  // vez); repetirlo en el detalle era ruido para recepción.
  const notice = statement.getByRole('status').filter({ hasText: '1 abono sin tasa' });
  await expect(notice).toHaveCount(1, { timeout: 15_000 });
  await expect(notice).toContainText('pide a un administrador que revise la tasa de cambio de ese día');
  await expect(notice.getByRole('link')).toHaveCount(0);

  const toggle = statement.getByRole('button', { name: /^Ver por ítem/ });
  await toggle.click();
  const detail = statement.locator(`#${await toggle.getAttribute('aria-controls')}`);
  // El detalle explica por qué lo cobrado no llega a lo abonado y remite al aviso.
  const line = detail.getByText('1 abono sin tasa todavía no cuenta aquí: el aviso de arriba dice cuál es y qué hacer.');
  await expect(line).toBeVisible({ timeout: 15_000 });
  await expect(detail.getByRole('status').filter({ hasText: '1 abono sin tasa' })).toHaveCount(0);
  await expect(notice).toHaveCount(1);
  await expectNoHorizontalScroll(page);
});

for (const viewport of VIEWPORTS) {
  test(`ADMIN con fuente automática: el aviso dice que la tasa del proveedor aún no está y explica pasar a manual (${viewport.name})`, async ({
    page,
  }) => {
    // Solo cuentan los errores por leer la fuente (403 de /exchange/settings).
    // Un plan sin plan de pagos ya no da 404 (DX-123: 200 con null).
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      errors.push(`${msg.text()} ${msg.location().url}`);
    });
    page.on('response', (res) => {
      if (res.url().includes('/exchange/settings') && res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
    });
    await page.setViewportSize(viewport);
    await loginAs(page, autoOrigin, autoAdminEmail, password);
    const panel = await openPlanTab(page, autoOrigin, autoPatientId);
    const notice = panel.getByRole('status').filter({ hasText: '1 abono sin tasa' });
    await expect(notice).toContainText('La tasa del proveedor aún no está disponible; reintentamos solos', {
      timeout: 15_000,
    });
    await expect(notice).toContainText(AUTO_PAYMENT_TEXT);
    await expect(notice.getByRole('link', { name: 'Registrar la tasa en Ajustes › Tasa de cambio' })).toHaveCount(0);
    const toManual = notice.getByRole('link', { name: 'Pasar a tasa manual en Ajustes › Tasa de cambio' });
    await expect(toManual).toBeVisible();
    await expect(notice).toContainText('servirá de respaldo a estos abonos si el proveedor no la da');
    await expectNoHorizontalScroll(page);
    const violations = await axeInBothThemes(page, notice);
    expect(violations.light).toEqual([]);
    expect(violations.dark).toEqual([]);
    // Ningún 403 ni otro error en la consola por leer la fuente.
    expect(errors).toEqual([]);

    await toManual.click();
    await expect(page).toHaveURL(/\/settings\/tasa-de-cambio$/);
    await expect(page.getByTestId('exchange-rate-source')).toHaveText('Automática');
  });
}
