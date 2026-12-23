import { randomUUID } from 'node:crypto';
import { test, expect } from './support/test';
import { addStaffViaApi, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { dataList, dataListRows } from './support/data-list';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-391 · Avisos automáticos de recall. El ADMIN los activa en Ajustes ›
 * Recall (nacen apagados), con la validación junto al campo, y la API lo
 * confirma; recepción tiene el filtro «Avisos por WhatsApp» y no lee los
 * ajustes. El envío (barrido horario) lo prueba la integración de la API.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
let origin: string;
let admin: { fullName: string; email: string };
let reception: { fullName: string; email: string };
let session: ApiSession;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }, testInfo) => {
  // Una clínica por intento: el reintento de CI empieza con los avisos apagados.
  const run = `r${testInfo.retry}${suffix}`;
  const subdomain = `recnot-${run}`.slice(0, 40);
  origin = tenantOrigin(subdomain);
  admin = { fullName: 'Ana Titular', email: `ana.rnot.${run}@example.com` };
  reception = { fullName: 'Rita Mostrador', email: `rita.rnot.${run}@example.com` };
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Avisos ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
});

for (const width of [1440, 390] as const) {
  test(`el ADMIN configura los avisos de su sede a ${width} px`, async ({ page, request }) => {
    test.setTimeout(90_000);
    const enable = width === 1440;
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recall`);
    const row = dataListRows(dataList(page, 'Avisos automáticos por sede')).filter({ hasText: /Activos|Desactivados/ });
    await expect(row).toContainText(enable ? 'Desactivados' : 'Activos');
    await expectNoHorizontalScroll(page);
    await shot(page, 'recall-notices-list', width);

    await row.getByRole('button', { name: /^Configurar los avisos de/ }).click();
    const dialog = page.getByRole('dialog', { name: /^Avisos automáticos en/ });
    const active = dialog.getByRole('checkbox', { name: 'Enviar avisos automáticos de recall' });
    await expect(active).toBeChecked({ checked: !enable });
    await active.setChecked(enable);
    const before = dialog.getByLabel('Primer aviso (días antes)');
    await before.fill('61');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog.getByText('El aviso previo va de 0 (sin aviso) a 60 días antes.')).toBeVisible();
    await expect(before).toBeFocused();
    await expectDialogInsideViewport(page, dialog);
    const found = await axeInBothThemes(page, dialog);
    for (const scheme of ['light', 'dark'] as const) {
      expect(found[scheme], `axe (${scheme}) en los avisos a ${width} px`).toEqual([]);
    }
    await shot(page, 'recall-notices-modal', width);

    await before.fill(enable ? '7' : '0');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText(enable ? 'Activos' : 'Desactivados');
    await expect(row).toContainText(enable ? '7 días antes, al vencer y cada 60 días' : 'Al vencer y cada 60 días');

    const res = await request.get(`${API_URL}/recall-notice-settings`, { headers: session.headers });
    expect(res.ok(), await res.text()).toBeTruthy();
    const [saved] = (await res.json()) as { enabled: boolean; daysBefore: number; updatedAt: string | null }[];
    expect(saved).toMatchObject({ enabled: enable, daysBefore: enable ? 7 : 0 });
    expect(saved.updatedAt).not.toBeNull();
  });
}

test('recepción filtra los avisos por WhatsApp', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, reception.email, password);
  await page.goto(`${origin}/recall`);
  await page.getByLabel('Intentos', { exact: true }).selectOption('notices');
  await expect(page).toHaveURL(/intentos=avisos/);
  await expect(page.getByText('Ningún aviso por enviar')).toBeVisible();
  await expect(page.getByLabel('Vencimiento', { exact: true })).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await shot(page, 'recall-notices-empty', 1440);
});
