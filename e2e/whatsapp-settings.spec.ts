import { test, expect } from './support/test';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-126: Ajustes › Recordatorios › WhatsApp. El ADMIN ve el canal «Sin
 * configurar» y el panel «Mensajes» vacío; da de alta el canal (los secretos no
 * se vuelven a mostrar, solo los 4 últimos del token); activa la sede con su
 * tope; el panel enseña su skeleton y su error con reintento; todo en
 * escritorio y a 390 px sin scroll horizontal. DX-575: activa el asistente de
 * la sede (opciones, días, bienvenida) y se conserva al recargar.
 *
 * Necesita la API de la rama (endpoints /whatsapp): la E2E del PR corre contra
 * la de main, así que este spec se verifica en local (informe de DX-126).
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `whatsapp-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.wa.${suffix}@example.com` };
const ACCESS_TOKEN = 'EAAGplaywrightTokenNoReal0000Zz98';
const phoneNumberId = `10${Date.now()}`.slice(0, 15);

let session: ApiSession;

/** El skeleton pulsa sin fin: `shot()` esperaría a que acabe su animación. */
async function loadingShot(page: Page, width: number): Promise<void> {
  const qaDir = process.env.E2E_QA_DIR;
  if (!qaDir) return;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${qaDir}/whatsapp-loading-${width}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica WhatsApp ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
});

for (const width of [1440, 390]) {
  test(`sin canal: «Sin configurar» y el panel vacío (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recordatorios`);
    const channel = page.getByRole('region', { name: 'WhatsApp Business' });
    await expect(channel.getByText('Sin configurar')).toBeVisible({ timeout: 15_000 });
    const panel = page.getByRole('region', { name: 'Mensajes' });
    await expect(panel.getByText('Aún no se han enviado recordatorios')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-empty', width);
  });
}

test('el ADMIN da de alta el canal: los secretos no vuelven a mostrarse', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/settings/recordatorios`);
  const channel = page.getByRole('region', { name: 'WhatsApp Business' });
  await channel.getByRole('button', { name: 'Configurar canal' }).click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Configurar WhatsApp Business' })).toBeVisible();

  // Validación en español antes de llegar a la API.
  await dialog.getByLabel('Phone number ID').fill(phoneNumberId);
  await dialog.getByRole('button', { name: 'Guardar canal' }).click();
  await expect(dialog.getByRole('alert')).toContainText('token de acceso, el app secret y el verify token');

  await dialog.getByLabel('Número de la clínica (opcional)').fill('+582125550101');
  await dialog.getByLabel('Token de acceso').fill(ACCESS_TOKEN);
  await dialog.getByLabel('App secret').fill('0123456789abcdef0123456789abcdef');
  await dialog.getByLabel('Verify token').fill(`verify-${suffix}`.padEnd(20, 'x'));
  await dialog.getByLabel('Tarifa por mensaje en USD (opcional)').fill('0.0080');
  await dialog.getByRole('button', { name: 'Guardar canal' }).click();
  await expect(dialog).toBeHidden();

  await expect(channel.getByText('Configurado')).toBeVisible();
  await expect(channel.getByText('•••• Zz98')).toBeVisible();
  await expect(page.getByText(ACCESS_TOKEN)).toHaveCount(0);

  // Ni la API lo devuelve.
  const res = await page.request.get(`${API_URL}/whatsapp/channel`, { headers: session.headers });
  expect(JSON.stringify(await res.json())).not.toContain(ACCESS_TOKEN);
});

for (const width of [1440, 390]) {
  test(`activa WhatsApp en la sede con tope mensual (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recordatorios`);
    const sedes = page.getByRole('region', { name: 'WhatsApp por sede' });
    await sedes.getByRole('button', { name: /Configurar WhatsApp de Sede principal/ }).click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog');
    await expectDialogInsideViewport(page, dialog);
    await dialog.getByLabel('Enviar recordatorios por WhatsApp').check();
    await dialog.getByLabel('Tope mensual de mensajes (opcional)').fill('0');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('El tope mensual debe ser un número entero');
    await dialog.getByLabel('Tope mensual de mensajes (opcional)').fill(width === 390 ? '300' : '500');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog).toBeHidden();
    await expect(sedes.getByText('Activo')).toBeVisible();
    await expect(sedes.getByText(width === 390 ? '300 al mes' : '500 al mes')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-configured', width);
  });
}

// DX-575: el asistente de la sede, con el canal ya configurado.
for (const width of [1440, 390]) {
  test(`activa el asistente de WhatsApp de la sede y se conserva al recargar (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recordatorios`);
    const section = page.getByRole('region', { name: 'Asistente de WhatsApp' });
    const row = section.getByRole('button', { name: /Configurar el asistente de Sede principal/ });
    await row.click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog');
    await expectDialogInsideViewport(page, dialog);
    await dialog.getByLabel('Contestar automáticamente').check();
    await dialog.getByLabel('Cambiar mi cita').check();
    // Una clínica nueva no tiene la reserva online encendida.
    await dialog.getByLabel('Pedir una cita').check();
    await expect(dialog.getByText('La reserva online está apagada')).toBeVisible();
    await shot(page, 'whatsapp-assistant-dialog', width);
    const violations = await axeInBothThemes(page, dialog);
    expect(violations.light, 'axe en claro').toEqual([]);
    expect(violations.dark, 'axe en oscuro').toEqual([]);

    // Sin días: el error junto a los días y no se guarda.
    const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    for (const day of days) await dialog.getByLabel(day, { exact: true }).uncheck();
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Elige al menos un día de atención.');
    await dialog.getByLabel('Sábado', { exact: true }).check();
    await dialog.getByLabel('Mensaje de bienvenida (opcional)').fill('Hola, gracias por escribirnos.');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    await expect(section.getByText('Activo', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(section.getByText('Confirmar mi cita, Cambiar mi cita, Pedir una cita')).toBeVisible();
    // En el teléfono va en la misma línea que lo que ofrece: sin ancla al principio.
    await expect(section.getByText(/Sábado, /)).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-assistant', width);
    await row.click();
    await expect(dialog.getByLabel('Mensaje de bienvenida (opcional)')).toHaveValue('Hola, gracias por escribirnos.');
  });
}

for (const width of [1440, 390]) {
  test(`panel «Mensajes»: skeleton al cargar y error con reintento (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    // En desarrollo React monta dos veces: TODAS las lecturas esperan a la
    // puerta y fallan mientras `failing`; el reintento ya pasa a la API.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let failing = true;
    await page.route('**/api/v1/whatsapp/stats', async (route) => {
      if (!failing) return route.continue();
      await gate;
      await route.fulfill({ status: 500, json: { statusCode: 500, message: 'Error interno' } });
    });
    await page.goto(`${origin}/settings/recordatorios`);
    const panel = page.getByRole('region', { name: 'Mensajes' });
    await expect(panel.locator('.animate-pulse').first()).toBeVisible({ timeout: 15_000 });
    await loadingShot(page, width);
    release();
    await expect(panel.getByRole('alert')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-error', width);
    failing = false;
    await panel.getByRole('button', { name: /intent|reintent/i }).click();
    await expect(panel.getByText('Aún no se han enviado recordatorios')).toBeVisible();
  });
}
