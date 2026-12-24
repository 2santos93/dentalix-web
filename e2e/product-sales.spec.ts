import { test, expect, type Page } from './support/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { apiPost, registerClinicViaApi } from './support/api';
import { loginAs } from './support/auth';
import { axeViolations } from './support/axe';
import { E2E_DATABASE_URL } from './support/db';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { E2E_REGION } from './support/regional';

/**
 * e2e (DX-579): vender productos en el mostrador.
 *
 *  1. La administración pone un artículo a la venta con su precio.
 *  2. En la Caja, el lector añade 2 cepillos (código + Intro, dos veces): 6
 *     USD, recibo con lo vendido, sin paciente, y 2 existencias menos.
 *  3. Anularla devuelve las existencias.
 *  4. Desde la ficha, cobrada en bolívares: el importe sale solo de la tasa y
 *     la deuda del paciente no cambia.
 *  5. Rentabilidad: la venta va en «Productos», no en lo cobrado.
 */
const rawSuffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
const suffix = `${rawSuffix.slice(0, 10)}${randomUUID().slice(0, 6)}`;
const CODE = '7591234567890';

let origin: string;
let adminEmail: string;
let patientId: string;
let itemId: string;

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: E2E_REGION.timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

function sql(statement: string, vars: Record<string, string> = {}): string {
  if (!E2E_DATABASE_URL) throw new Error('E2E_DATABASE_URL no definido');
  const flags = Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]);
  return execFileSync('psql', [E2E_DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-At', ...flags], {
    input: statement,
  })
    .toString()
    .trim();
}
const stock = () => Number(sql(`SELECT stock FROM inventory_items WHERE id = :'id';`, { id: itemId }));

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }) => {
  sql(
    `INSERT INTO exchange_rate_snapshots (id, date, currency, rate)
     VALUES (gen_random_uuid(), :'day', 'VES', 36.5)
     ON CONFLICT (date, currency) DO UPDATE SET rate = EXCLUDED.rate;`,
    { day: TODAY },
  );
  adminEmail = `admin.ventas.${suffix}@example.com`;
  const request = await playwright.request.newContext();
  try {
    const admin = await registerClinicViaApi(request, {
      subdomain: `ventas-${suffix}`,
      clinicName: `Clinica Ventas ${suffix}`,
      fullName: 'Dra Ventas',
      email: adminEmail,
      password,
    });
    origin = admin.origin;
    const patient = await apiPost<{ id: string }>(request, admin, '/patients', {
      firstName: 'Elena',
      lastName: `Compra${suffix.slice(0, 6)}`,
      docType: 'NATIONAL_ID',
      docNumber: `VE${suffix}`.slice(0, 20),
      sex: 'F',
    });
    patientId = patient.id;
    // Un procedimiento con precio: fija la moneda del catálogo (USD).
    await apiPost(request, admin, '/catalog/items', {
      code: `ve-${suffix}`,
      kind: 'PROCEDURE',
      labelEs: `Limpieza-${suffix}`,
      color: '#3366CC',
      defaultPrice: 50,
    });
    const item = await apiPost<{ id: string }>(request, admin, '/inventory/items', {
      name: 'Cepillo dental',
      sku: CODE,
      unit: 'unidad',
      minStock: 1,
    });
    itemId = item.id;
    await apiPost(request, admin, `/inventory/items/${item.id}/movements`, { type: 'IN', quantity: 10 });
  } finally {
    await request.dispose();
  }
  sql(`UPDATE tenants SET "catalogCurrency" = 'USD' WHERE subdomain = :'s';`, { s: `ventas-${suffix}` });
});

test.beforeEach(async ({ page }) => {
  await loginAs(page, origin, adminEmail, password);
});

async function openSaleFromCash(page: Page) {
  await page.goto(`${origin}/caja`);
  await page.getByRole('button', { name: 'Vender producto' }).click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog', { name: 'Vender producto' });
  await expect(dialog.getByRole('button', { name: /^Añadir Cepillo dental/ })).toBeVisible({ timeout: 15_000 });
  return dialog;
}

test('la administración pone un artículo a la venta con su precio', async ({ page }) => {
  await page.goto(`${origin}/inventory/${itemId}`);
  await page.getByRole('button', { name: 'Editar' }).first().click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('switch', { name: 'Se vende en el mostrador' }).click({ timeout: 15_000 });
  await dialog.getByLabel('Precio de venta por unidad (USD)').fill('3');
  expect(await axeViolations(page, dialog)).toEqual([]);
  await shot(page, 'dx579-articulo', 1440);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText('Precio de venta', { exact: true })).toBeVisible();
});

