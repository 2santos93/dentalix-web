import { randomUUID } from 'node:crypto';
import { test, expect, type Locator, type Page } from './support/test';
import { apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { fillDate } from './support/dates';
import { atSede, sedeDayFromToday } from './support/clock';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-565-quater: el wa.me de la confirmación de la cita sigue la regla de
 * destinatario del WhatsApp (DX-126-ter, la aplica la API):
 * 1. paciente adulto: su teléfono, sin texto auxiliar (no cambia nada);
 * 2. menor con responsable de avisos con móvil: abre el de la madre y lo dice;
 * 3. menor con responsable sin móvil: sin wa.me, dice por qué; copiar sigue;
 * 4. menor sin responsable: el teléfono de su ficha.
 * Y Ajustes › Mensajes: la variante «Al responsable de un menor» de la
 * confirmación, que sale en el wa.me de la madre.
 *
 * Necesita la API de la rama (`whatsappRecipient` y la clave
 * `appointment-confirmation-guardian`): la E2E del PR corre contra la de main,
 * así que este spec se verifica en local.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `waconf-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.waconf.${suffix}@example.com` };
const MOM_MOBILE = '584249876543';
const OWN_PHONE = '584145550101';
const lastName = `Confirma${suffix}`.slice(0, 30);
const apptDay = sedeDayFromToday(2);
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

let session: ApiSession;

async function openConfirmation(page: Page, time: string): Promise<Locator> {
  await page.goto(`${origin}/agenda`);
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Día', exact: true }).click();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await fillDate(page, 'Fecha', apptDay);
  const open = page.getByRole('button', { name: new RegExp(`Detalle de la cita de ${time}`) }).first();
  await expect(open).toBeVisible({ timeout: 10_000 });
  await open.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^(Enviar|Reenviar) confirmación$/ }).click();
  await expect(sheet.getByLabel('Enlace de confirmación')).toHaveValue(/\/confirmar\/[A-Za-z0-9_-]{43}$/, {
    timeout: 10_000,
  });
  return sheet;
}

async function waMessage(sheet: Locator, phone: string): Promise<string> {
  const href = (await sheet.getByRole('link', { name: /Abrir WhatsApp/ }).getAttribute('href')) ?? '';
  expect(href.startsWith(`https://wa.me/${phone}?text=`), href).toBe(true);
  return decodeURIComponent(href.split('?text=')[1]);
}

async function expectNoViolations(page: Page, scope: Locator, name: string) {
  const violations = await axeInBothThemes(page, scope);
  expect.soft(violations.light, `${name} claro`).toEqual([]);
  expect.soft(violations.dark, `${name} oscuro`).toEqual([]);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Confirma ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  const staff = (await (await request.get(`${API_URL}/staff`, { headers: session.headers })).json()) as {
    userId: string;
  }[];
  await request.put(`${API_URL}/locations/schedule`, { headers: session.headers, data: { ranges: [] } });

  async function patientWithAppointment(
    firstName: string,
    doc: string,
    birthDate: string,
    phone: string | null,
    responsible: Record<string, unknown> | null,
    time: string,
  ) {
    const patient = await apiPost<{ id: string }>(request, session, '/patients', {
      firstName,
      lastName,
      docType: 'NATIONAL_ID',
      docNumber: `${doc}${suffix}`.slice(0, 20),
      sex: 'F',
      birthDate,
      ...(phone ? { phone } : {}),
    });
    if (responsible) {
      await apiPost(request, session, `/patients/${patient.id}/responsible-parties`, {
        relationship: 'MOTHER',
        isPayer: true,
        ...responsible,
      });
    }
    const [h, m] = time.split(':').map(Number);
    await apiPost(request, session, '/appointments', {
      patientId: patient.id,
      providerId: staff[0].userId,
      start: atSede(apptDay, time).toISOString(),
      end: atSede(apptDay, `${String(h).padStart(2, '0')}:${String(m + 30).padStart(2, '0')}`).toISOString(),
    });
  }

  await patientWithAppointment('Ana', 'WCA', '1985-01-01', '+58 414 555 0101', null, '09:00');
  await patientWithAppointment(
    'Sofía',
    'WCB',
    '2016-04-10',
    '+58 414 555 0101',
    { fullName: 'María González', phone: '+58 424 987 6543' },
    '10:00',
  );
  await patientWithAppointment(
    'Mateo',
    'WCC',
    '2017-03-03',
    '+58 414 555 0101',
    { fullName: 'Carmen Díaz', email: 'carmen@example.com' },
    '11:00',
  );
  await patientWithAppointment('Luis', 'WCD', '2018-02-11', '+58 414 555 0101', null, '12:00');
});

