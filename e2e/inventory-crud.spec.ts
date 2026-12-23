import type { Page } from '@playwright/test';
import { test, expect } from './support/test';
import { randomUUID } from 'node:crypto';
import { registerClinicViaApi } from './support/api';
import { loginAs } from './support/auth';
import { dataList, dataListRows, rowAction } from './support/data-list';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { tenantOrigin } from './support/urls';

/**
 * e2e (DX-130): el inventario por la UI. El ADMIN da de alta un insumo, le
 * registra una entrada desde la lista y una salida desde su ficha, y el stock,
 * el estado («Sin stock» → suficiente → «Bajo mínimo») y el filtro «Solo bajo
 * mínimo» lo siguen. Los lotes y su caducidad los prueba inventory-lots.
 *
 * Una clínica por fichero y un insumo por test, a 1440 y 390 px.
 */
const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
const subdomain = `invcrud-${suffix}`;
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Irene Inventario', email: `admin.invcrud.${suffix}@example.com` };

const MIN_STOCK = 5;

/**
 * «Stock valorado» está encima de los filtros y crece al llegar su dato: un
 * clic a medio salto se suelta fuera del control. Se espera a que termine.
 */
async function openInventory(page: Page): Promise<void> {
  await page.goto(`${origin}/inventory`);
  const valuation = page.getByTestId('inventory-valuation');
  await expect(
    valuation.getByRole('listitem').or(valuation.getByText('Todavía no hay stock que valorar.')).first(),
  ).toBeVisible({ timeout: 15_000 });
}

test.beforeAll(async ({ request }) => {
  await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Inventario ${suffix}`,
    ...admin,
    password,
  });
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`alta, entrada, salida y stock bajo (${viewport.width}px)`, async ({ page }) => {
    test.setTimeout(120_000);
    const id = randomUUID().replaceAll('-', '').slice(0, 8);
    const name = `Guantes ${id}`;

    await page.setViewportSize(viewport);
    await loginAs(page, origin, admin.email, password);
    await openInventory(page);

    // --- Alta: nace sin existencias ---
    await page.getByRole('button', { name: 'Agregar insumo' }).click({ timeout: 15_000 });
    const createDialog = page.getByRole('dialog', { name: 'Agregar insumo' });
    await createDialog.getByLabel('Nombre', { exact: true }).fill(name);
    await createDialog.getByLabel('Unidad', { exact: true }).fill('caja');
    await createDialog.getByLabel('SKU', { exact: true }).fill(`GUA-${id}`);
    await createDialog.getByLabel('Stock mínimo', { exact: true }).fill(String(MIN_STOCK));
    await expectDialogInsideViewport(page, createDialog);
    await createDialog.getByRole('button', { name: 'Crear', exact: true }).click();
    await expect(createDialog).toBeHidden({ timeout: 10_000 });

    const search = page.getByLabel('Buscar insumos');
    const lowOnly = page.getByLabel('Solo bajo mínimo');
    const row = dataListRows(dataList(page, 'Inventario')).filter({ hasText: name });
    // Se espera la respuesta de la búsqueda: el listado se repinta con ella y un
    // menú de fila abierto antes se cerraría solo.
    const found = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(id));
    await search.fill(id);
    await found;
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row.getByLabel(`Stock 0, mínimo ${MIN_STOCK}`)).toBeVisible();
    await expect(row).toContainText('Sin stock');

    // --- Entrada desde la lista: 8 ≥ 5, deja de estar bajo mínimo ---
    await rowAction(page, row, 'Registrar movimiento');
    const movementDialog = page.getByRole('dialog', { name: 'Registrar movimiento' });
    await movementDialog.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Entrada' });
    await movementDialog.getByLabel('Cantidad', { exact: true }).fill('8');
    await movementDialog.getByLabel('Motivo (opcional)').fill('Compra inicial');
    await movementDialog.getByRole('button', { name: 'Registrar', exact: true }).click();
    await expect(movementDialog).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText(`Movimiento registrado en ${name}.`)).toBeVisible();
    await expect(row.getByLabel(`Stock 8, mínimo ${MIN_STOCK}`)).toBeVisible();
    await expect(row).not.toContainText(/Sin stock|Bajo mínimo/);
    await lowOnly.check();
    await expect(page.getByText('Ningún insumo coincide con tu búsqueda.')).toBeVisible();
    await lowOnly.uncheck();
    await expect(row).toBeVisible();
    if (viewport.width === 390) await expectNoHorizontalScroll(page);

    // --- Salida desde la ficha: 8 − 5 = 3, bajo mínimo ---
    await row.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 15_000 });
    const stock = page
      .locator('dl > div')
      .filter({ has: page.getByRole('term').getByText('Stock actual', { exact: true }) })
      .getByRole('definition');
    await expect(stock).toContainText(/^8\s*caja/);
    const form = page.getByRole('form', { name: 'Registrar movimiento' });
    await form.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Salida' });
    await form.getByLabel('Cantidad', { exact: true }).fill('5');
    await form.getByLabel('Motivo (opcional)').fill('Uso en consulta');
    await form.getByRole('button', { name: 'Registrar', exact: true }).click();
    await expect(stock).toContainText(/^3\s*caja/, { timeout: 10_000 });
    await expect(stock).toContainText('Bajo mínimo');

    const movements = dataListRows(dataList(page, 'Movimientos'));
    const out = movements.filter({ hasText: 'Uso en consulta' });
    await expect(out).toContainText('Salida');
    await expect(out).toContainText('-5');
    const entry = movements.filter({ hasText: 'Compra inicial' });
    await expect(entry).toContainText('Entrada');
    await expect(entry).toContainText('+8');
    if (viewport.width === 390) await expectNoHorizontalScroll(page);

    // --- De vuelta en la lista, el filtro de stock bajo lo encuentra ---
    await openInventory(page);
    await search.fill(id);
    await lowOnly.check({ timeout: 15_000 });
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row.getByLabel(`Stock 3, mínimo ${MIN_STOCK}`)).toBeVisible();
    await expect(row).toContainText('Bajo mínimo');
  });
}
