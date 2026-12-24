import { test, expect } from './support/test';
import { randomUUID } from 'node:crypto';
import { moneyWithCode } from '../src/lib/format/sede-number';
import { regionalFormat } from '../src/lib/format/regional-format';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { E2E_REGION } from './support/regional';
import { tenantOrigin } from './support/urls';

/**
 * e2e DX-206: planes de la clínica.
 *
 * ADMIN crea por la pantalla un plan con dos limpiezas al año y un 10 % en lo
 * demás. RECEPCIÓN da de alta al paciente desde su ficha y ve lo que debe hoy.
 * Quien trata presupuesta: la limpieza sale a cero, la corona con el 10 %, y la
 * ficha dice que queda 1 de 2. ADMIN ve al socio en el informe. A 390 px nada
 * se desborda y las pantallas pasan axe en claro y oscuro.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `socios-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.soc.${suffix}@example.com` };
const reception = { fullName: 'Rita Recepción', email: `rita.soc.${suffix}@example.com` };
const dentist = { fullName: 'Daniel Odontólogo', email: `dani.soc.${suffix}@example.com` };
const planName = 'Sonrisa al día';
const cleaning = 'Limpieza DX206';
const crown = 'Corona DX206';
const FEE = 25;
const SIGNUP = 10;
const CLEANING_PRICE = 60;
const CROWN_PRICE = 400;
const PERCENT = 10;
const money = (amount: number): string => moneyWithCode(amount, 'USD', regionalFormat(E2E_REGION));
const CLEAN = { light: [], dark: [] };

let session: ApiSession;
let patientId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Socios ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password });
  for (const [labelEs, defaultPrice] of [
    [cleaning, CLEANING_PRICE],
    [crown, CROWN_PRICE],
  ] as const) {
    await apiPost(request, session, '/catalog/items', {
      code: `${labelEs.slice(0, 3)}-${suffix}`.toLowerCase().slice(0, 30),
      kind: 'PROCEDURE',
      labelEs,
      color: '#3366CC',
      defaultPrice,
    });
  }
  ({ id: patientId } = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Camila',
    lastName: 'Rojas',
    docType: 'NATIONAL_ID',
    docNumber: `SC${suffix}`.slice(0, 20),
    sex: 'F',
  }));
});

test('ADMIN crea un plan con dos limpiezas al año y un 10 % en lo demás', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/settings/planes-de-la-clinica`);
  await expect(page.getByText('Todavía no hay planes')).toBeVisible({ timeout: 15_000 });
  await shot(page, 'planes-vacio', 1440);

  await page.getByRole('button', { name: 'Nuevo plan' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo plan' });
  await dialog.getByLabel('Nombre').fill(planName);
  await dialog.getByLabel('Cuota', { exact: true }).fill(String(FEE));
  await dialog.getByLabel('Moneda').selectOption('USD');
  await dialog.getByLabel('Cuota de alta').fill(String(SIGNUP));
  await dialog.getByLabel('Descuento general (%)').fill(String(PERCENT));
  const included = dialog.getByRole('group', { name: 'Incluido cada año' });
  const search = included.getByRole('searchbox');
  if (await search.isVisible()) await search.fill(cleaning);
  await included.getByRole('checkbox', { name: cleaning }).check();
  await dialog.getByLabel(`Cantidad al año de ${cleaning}`).fill('2');
  await shot(page, 'plan-nuevo', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectDialogInsideViewport(page, dialog);
  await expectNoHorizontalScroll(page);
  await shot(page, 'plan-nuevo', 390);
  expect(await axeInBothThemes(page, dialog)).toEqual(CLEAN);
  await page.setViewportSize({ width: 1440, height: 900 });
  await dialog.getByRole('button', { name: 'Crear plan' }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });

  const row = page.getByRole('table', { name: 'Planes de la clínica' }).getByRole('row', { name: new RegExp(planName) });
  await expect(row).toContainText(money(FEE));
  await expect(row).toContainText(cleaning);
  await expect(row).toContainText('Activo');
  await shot(page, 'planes', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText(planName).locator('visible=true').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  await shot(page, 'planes', 390);
  expect(await axeInBothThemes(page, page.locator('main'))).toEqual(CLEAN);
});

test('RECEPCIÓN da de alta al paciente en su ficha y ve lo que debe hoy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, reception.email, password);
  await page.goto(`${origin}/patients/${patientId}`);
  const section = page.getByTestId('patient-membership');
  await expect(section.getByText('No es socio de ningún plan')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('membership-chip')).toHaveCount(0);

  await section.getByRole('button', { name: 'Dar de alta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dar de alta en un plan' });
  await expect(dialog).toContainText(money(FEE + SIGNUP));
  await expect(dialog).toContainText(cleaning);
  await shot(page, 'alta', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectDialogInsideViewport(page, dialog);
  await shot(page, 'alta', 390);
  expect(await axeInBothThemes(page, dialog)).toEqual(CLEAN);
  await page.setViewportSize({ width: 1440, height: 900 });
  await dialog.getByRole('button', { name: 'Dar de alta' }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });

  await expect(section.getByText(`Paciente dado de alta en «${planName}».`)).toBeVisible();
  await expect(section).toContainText('2 de 2 restantes');
  await expect(section).toContainText(`Cuotas por cobrar: ${money(FEE + SIGNUP)}`);
  await expect(page.getByTestId('membership-chip').first()).toHaveText('Socio · al día');
  // Anular una cuota es de administración.
  await section.getByText('Cuotas (2)').click();
  await expect(section.getByRole('button', { name: /^Anular/ })).toHaveCount(0);
  await section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'ficha-socio', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalScroll(page);
  await section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'ficha-socio', 390);
  expect(await axeInBothThemes(page, section)).toEqual(CLEAN);
});

test('en el presupuesto la limpieza sale a cero, la corona con el 10 %, y queda 1 de 2', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, dentist.email, password);
  await page.goto(`${origin}/patients/${patientId}?tab=treatment-plans`);
  const panel = page.locator('#tabpanel-treatment-plans');
  await expect(panel.getByText(`Aquí solo se cobran las cuotas de «${planName}».`)).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByRole('form', { name: 'Agregar ítem' })).toHaveCount(0);
  await expect(panel.getByText('Plan por visitas')).toHaveCount(0);
  await shot(page, 'plan-de-cuotas', 1440);
  await panel.getByLabel('Moneda del nuevo plan').selectOption('USD');
  await panel.getByRole('button', { name: 'Nuevo plan' }).click();
  // El único plan que había lleva las cuotas: dice qué es y no deja presupuestar en él.
  const form = panel.getByRole('form', { name: 'Agregar ítem' });
  await expect(form).toBeVisible({ timeout: 10_000 });

  const crownPrice = CROWN_PRICE * (1 - PERCENT / 100);
  for (const { label, tooth, price, origin: from } of [
    { label: cleaning, tooth: '11', price: 0, origin: `Membresía ${planName} · incluido` },
    { label: crown, tooth: '21', price: crownPrice, origin: `Membresía ${planName}` },
  ]) {
    await form.getByRole('textbox', { name: 'Código FDI' }).fill(tooth);
    await expect(form.getByText(`Diente ${tooth} seleccionado.`)).toBeVisible();
    const group = form.getByRole('group', { name: 'Procedimiento' });
    await group.getByRole('searchbox', { name: 'Buscar en el catálogo' }).fill(label);
    await group.getByRole('radio', { name: label }).check();
    await expect(form.getByRole('textbox', { name: 'Precio' })).toHaveValue(String(price), { timeout: 10_000 });
    await expect(form.getByText(new RegExp(`· ${planName} ·`))).toBeVisible();
    if (price === 0) {
      await form.getByRole('textbox', { name: 'Precio' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(page, 'item-incluido', 1440);
    }
    await form.getByRole('button', { name: 'Agregar ítem' }).click();
    const row = panel.locator('table tbody tr').filter({ hasText: label });
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row).toContainText(money(price));
    await expect(row).toContainText(from);
  }
  await panel.locator('table tbody tr').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'plan-con-membresia', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.getByText(cleaning).locator('visible=true').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  await panel
    .getByText(`Membresía ${planName} · incluido`)
    .locator('visible=true')
    .first()
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'plan-con-membresia', 390);

  await page.goto(`${origin}/patients/${patientId}`);
  await expect(page.getByTestId('patient-membership')).toContainText('1 de 2 restantes', { timeout: 15_000 });
});

test('ADMIN ve al socio en el informe', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/reportes?tab=socios`);
  const row = page.getByRole('table', { name: 'Socios por sede y moneda' }).locator('tbody tr').first();
  await expect(row).toContainText(money(FEE), { timeout: 15_000 });
  await shot(page, 'informe-socios', 1440);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('1 socio · Altas 1 · Bajas 0').locator('visible=true')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await shot(page, 'informe-socios', 390);
  expect(await axeInBothThemes(page, page.locator('main'))).toEqual(CLEAN);
});
