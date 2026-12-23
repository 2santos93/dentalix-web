import { test, expect, type Locator } from './support/test';
import { randomUUID } from 'node:crypto';
import { apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { dataList, dataListRows, rowAction } from './support/data-list';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { E2E_REGION } from './support/regional';
import { tenantOrigin } from './support/urls';
import { moneyWithCode } from '../src/lib/format/sede-number';
import { regionalFormat } from '../src/lib/format/regional-format';

/**
 * e2e (DX-130): el catálogo por la UI, de punta a punta. El ADMIN crea un
 * procedimiento, lo encuentra en la lista, le cambia nombre y precio, y el plan
 * de tratamiento de un paciente lo ofrece ya con lo cambiado y suma ese precio.
 *
 * Una clínica por fichero y un ítem y un paciente por test, a 1440 y 390 px.
 */
const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
const subdomain = `catcrud-${suffix}`;
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Carla Catálogo', email: `admin.catcrud.${suffix}@example.com` };

const INITIAL_PRICE = 75;
const NEW_PRICE = 90;
const sedeFormat = regionalFormat(E2E_REGION);
const figure = (amount: number): string => sedeFormat.number(amount, { min: 2, max: 2 });

let session: ApiSession;

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Catálogo ${suffix}`,
    ...admin,
    password,
  });
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`crear y editar un procedimiento, y verlo en el plan (${viewport.width}px)`, async ({ page, request }) => {
    test.setTimeout(120_000);
    const id = randomUUID().replaceAll('-', '').slice(0, 8);
    const createdName = `Pulido ${id}`;
    const editedName = `Pulido con flúor ${id}`;
    const code = `PUL-${id}`;

    await page.setViewportSize(viewport);
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/catalog`);
    const list = dataList(page, 'Catálogo dental');
    await expect(list).toBeVisible({ timeout: 15_000 });

    // --- Crear ---
    await page.getByRole('button', { name: 'Agregar ítem' }).click();
    const createDialog = page.getByRole('dialog', { name: 'Agregar ítem' });
    await createDialog.getByLabel('Nombre', { exact: true }).fill(createdName);
    await createDialog.getByLabel('Tipo', { exact: true }).selectOption({ value: 'PROCEDURE' });
    await createDialog.getByLabel('Código', { exact: true }).fill(code);
    await createDialog.getByLabel('Precio por defecto').fill(String(INITIAL_PRICE));
    await createDialog.getByLabel('Categoría', { exact: true }).fill('Preventiva');
    await expectDialogInsideViewport(page, createDialog);
    await createDialog.getByRole('button', { name: 'Crear', exact: true }).click();
    await expect(createDialog).toBeHidden({ timeout: 10_000 });

    // La clínica nace con el catálogo semilla y la lista es paginada: se busca por el código.
    // Se espera la respuesta de la búsqueda: el listado se repinta con ella y un
    // menú de fila abierto antes se cerraría solo.
    const found = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(code));
    await page.getByLabel('Buscar por nombre, código o categoría').fill(code);
    await found;
    const row: Locator = dataListRows(list).filter({ hasText: id });
    await expect(row).toHaveCount(1, { timeout: 10_000 });
    await expect(row).toContainText(createdName);
    await expect(row).toContainText(figure(INITIAL_PRICE));

    // --- Editar ---
    await rowAction(page, row, 'Editar');
    const editDialog = page.getByRole('dialog', { name: 'Editar ítem' });
    await expect(editDialog.getByLabel('Nombre', { exact: true })).toHaveValue(createdName);
    await editDialog.getByLabel('Nombre', { exact: true }).fill(editedName);
    await editDialog.getByLabel('Precio por defecto').fill(String(NEW_PRICE));
    await editDialog.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(editDialog).toBeHidden({ timeout: 10_000 });
    await expect(row).toContainText(editedName);
    await expect(row).toContainText(figure(NEW_PRICE));
    if (viewport.width === 390) await expectNoHorizontalScroll(page);

    // --- En el plan de tratamiento ---
    const patient = await apiPost<{ id: string }>(request, session, '/patients', {
      firstName: 'Lucía',
      lastName: `Catálogo ${id}`,
      docType: 'PASSPORT',
      docNumber: `CRUD${id}`,
      sex: 'F',
    });
    await apiPost(request, session, `/patients/${patient.id}/treatment-plans`, { currency: E2E_REGION.currency });
    await page.goto(`${origin}/patients/${patient.id}?tab=treatment-plans`);
    const panel = page.getByRole('tabpanel', { name: 'Plan de tratamiento' });
    const form = panel.getByRole('form', { name: 'Agregar ítem' });
    await expect(form).toBeVisible({ timeout: 15_000 });
    await form.getByRole('textbox', { name: 'Código FDI' }).fill('11');
    const procedures = form.getByRole('group', { name: 'Procedimiento' });
    await procedures.getByRole('searchbox', { name: 'Buscar en el catálogo' }).fill(id);
    await expect(procedures.getByRole('radio')).toHaveCount(1);
    await procedures.getByRole('radio', { name: editedName }).check();
    await expect(form.getByRole('textbox', { name: 'Precio' })).toHaveValue(String(NEW_PRICE));
    await form.getByRole('button', { name: 'Agregar ítem' }).click();

    // Tabla por visita en escritorio, tarjetas en el teléfono: la fila es la que lleva la casilla del ítem.
    const planItem = panel
      .getByRole(viewport.width === 390 ? 'listitem' : 'row')
      .filter({ has: page.getByRole('checkbox', { name: `Seleccionar el ítem del diente 11 · ${editedName}` }) });
    await expect(planItem).toBeVisible({ timeout: 10_000 });
    await expect(planItem).toContainText(figure(NEW_PRICE));
    const total = panel
      .locator('dl > div')
      .filter({ has: page.getByRole('term').getByText('Total', { exact: true }) })
      .getByRole('definition');
    await expect(total).toHaveText(moneyWithCode(NEW_PRICE, E2E_REGION.currency, sedeFormat));
    if (viewport.width === 390) await expectNoHorizontalScroll(page);
  });
}
