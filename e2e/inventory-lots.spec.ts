import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { fillDate } from './support/dates';
import { sedeDayFromToday } from './support/clock';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { tenantOrigin } from './support/urls';

/**
 * DX-078 — inventario con lotes, caducidad, proveedores y «Por pedir».
 *
 * Una clínica (VE, USD) con ADMIN, asistente y recepción. La siembra va por la
 * API: un proveedor, la lidocaína con lotes (uno caducado hace 15 días y otro
 * que caduca en 20), unos guantes con proveedor bajo mínimo y un algodón sin
 * proveedor bajo mínimo. Cada test prueba UNA cosa por la UI:
 *   - entrada con lote (con la validación del cliente antes);
 *   - salida FEFO que salta el caducado y dice de qué lote descontó;
 *   - 409 al sacar de un lote más de lo que tiene;
 *   - «Caducan pronto» con N días configurable;
 *   - «Por pedir» agrupado por proveedor e imprimible en A4 (page.pdf + pdfinfo);
 *   - recepción en solo lectura;
 *   - el coste solo para el ADMIN.
 * Capturas de QA (390 y 1440, claro y oscuro) con `E2E_QA_DIR`.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `lotes-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'María Fernanda Rondón', email: `admin.lotes.${suffix}@example.com` };
const assistant = { fullName: 'Yusmary Pérez', role: 'ASSISTANT', email: `asist.lotes.${suffix}@example.com` };
const reception = { fullName: 'Andreína Colmenares', role: 'RECEPTION', email: `recep.lotes.${suffix}@example.com` };

const SUPPLIER = 'Distribuidora Dental Andina';
const SUPPLIER_CONTACT = 'Carla Méndez · ventas@dental-andina.example';
const EXPIRED_ON = sedeDayFromToday(-15);
const SOON_ON = sedeDayFromToday(20);
const LATER_ON = sedeDayFromToday(240);

let session: ApiSession;
let lidocaineId = '';
let glovesId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Odontológica Los Mangos ${suffix}`.slice(0, 60),
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...assistant, password });
  await addStaffViaApi(request, session, { ...reception, password });

  const supplier = await apiPost<{ id: string }>(request, session, '/inventory/suppliers', {
    name: SUPPLIER,
    contact: SUPPLIER_CONTACT,
  });
  const lidocaine = await apiPost<{ id: string }>(request, session, '/inventory/items', {
    name: 'Lidocaína 2% con epinefrina',
    sku: 'ANE-LID-2',
    unit: 'cartucho',
    minStock: 20,
    maxStock: 150,
    unitCost: 0.85,
    supplierId: supplier.id,
    tracksLots: true,
  });
  lidocaineId = lidocaine.id;
  for (const [lotNumber, expiresOn, quantity] of [
    ['LD-2405', EXPIRED_ON, 12],
    ['LD-2411', SOON_ON, 30],
  ] as const) {
    await apiPost(request, session, `/inventory/items/${lidocaineId}/movements`, {
      type: 'IN',
      quantity,
      lotNumber,
      expiresOn,
      reason: 'Compra inicial',
    });
  }
  const gloves = await apiPost<{ id: string }>(request, session, '/inventory/items', {
    name: 'Guantes de nitrilo talla M',
    sku: 'GUA-NTR-M',
    unit: 'caja x100',
    minStock: 10,
    maxStock: 40,
    unitCost: 9.9,
    supplierId: supplier.id,
    tracksLots: false,
  });
  glovesId = gloves.id;
  await apiPost(request, session, `/inventory/items/${glovesId}/movements`, { type: 'IN', quantity: 9 });
  await apiPost(request, session, '/inventory/items', {
    name: 'Algodón en rollo',
    unit: 'paquete',
    minStock: 4,
    tracksLots: false,
  });
});

/** Ninguna lectura de la pantalla acaba en 403 (lo que se ofrece, se puede abrir). */
function watch403(page: Page): string[] {
  const denied: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 403 && r.url().includes('/api/v1/')) denied.push(`${r.request().method()} ${r.url()}`);
  });
  return denied;
}

