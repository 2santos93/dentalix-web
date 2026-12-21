import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { SEDE_TODAY_TZ, atSede, sedeDayFromToday } from './support/clock';
import { fillDate } from './support/dates';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { E2E_TODAY_REGION } from './support/regional';
import { API_URL } from './support/urls';

/**
 * e2e DX-192 · Libro de esterilización por autoclave.
 *
 * Una clínica nueva por corrida (sede en `SEDE_TODAY_TZ`, sin horario), con
 * asistente y odontóloga, el autoclave 1 de la sede que sigue la planilla de
 * papel (la próxima carga es la 125), un paciente y su cita de mañana.
 *  1. 390 px (móvil junto al autoclave) · asistente: libro vacío («Aún no hay
 *     cargas registradas»), «Registrar la primera» → la carga 125 con 6
 *     paquetes y químico correcto → en cuarentena → «Liberar».
 *  2. 1440 px · odontóloga: en la cita, «Paquetes usados» con el código
 *     S1-A1-125 → «Paquete de la carga 125 (…, liberada)»; la historia clínica
 *     del paciente lo muestra.
 *  3. 1440 px · asistente: exporta el libro del período en CSV.
 * axe en claro y oscuro en el libro, el formulario y la carga.
 *
 * Depende de dentalix-api#303: hasta que la API esté en main, este spec falla.
 */
const suffix = randomUUID().slice(0, 8);
const PASSWORD = 'Password123!';
const admin = { fullName: 'Dueña Esterilización', email: `ester.admin.${suffix}@example.com` };
const assistant = { fullName: 'Carla Méndez', email: `ester.asistente.${suffix}@example.com` };
const dentist = { fullName: 'Valentina Hernández', email: `ester.odonto.${suffix}@example.com` };
const ZONE = SEDE_TODAY_TZ;
const DAY = sedeDayFromToday(1, ZONE);
const CODE = 'S1-A1-125';

test.use({ timezoneId: ZONE });
test.describe.configure({ mode: 'serial' });

let session: ApiSession;
let patientId: string;
let patientName: string;

