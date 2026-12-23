import { randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from './support/test';
import { loginAs } from './support/auth';
import { DEMO_CURRENCY } from './support/demo';
import { expectNoHorizontalScroll } from './support/layout';
import { expectTouchTarget } from './support/touch-targets';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * DX-217 · Garantías y retratamientos, en la clínica demo (`npm run seed:demo`):
 * el ADMIN pone 12 meses de garantía a un procedimiento del catálogo; ya
 * realizado, la ficha dice «En garantía hasta …»; la dentista registra el
 * retratamiento, que entra a 0 y enlazado al original; y Reportes →
 * «Retratamientos» lo cuenta con su valor no cobrado. A 390 y 1440 px, sin
 * desplazar la página de lado. El tratamiento es propio de cada prueba.
 */
const origin = tenantOrigin('demo');
const host = new URL(origin).host;
const password = 'DemoDentalix2026!';
const ADMIN = 'admin@demo.dentalix.app';
const DENTIST = 'dentista@demo.dentalix.app';

async function apiAs(request: APIRequestContext, email: string) {
  const login = await request.post(`${API_URL}/auth/login`, {
    headers: { 'X-Tenant-Host': host },
    data: { email, password },
  });
  expect(login.ok(), await login.text()).toBeTruthy();
  const { accessToken } = (await login.json()) as { accessToken: string };
  const headers = { 'X-Tenant-Host': host, Authorization: `Bearer ${accessToken}` };
  return async function call<T>(
    method: 'get' | 'post' | 'patch',
    path: string,
    data?: object,
    locationId?: string,
  ): Promise<T> {
    const r = await request[method](API_URL + path, {
      headers: locationId ? { ...headers, 'X-Location-Id': locationId } : headers,
      data,
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()) as T;
  };
}

async function setTheme(page: Page, theme: string) {
  await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
}

test.setTimeout(150_000);

for (const [width, theme] of [
  [390, 'light'],
  [1440, 'dark'],
] as const) {
  test(`DX-217: catálogo con garantía → realizado → retratamiento a 0 → informe (${width}px, ${theme})`, async ({
    page,
    browser,
  }) => {
    const tag = `dx217${randomUUID().slice(0, 8)}`;
    const call = await apiAs(page.request, ADMIN);
    const procedure = await call<{ id: string }>('post', '/catalog/items', {
      code: tag,
      kind: 'PROCEDURE',
      labelEs: `Resina ${tag}`,
      color: '#3366CC',
      defaultPrice: 100,
    });

    // 1. La garantía se pone en el catálogo.
    await page.setViewportSize({ width, height: 900 });
    await setTheme(page, theme);
    await loginAs(page, origin, ADMIN, password);
    await page.goto(`${origin}/catalog?item=${procedure.id}`);
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Garantía (meses)').fill('12');
    await editor.getByLabel('Condiciones de la garantía').fill('Con controles al día.');
    await page.screenshot({ path: `test-results/dx217-catalogo-${width}-${theme}.png` });
    await editor.getByRole('button', { name: 'Guardar' }).click();
    await expect(editor).toBeHidden();

    // 2. Un plan aceptado con ese tratamiento, realizado por la dentista.
    const staff = await call<{ userId: string; fullName: string; email?: string }[]>('get', '/staff');
    const dentist = staff.find((m) => m.email === DENTIST)!;
    const locations = await call<{ id: string; name: string }[]>('get', '/locations');
    const norte = locations.find((l) => l.name === 'Sede Norte')!;
    const patient = await call<{ id: string }>('post', '/patients', {
      firstName: 'Garantía',
      lastName: tag,
      docType: 'NATIONAL_ID',
      docNumber: tag,
      sex: 'F',
    });
    const plan = await call<{ id: string }>('post', `/patients/${patient.id}/treatment-plans`, {
      currency: DEMO_CURRENCY,
    });
    const item = await call<{ id: string }>('post', `/treatment-plans/${plan.id}/items`, {
      toothNumber: '16',
      catalogItemId: procedure.id,
    });
    await call('patch', `/treatment-plans/${plan.id}`, { status: 'ACCEPTED' });
    const done = { status: 'DONE', performedById: dentist.userId };
    await call('patch', `/treatment-plans/${plan.id}/items/${item.id}`, done, norte.id);

    // 3. La dentista lo ve en garantía y registra el retratamiento.
    const clinic = await browser.newContext({ viewport: { width, height: 900 } });
    const chart = await clinic.newPage();
    await setTheme(chart, theme);
    await loginAs(chart, origin, DENTIST, password);
    await chart.goto(`${origin}/patients/${patient.id}?tab=treatment-plans`);
    await expect(chart.getByText(/^En garantía hasta /).locator('visible=true')).toBeVisible();
    await expect(chart.getByText('Condiciones: Con controles al día.').locator('visible=true')).toBeVisible();
    const register = chart.getByRole('button', { name: /^Registrar retratamiento/ }).locator('visible=true');
    await register.scrollIntoViewIfNeeded();
    await expectNoHorizontalScroll(chart);
    await chart.screenshot({ path: `test-results/dx217-garantia-${width}-${theme}.png` });
    await register.click();

    const dialog = chart.getByRole('dialog', { name: 'Registrar retratamiento' });
    await expect(dialog.getByText(/^En garantía hasta .*: no se cobra\.$/)).toBeVisible();
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Registrar' }).click();
    await expect(dialog.getByText('Elige el motivo del retratamiento.')).toBeVisible();
    if (width === 390) await expectTouchTarget(dialog.getByLabel('Motivo'), { scope: dialog, label: 'motivo de 44 px' });
    await dialog.getByLabel('Motivo').selectOption({ label: 'Descementado o desprendido' });
    await dialog.getByLabel('Nota').fill('Al comer');
    await chart.screenshot({ path: `test-results/dx217-modal-${width}-${theme}.png` });
    await dialog.getByRole('button', { name: 'Registrar' }).click();
    await expect(dialog).toBeHidden();

    await expect(chart.getByText('Retratamiento registrado sin cobro.')).toBeVisible();
    const link = chart.getByText(new RegExp(`^Retratamiento de: Resina ${tag} \\(.*, ${dentist.fullName}\\)$`));
    await expect(link.locator('visible=true')).toBeVisible();
    await expect(chart.getByText('Motivo: Descementado o desprendido · Al comer').locator('visible=true')).toBeVisible();
    await expect(chart.getByText(/^Sin cobro · valor no cobrado: /).locator('visible=true')).toBeVisible();
    await expect(chart.getByText('Ya tiene un retratamiento registrado.').locator('visible=true')).toBeVisible();
    await expect(register).toHaveCount(0);
    await link.locator('visible=true').scrollIntoViewIfNeeded();
    await expectNoHorizontalScroll(chart);
    await chart.screenshot({ path: `test-results/dx217-retratamiento-${width}-${theme}.png` });
    await clinic.close();

    const stored = await call<{ items: { price: number; redoOfItemId: string | null; redoWaivedAmount: number | null }[] }>(
      'get',
      `/treatment-plans/${plan.id}`,
    );
    expect(stored.items.find((i) => i.redoOfItemId === item.id)).toMatchObject({ price: 0, redoWaivedAmount: 100 });

    // 4. El informe lo cuenta por tratamiento, con el valor no cobrado.
    await page.goto(`${origin}/reportes?tab=retratamientos`);
    await page.getByLabel('Profesional del original').selectOption({ label: dentist.fullName });
    const row = page
      .getByRole('row')
      .or(page.getByRole('listitem'))
      .filter({ hasText: `Resina ${tag}` })
      .locator('visible=true');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('100');
    await expect(row).toContainText(DEMO_CURRENCY);
    await expect(page.getByText('Por profesional', { exact: true }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: `test-results/dx217-informe-${width}-${theme}.png`, fullPage: true });
  });
}