test('entrada con lote: el cliente pide lote y caducidad y la entrada crea el lote', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/inventory/${lidocaineId}`);
  const form = page.getByRole('form', { name: 'Registrar movimiento' });
  await expect(form).toBeVisible({ timeout: 20_000 });

  await form.getByLabel('Cantidad').fill('50');
  await form.getByRole('button', { name: 'Registrar' }).click();
  await expect(
    form.getByText('Este insumo controla lotes: indica el número de lote y la fecha de caducidad de la entrada.'),
  ).toBeVisible();

  await form.getByLabel('Número de lote').fill('LD-2502');
  await fillDate(form, 'Caducidad', LATER_ON);
  await form.getByLabel(/Coste unitario/).fill('0,85');
  await form.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.getByText('Movimiento registrado')).toBeVisible();
  await expect(page.getByText('Lote LD-2502: 50 cartucho')).toBeVisible();

  const lots = page.getByRole('table', { name: 'Lotes' });
  await expect(lots.getByRole('row', { name: /LD-2502/ })).toContainText('50 cartucho');
  await expect(lots.getByRole('row', { name: /LD-2405/ })).toContainText('Caducado');
  await expect(lots.getByRole('row', { name: /LD-2411/ })).toContainText('Caduca pronto');
  await shot(page, 'detalle-lotes', 1440);
});

test('salida FEFO: salta el lote caducado y descuenta del que caduca antes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, assistant.email, password);
  await page.goto(`${origin}/inventory/${lidocaineId}`);
  const form = page.getByRole('form', { name: 'Registrar movimiento' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.getByLabel('Tipo').selectOption('OUT');
  const lot = form.getByLabel('Lote', { exact: true });
  await expect(lot).toBeEnabled();
  await expect(lot).toHaveValue('');
  await expect(form.getByText(/Los lotes caducados nunca se descuentan solos/)).toBeVisible();
  await form.getByLabel('Cantidad').fill('8');
  await form.getByRole('button', { name: 'Registrar' }).click();

  await expect(page.getByText('Lote LD-2411: 8 cartucho')).toBeVisible();
  await expect(page.getByText(/Lote LD-2405:/)).toHaveCount(0);
  const lots = page.getByRole('table', { name: 'Lotes' });
  await expect(lots.getByRole('row', { name: /LD-2411/ })).toContainText('22 cartucho');
  await expect(lots.getByRole('row', { name: /LD-2405/ })).toContainText('12 cartucho');
});

test('409 en español al sacar de un lote más de lo que tiene', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, origin, assistant.email, password);
  await page.goto(`${origin}/inventory/${lidocaineId}`);
  const form = page.getByRole('form', { name: 'Registrar movimiento' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.getByLabel('Tipo').selectOption('OUT');
  const lot = form.getByLabel('Lote', { exact: true });
  await expect(lot).toBeEnabled();
  const expiredLot = await lot.locator('option', { hasText: 'LD-2405' }).getAttribute('value');
  await lot.selectOption(expiredLot!);
  await form.getByLabel('Cantidad').fill('50');
  await form.getByRole('button', { name: 'Registrar' }).click();
  await expect(form.getByText('El lote LD-2405 solo tiene 12 cartucho: la salida lo dejaría en negativo.')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await shot(page, 'detalle-409', 390);
});

test('«Caducan pronto»: caducados y próximos, con los días configurables', async ({ page }) => {
  await loginAs(page, origin, reception.email, password);
  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/inventory/caducan-pronto`);
    await expect(page.getByRole('heading', { level: 1, name: 'Caducan pronto' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('expiring-summary')).toHaveText('1 caducado · 1 caduca en 30 días o menos');
    await expect(page.getByText('Caducó hace 15 días')).toBeVisible();
    await expect(page.getByText('Caduca en 20 días').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'caducan-pronto', width);
  }
  const days = page.getByLabel('Días hacia adelante');
  await days.fill('10');
  await expect(page.getByTestId('expiring-summary')).toHaveText(/^1 caducado · 0 caducan en 10 días o menos$/);
  await expect(page.getByText('LD-2411')).toHaveCount(0);
  await days.fill('400');
  await expect(page.getByText('Los días no pueden pasar de 365.')).toBeVisible();
});