async function expectNoAxe(page: Page, where: string, scope = page.locator('main')) {
  const out = await axeInBothThemes(page, scope);
  expect(out.light, `axe (claro) en ${where}`).toEqual([]);
  expect(out.dark, `axe (oscuro) en ${where}`).toEqual([]);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  session = await registerClinicViaApi(request, {
    subdomain: `ester-${suffix}`,
    clinicName: `Clínica Esterilización ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password: PASSWORD,
    location: E2E_TODAY_REGION,
  });
  await addStaffViaApi(request, session, { ...assistant, role: 'ASSISTANT', password: PASSWORD });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password: PASSWORD });
  const schedule = await request.put(`${API_URL}/locations/schedule`, {
    headers: session.headers,
    data: { ranges: [] },
  });
  expect(schedule.ok(), await schedule.text()).toBeTruthy();
  // El autoclave venía de una planilla de papel: la próxima carga es la 125.
  await apiPost(request, session, '/sterilization/sterilizers', {
    name: 'Autoclave 1',
    brand: 'Euronda',
    nextLoadNumber: 125,
  });
  const staff = (await (await request.get(`${API_URL}/staff`, { headers: session.headers })).json()) as {
    userId: string;
    fullName: string;
  }[];
  const dentistId = staff.find((m) => m.fullName === dentist.fullName)!.userId;
  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Luisa',
    lastName: `Fernández${suffix.slice(0, 4)}`,
    docType: 'NATIONAL_ID',
    docNumber: `ES${suffix}`.slice(0, 20),
    sex: 'F',
    phone: '+58 414 555 0101',
  });
  patientId = patient.id;
  patientName = `Luisa Fernández${suffix.slice(0, 4)}`;
  const start = atSede(DAY, '10:00', ZONE);
  await apiPost(request, session, '/appointments', {
    patientId,
    providerId: dentistId,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
  });
});

test('390 px · la asistente registra la carga 125 junto al autoclave y la libera', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, session.origin, assistant.email, PASSWORD);
  await page.goto(`${session.origin}/inventory/esterilizacion`);
  await expect(page.getByRole('heading', { name: 'Esterilización', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Aún no hay cargas registradas')).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalScroll(page);
  await expectNoAxe(page, 'el libro vacío (390 px)');
  await shot(page, 'esterilizacion-vacio', 390);

  await page.getByRole('button', { name: 'Registrar la primera' }).click();
  const form = page.getByRole('dialog', { name: 'Nueva carga' });
  await expect(form.getByText(`Será la carga 125 (etiqueta ${CODE}).`)).toBeVisible({ timeout: 15_000 });
  await form.getByLabel('Programa', { exact: true }).fill('134 °C · 4 min (envuelto)');
  await form.getByLabel('Tiempo (min)', { exact: true }).fill('4');
  await form.getByLabel('Temperatura (°C)', { exact: true }).fill('134');
  await form.getByLabel('Presión (bar, opcional)', { exact: true }).fill('2,1');
  await form
    .getByRole('radiogroup', { name: /Parámetros físicos/ })
    .getByRole('radio', { name: 'Correcto' })
    .check();
  await form
    .getByRole('radiogroup', { name: /Indicador químico/ })
    .getByRole('radio', { name: 'Correcto' })
    .check();
  await form.getByLabel('Nº de paquetes', { exact: true }).fill('6');
  await form.getByLabel('Contenido', { exact: true }).fill('Kits de exodoncia, espejos y sondas');
  await expectDialogInsideViewport(page, form);
  await expectNoAxe(page, 'el formulario de la carga (390 px)', form);
  await shot(page, 'esterilizacion-nueva-carga', 390);
  await form.getByRole('button', { name: 'Registrar carga' }).click();
  await expect(form).toBeHidden({ timeout: 15_000 });

  const load = page.getByRole('dialog', { name: `Carga ${CODE}` });
  await expect(load.getByText('En cuarentena').first()).toBeVisible({ timeout: 15_000 });
  await expectNoAxe(page, 'la carga en cuarentena (390 px)', load);
  await shot(page, 'esterilizacion-carga', 390);
  await load.getByRole('button', { name: 'Liberar' }).click();
  await expect(load.getByText('Carga liberada.')).toBeVisible({ timeout: 15_000 });
  await expect(load.getByText('Liberada').first()).toBeVisible();
  await expect(load.getByRole('button', { name: 'Liberar' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(load).toBeHidden();

  const list = page.getByRole('list', { name: /Libro de esterilización/ });
  await expect(list).toContainText(CODE, { timeout: 15_000 });
  await expect(list).toContainText('Liberada');
  await expectNoHorizontalScroll(page);
  await shot(page, 'esterilizacion-libro', 390);
});

test('1440 px · la odontóloga anota el paquete en la cita y la historia clínica lo muestra', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, session.origin, dentist.email, PASSWORD);
  await page.goto(`${session.origin}/agenda`);
  await page.getByRole('button', { name: 'Día', exact: true }).click();
  await page.getByRole('button', { name: 'Columnas', exact: true }).click();
  await fillDate(page, 'Fecha', DAY);
  const card = page.getByTestId('day-column-appointment').filter({ hasText: patientName });
  await card.getByRole('button', { name: /Detalle de la cita/ }).click({ timeout: 30_000 });
  const sheet = page.getByRole('dialog', { name: patientName });
  await expect(sheet.getByRole('heading', { name: 'Paquetes usados' })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText('Sin paquetes anotados.')).toBeVisible({ timeout: 15_000 });

  // Un código de otra sede (o de otra clínica) no existe aquí.
  const code = sheet.getByLabel('Código de la etiqueta', { exact: true });
  await code.fill('S9-A1-125');
  await code.press('Enter');
  await expect(sheet.getByText('Ese código no es de una carga liberada de esta sede')).toBeVisible({ timeout: 15_000 });

  // Lo que teclea un lector: el código y Enter.
  await code.fill(CODE.toLowerCase());
  await sheet.getByLabel('Paquete (opcional)', { exact: true }).fill('Kit de exodoncia');
  await code.press('Enter');
  const used = sheet.getByRole('list', { name: 'Paquetes usados' });
  await expect(used).toContainText(/Paquete de la carga 125 \(\d{1,2}[/.]\d{1,2}\.?, liberada\)/, { timeout: 15_000 });
  await expect(used).toContainText(`${CODE} · Kit de exodoncia`);
  await expectNoAxe(page, 'los paquetes de la cita', sheet);
  await shot(page, 'esterilizacion-cita', 1440);
  await page.keyboard.press('Escape');

  await page.goto(`${session.origin}/patients/${patientId}?tab=clinical-history`);
  const section = page.getByRole('region', { name: 'Paquetes esterilizados usados' });
  await expect(section).toContainText(/Paquete de la carga 125 \(\d{1,2}[/.]\d{1,2}\.?, liberada\)/, {
    timeout: 30_000,
  });
  await expect(section).toContainText(CODE);
  await expectNoHorizontalScroll(page);
  await shot(page, 'esterilizacion-historia', 1440);
});

test('1440 px · la asistente exporta el libro del período en CSV', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, session.origin, assistant.email, PASSWORD);
  await page.goto(`${session.origin}/inventory/esterilizacion`);
  const table = page.getByRole('table', { name: /Libro de esterilización/ });
  await expect(table).toContainText(CODE, { timeout: 30_000 });
  await expect(table).toContainText('Liberada');
  await expectNoAxe(page, 'el libro (1440 px)');
  await shot(page, 'esterilizacion-libro', 1440);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^libro-esterilizacion-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('Código de la etiqueta');
  expect(csv).toContain(CODE);
  expect(csv).toContain('Paquetes usados en citas');
  await expectNoHorizontalScroll(page);
});