test('1. adulto: «Abrir WhatsApp» a su teléfono, sin texto auxiliar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  const sheet = await openConfirmation(page, '09:00');
  expect(await waMessage(sheet, OWN_PHONE)).toMatch(/^Hola Ana, te recordamos tu cita/);
  await expect(sheet.getByTestId('confirmation-whatsapp-recipient')).toHaveCount(0);
  await expect(sheet.getByTestId('confirmation-whatsapp-unavailable')).toHaveCount(0);
});

test('2. menor con responsable con móvil: abre el WhatsApp de la madre y lo dice', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const sheet = await openConfirmation(page, '10:00');
    expect(await waMessage(sheet, MOM_MOBILE)).toMatch(/^Hola Sofía, te recordamos tu cita/);
    const hint = sheet.getByTestId('confirmation-whatsapp-recipient');
    await expect(hint).toHaveText('El mensaje se abre en el WhatsApp de María, quien recibe los avisos del paciente.');
    await expect(sheet.getByRole('link', { name: /Abrir WhatsApp/ })).toHaveAttribute(
      'aria-describedby',
      (await hint.getAttribute('id'))!,
    );
    await expectNoHorizontalScroll(page);
    await hint.scrollIntoViewIfNeeded();
    await shot(page, 'confirmacion-responsable', viewport.width);
    await expectNoViolations(page, sheet, `responsable ${viewport.width}`);
    await page.keyboard.press('Escape');
  }
});

test('3. menor con responsable sin móvil: sin wa.me y por qué; copiar sigue', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const sheet = await openConfirmation(page, '11:00');
    await expect(sheet.getByRole('link', { name: /Abrir WhatsApp/ })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: /Abrir WhatsApp/ })).toBeDisabled();
    await expect(sheet.getByTestId('confirmation-whatsapp-unavailable')).toHaveText(
      'Carmen, quien recibe los avisos del paciente, no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables. También puedes copiar el enlace.',
    );
    await expect(sheet.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
    await expectNoHorizontalScroll(page);
    await sheet.getByTestId('confirmation-whatsapp-unavailable').scrollIntoViewIfNeeded();
    await shot(page, 'confirmacion-responsable-sin-movil', viewport.width);
    await expectNoViolations(page, sheet, `sin móvil ${viewport.width}`);
    await page.keyboard.press('Escape');
  }
});

test('4. menor sin responsable: el teléfono de su ficha', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  const sheet = await openConfirmation(page, '12:00');
  expect(await waMessage(sheet, OWN_PHONE)).toMatch(/^Hola Luis, te recordamos tu cita/);
  await expect(sheet.getByTestId('confirmation-whatsapp-recipient')).toHaveCount(0);
});

test('Mensajes: la variante al responsable de la confirmación se edita en su pestaña y sale en el wa.me de la madre', async ({
  page,
}) => {
  await loginAs(page, origin, admin.email, password);
  const openEditor = async () => {
    await page.goto(`${origin}/settings/mensajes`);
    await expect(page.getByTestId('message-templates-list')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Editar «Confirmación de cita por WhatsApp»' }).click();
    const dialog = page.getByRole('dialog', { name: 'Confirmación de cita por WhatsApp' });
    await dialog.getByRole('tab', { name: 'Al responsable de un menor' }).click();
    return { dialog, panel: dialog.getByRole('tabpanel', { name: 'Al responsable de un menor' }) };
  };
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const { dialog, panel } = await openEditor();
    await expect(page.getByTestId('message-status-appointment-confirmation-guardian')).toContainText(
      'Al responsable de un menor',
    );
    await expect(panel.getByRole('button', { name: 'Insertar {responsable}' })).toBeVisible();
    await expect(panel.getByText('Si toca, se añaden detrás el cuestionario de salud')).toBeVisible();
    await expectDialogInsideViewport(page, dialog);
    await shot(page, 'mensajes-confirmacion-responsable', viewport.width);
    await expectNoViolations(page, dialog, `mensajes ${viewport.width}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  const { dialog, panel } = await openEditor();
  await panel
    .getByLabel('Texto del mensaje', { exact: true })
    .fill('Hola {responsable}, te recordamos la cita de {paciente} el {fecha}. Confírmala aquí: {enlace}');
  await expect(panel.getByText(/Hola Carlos, te recordamos la cita de Ana el/)).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Texto guardado.')).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('message-status-appointment-confirmation-guardian')).toContainText('Personalizado');

  const sheet = await openConfirmation(page, '10:00');
  expect(await waMessage(sheet, MOM_MOBILE)).toMatch(/^Hola María, te recordamos la cita de Sofía el /);
  await page.keyboard.press('Escape');
  // El adulto sigue con el de siempre.
  const adult = await openConfirmation(page, '09:00');
  expect(await waMessage(adult, OWN_PHONE)).toMatch(/^Hola Ana, te recordamos tu cita/);
});