test('«Por pedir» agrupado por proveedor e imprimible en A4', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/inventory/por-pedir`);
  const groups = page.getByTestId('to-order-group');
  await expect(groups).toHaveCount(2, { timeout: 20_000 });
  await expect(groups.nth(0).getByRole('heading', { name: SUPPLIER })).toBeVisible();
  await expect(groups.nth(0)).toContainText(SUPPLIER_CONTACT);
  await expect(groups.nth(0).getByRole('row', { name: /Guantes de nitrilo/ })).toContainText('31 caja x100');
  await expect(groups.nth(1).getByRole('heading', { name: 'Sin proveedor habitual' })).toBeVisible();
  await expect(groups.nth(1).getByRole('row', { name: /Algodón en rollo/ })).toContainText('8 paquete');
  await shot(page, 'por-pedir', 1440);

  await page.getByRole('link', { name: 'Imprimir' }).click();
  await expect(page).toHaveURL(/\/print\/inventory\/por-pedir$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Lista de pedido' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('navigation')).toHaveCount(0);
  const toolbar = page.getByRole('toolbar', { name: 'Acciones de la lista' });
  await expect(toolbar.getByRole('button', { name: 'Imprimir' })).toBeEnabled();
  await shot(page, 'por-pedir-impresion', 1440);
  await page.emulateMedia({ media: 'print' });
  await expect(toolbar).toBeHidden();
  if (process.env.E2E_QA_DIR) await page.screenshot({ path: `${process.env.E2E_QA_DIR}/por-pedir-print-media.png` });

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  const dir = mkdtempSync(path.join(tmpdir(), 'por-pedir-'));
  const file = path.join(dir, 'por-pedir.pdf');
  writeFileSync(file, pdf);
  if (process.env.E2E_QA_DIR) writeFileSync(path.join(process.env.E2E_QA_DIR, 'por-pedir.pdf'), pdf);
  const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
  const size = /^Page size:\s+([\d.]+) x ([\d.]+)/m.exec(info);
  // A4 = 595 × 842 pt, y una lista corta en una sola hoja.
  expect(size && Math.round(Number(size[1])), info).toBe(595);
  expect(size && Math.round(Number(size[2])), info).toBe(842);
  expect(/^Pages:\s+(\d+)/m.exec(info)?.[1], info).toBe('1');
  const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  expect(text).toContain('Lista de pedido');
  expect(text).toContain(SUPPLIER);
  expect(text).toContain('Guantes de nitrilo talla M');
  expect(text).toContain('Sin proveedor habitual');
  await page.emulateMedia({ media: 'screen' });
});

test('recepción ve el inventario en solo lectura, sin botones de ajuste ni coste', async ({ page }) => {
  const denied = watch403(page);
  await loginAs(page, origin, reception.email, password);
  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/inventory`);
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible({ timeout: 20_000 });
    await expect(main.getByText(/Solo lectura/)).toBeVisible();
    await expect(main.getByText('Lidocaína 2% con epinefrina').first()).toBeVisible();
    await expect(main.getByRole('button', { name: 'Agregar insumo' })).toHaveCount(0);
    await expect(main.getByTestId('inventory-valuation')).toHaveCount(0);
    await main.getByRole('button', { name: 'Acciones de Guantes de nitrilo talla M' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Ver historial' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Registrar movimiento' })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Editar' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expectNoHorizontalScroll(page);
    await shot(page, 'inventario-recepcion', width);
  }

  await page.goto(`${origin}/inventory/${lidocaineId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Lidocaína 2% con epinefrina' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('form', { name: 'Registrar movimiento' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);
  await expect(page.getByText('Coste de referencia')).toHaveCount(0);

  await page.goto(`${origin}/inventory/proveedores`);
  // A 390 px la lista es de tarjetas: se busca por el texto.
  await expect(page.locator('main').getByText(SUPPLIER).first()).toBeVisible({ timeout: 20_000 });
  await shot(page, 'proveedores-recepcion', 390);
  await expect(page.getByRole('button', { name: 'Agregar proveedor' })).toHaveCount(0);
  expect(denied).toEqual([]);
});

test('el ADMIN ve el coste: valoración, coste de referencia y estimado de «Por pedir»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/inventory`);
  const valuation = page.getByTestId('inventory-valuation');
  await expect(valuation.getByRole('heading', { name: 'Stock valorado' })).toBeVisible({ timeout: 20_000 });
  await expect(valuation).toContainText(/US\$|USD/);
  await shot(page, 'inventario-admin', 1440);
  await page.goto(`${origin}/inventory/${glovesId}`);
  await expect(page.getByText('Coste de referencia', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.goto(`${origin}/inventory/por-pedir`);
  await expect(page.getByRole('columnheader', { name: 'Coste estimado' }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('to-order-group').first()).toContainText(/Estimado: /);
});

test('la asistente no ve el coste: ni en pantalla ni en las respuestas de la API', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const items: unknown[] = [];
  page.on('response', async (r) => {
    if (/\/api\/v1\/inventory\/(items|to-order)(\?|$)/.test(r.url()) && r.request().method() === 'GET') {
      items.push(await r.json().catch(() => null));
    }
  });
  await loginAs(page, origin, assistant.email, password);
  await page.goto(`${origin}/inventory`);
  await expect(page.locator('main').getByText('Guantes de nitrilo talla M').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('inventory-valuation')).toHaveCount(0);
  await page.goto(`${origin}/inventory/${glovesId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Guantes de nitrilo talla M' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Coste de referencia')).toHaveCount(0);
  await page.goto(`${origin}/inventory/por-pedir`);
  await expect(page.getByTestId('to-order-group')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByRole('columnheader', { name: 'Coste estimado' })).toHaveCount(0);
  await expect(page.getByText(/Estimado: /)).toHaveCount(0);
  expect(JSON.stringify(items)).not.toMatch(/"unitCost"|"estimatedCost"|"estimatedTotals"/);
});

test('Inicio avisa de los lotes que caducan en 30 días (con los caducados)', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  for (const { width, height } of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/dashboard`);
    const notice = page.getByTestId('inicio-expiring-lots');
    await expect(notice.getByRole('heading', { name: '2 lotes caducan en 30 días' })).toBeVisible({ timeout: 20_000 });
    await expect(notice).toContainText('1 ya caducado y 1 por caducar');
    await notice.scrollIntoViewIfNeeded();
    await shot(page, 'inicio-aviso', width);
  }
  await page.getByTestId('inicio-expiring-lots').getByRole('link', { name: 'Ver lotes' }).click();
  await expect(page).toHaveURL(/\/inventory\/caducan-pronto$/);
});