for (const viewport of [
  { name: 'escritorio', width: 1440, height: 900, scheme: 'light' },
  { name: 'móvil', width: 390, height: 844, scheme: 'dark' },
] as const) {
  test(`caja, con el lector: 2 cepillos a 3 USD sin paciente, y anular (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: viewport.scheme });
    const before = stock();
    const dialog = await openSaleFromCash(page);
    const scanner = dialog.getByLabel('Añadir producto');
    await scanner.fill(CODE);
    await scanner.press('Enter');
    await expect(dialog.getByLabel('Cantidad de Cepillo dental')).toHaveValue('1');
    await expect(scanner).toHaveValue('');
    await scanner.fill(CODE);
    await scanner.press('Enter');
    await expect(dialog.getByLabel('Cantidad de Cepillo dental')).toHaveValue('2');
    await expect(dialog.getByTestId('sale-total')).toContainText('6,00');
    await dialog.getByLabel('Medio de pago').selectOption({ label: 'Efectivo' });
    await expectNoHorizontalScroll(page);
    expect(await axeViolations(page, dialog)).toEqual([]);
    await shot(page, 'dx579-venta', viewport.width);
    await dialog.getByRole('button', { name: 'Cobrar y vender' }).click();

    const receipt = page.getByTestId('receipt-document');
    await expect(receipt).toBeVisible({ timeout: 15_000 });
    await expect(receipt.getByTestId('receipt-products')).toContainText('2 × Cepillo dental');
    await expect(receipt).not.toContainText('Recibido de');
    expect(await axeViolations(page, page.getByRole('dialog'))).toEqual([]);
    await shot(page, 'dx579-recibo', viewport.width);
    expect(stock()).toBe(before - 2);
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).first().click();

    await expect(page.getByText('Productos · 2 × Cepillo dental').locator('visible=true').first()).toBeVisible();
    await page.getByRole('button', { name: 'Acciones de abono de Sin paciente' }).locator('visible=true').first().click();
    await page.getByRole('menuitem', { name: 'Anular' }).click();
    const voiding = page.getByRole('dialog', { name: /Anular/ });
    await voiding.getByLabel(/Motivo/).fill('Se llevó otro producto');
    await voiding.getByRole('button', { name: /Anular/ }).click();
    await expect(voiding).toBeHidden({ timeout: 15_000 });
    expect(stock()).toBe(before);
  });
}

test('desde la ficha, cobrada en bolívares: calcula el importe y no toca su deuda', async ({ page }) => {
  await page.goto(`${origin}/patients/${patientId}?tab=account-statement`);
  await page.getByRole('button', { name: 'Vender producto' }).click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog', { name: 'Vender producto' });
  await expect(dialog).toContainText('No cuenta como abono de su deuda.');
  await dialog.getByRole('button', { name: /^Añadir Cepillo dental/ }).click({ timeout: 15_000 });
  await dialog.getByLabel('Medio de pago').selectOption({ label: 'Transferencia' });
  await dialog.getByLabel('Moneda del cobro').selectOption('VES');
  await expect(dialog.getByTestId('sale-collect')).toContainText('109,50', { timeout: 15_000 });
  await shot(page, 'dx579-ficha', 1440);
  await dialog.getByRole('button', { name: 'Cobrar y vender' }).click();
  const receipt = page.getByTestId('receipt-document');
  await expect(receipt).toContainText('Elena', { timeout: 15_000 });
  await expect(receipt).toContainText('109,50');
  expect(
    sql(`SELECT count(*) FROM payments WHERE "patientId" = :'p';`, { p: patientId }),
  ).toBe('0');
});

test('rentabilidad: la venta sale en «Productos» y no en lo cobrado', async ({ page }) => {
  await page.goto(`${origin}/reportes?tab=rentabilidad`);
  const section = page.getByTestId('profitability-currency').filter({ hasText: 'En VES' });
  await expect(section.getByRole('columnheader', { name: 'Productos' })).toBeVisible({ timeout: 15_000 });
  await section.getByRole('button', { name: /Ver qué forma productos de Total del grupo/ }).click();
  await expect(page.getByRole('dialog')).toContainText('109,50');
});
