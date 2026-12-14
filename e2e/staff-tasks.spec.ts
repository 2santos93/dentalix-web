import { randomUUID } from 'node:crypto';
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
 * e2e DX-201 · Tareas internas dentro de «Pendientes».
 *
 * Una clínica nueva por corrida (sede en `SEDE_TODAY_TZ`, sin horario), con
 * odontóloga y recepción, un paciente y su cita de mañana con la odontóloga.
 *  1. 1440 px · recepción: en la Agenda abre la cita, «Nueva tarea» para la
 *     odontóloga («Llamar con el resultado de la radiografía», prioridad
 *     alta); la tarea sale en el detalle de la cita y la cita lleva su icono.
 *     Su bandeja «Mías» está vacía («No tienes tareas pendientes»).
 *  2. 1440 y 390 px · odontóloga: el contador de la cabecera dice 1; en
 *     «Tareas › Mías» la ve, la abre, añade una nota y la marca como hecha;
 *     el contador baja a 0 y la tarea sale en «Completadas».
 *  3. La ficha del paciente: la pestaña «Tareas» con la tarea completada.
 * axe en claro y oscuro en la bandeja, el detalle y el alta.
 */
const suffix = randomUUID().slice(0, 8);
const PASSWORD = 'Password123!';
const admin = { fullName: 'Dueña Tareas', email: `tareas.admin.${suffix}@example.com` };
const dentist = { fullName: 'Carmen Rojas', email: `tareas.dentist.${suffix}@example.com` };
const reception = { fullName: 'Rita Mostrador', email: `tareas.recepcion.${suffix}@example.com` };
const ZONE = SEDE_TODAY_TZ;
const TITLE = 'Llamar con el resultado de la radiografía';
const NOTE = 'Llamé a la paciente: viene el viernes a recogerla.';
const DAY = sedeDayFromToday(1, ZONE);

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
    subdomain: `tareas-${suffix}`,
    clinicName: `Clínica Tareas ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password: PASSWORD,
    location: E2E_TODAY_REGION,
  });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password: PASSWORD });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password: PASSWORD });
  const schedule = await request.put(`${API_URL}/locations/schedule`, {
    headers: session.headers,
    data: { ranges: [] },
  });
  expect(schedule.ok(), await schedule.text()).toBeTruthy();
  const staff = (await (await request.get(`${API_URL}/staff`, { headers: session.headers })).json()) as {
    userId: string;
    fullName: string;
  }[];
  const dentistId = staff.find((m) => m.fullName === dentist.fullName)!.userId;
  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Luisa',
    lastName: `Fernández${suffix.slice(0, 4)}`,
    docType: 'NATIONAL_ID',
    docNumber: `TA${suffix}`.slice(0, 20),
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

test('1440 px · recepción crea desde la cita la tarea de la odontóloga', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, session.origin, reception.email, PASSWORD);

  // Su bandeja, vacía.
  await page.goto(`${session.origin}/tareas`);
  await expect(page.getByRole('heading', { name: 'Tareas', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No tienes tareas pendientes')).toBeVisible({ timeout: 15_000 });
  await shot(page, 'tareas-vacio', 1440);

  // La cita de mañana, en la Agenda (Día · columnas).
  await page.goto(`${session.origin}/agenda`);
  await page.getByRole('button', { name: 'Día', exact: true }).click();
  await page.getByRole('button', { name: 'Columnas', exact: true }).click();
  await fillDate(page, 'Fecha', DAY);
  const card = page.getByTestId('day-column-appointment').filter({ hasText: patientName });
  await card.getByRole('button', { name: /Detalle de la cita/ }).click({ timeout: 30_000 });
  const sheet = page.getByRole('dialog', { name: patientName });
  await expect(sheet.getByRole('heading', { name: 'Tareas de la cita' })).toBeVisible();
  await expect(sheet.getByText('Sin tareas abiertas.')).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole('button', { name: 'Nueva tarea' }).click();

  const form = page.getByRole('dialog', { name: 'Nueva tarea' });
  await expect(form.getByText(/no escribas diagnósticos/)).toBeVisible();
  await expect(
    form.getByLabel('Responsable', { exact: true }).locator('option', { hasText: dentist.fullName }),
  ).toHaveCount(1, {
    timeout: 15_000,
  });
  await form.getByLabel('Qué hay que hacer', { exact: true }).fill(TITLE);
  await form.getByLabel('Responsable', { exact: true }).selectOption({ label: `${dentist.fullName} · Odontólogos` });
  await form.getByRole('radio', { name: 'Alta' }).click();
  await expectNoAxe(page, 'el alta de la tarea', form);
  await expectDialogInsideViewport(page, form);
  await shot(page, 'tareas-nueva-desde-cita', 1440);
  await form.getByRole('button', { name: 'Crear tarea' }).click();
  await expect(form).toBeHidden({ timeout: 15_000 });

  await expect(sheet.getByRole('button', { name: new RegExp(TITLE) })).toBeVisible({ timeout: 15_000 });
  await shot(page, 'tareas-detalle-cita', 1440);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  // El icono de la cita con su tarea abierta.
  await expect(card.getByTestId('appointment-task-chip')).toBeVisible({ timeout: 15_000 });
  await expect(card.getByTestId('appointment-task-chip')).toContainText('1');
  await expectNoHorizontalScroll(page);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`${viewport.width} px · la odontóloga la ve en el contador y en «Mías», la anota y la cierra`, async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    // La segunda pasada (390 px) reabre la tarea por la API para repetir el caso.
    if (viewport.width === 390) {
      const tasks = (await (
        await request.get(`${API_URL}/tasks?status=DONE&patientId=${patientId}`, { headers: session.headers })
      ).json()) as { items: { id: string }[] };
      for (const t of tasks.items) {
        const res = await request.post(`${API_URL}/tasks/${t.id}/reopen`, { headers: session.headers });
        expect(res.ok(), await res.text()).toBeTruthy();
      }
    }
    await page.setViewportSize(viewport);
    await loginAs(page, session.origin, dentist.email, PASSWORD);
    await page.goto(`${session.origin}/dashboard`);
    const phone = viewport.width === 390;
    // En el teléfono el contador es «Tareas» del menú de cuenta, con una marca
    // sobre el avatar; en escritorio, el botón de la barra lateral.
    const account = page.getByRole('button', { name: /Cuenta/ }).filter({ visible: true });
    const accountItem = page.getByTestId('tasks-account-item');
    const sidebarCounter = page.getByTestId('tasks-header-button').filter({ visible: true });
    const expectCount = async (name: string) => {
      if (!phone) return expect(sidebarCounter).toHaveAccessibleName(name, { timeout: 30_000 });
      // En el menú, «Tareas» se ve y el resumen es texto para lectores.
      const itemName = new RegExp(`^${name.replace(': ', ' ?: ')}$`);
      await expect(async () => {
        // Cerrado antes de abrir: un segundo clic sobre el avatar lo cerraría.
        await page.keyboard.press('Escape');
        await account.click();
        await expect(accountItem).toHaveAccessibleName(itemName, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    };
    if (phone) {
      await expect(page.getByTestId('tasks-avatar-dot')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('tasks-header-button').filter({ visible: true })).toHaveCount(0);
    }
    await expectCount('Tareas: 1 tarea pendiente');
    if (phone) {
      await expectNoAxe(page, 'el menú de cuenta con «Tareas»', page.getByRole('menu'));
      await shot(page, 'tareas-menu-cuenta', 390);
    }
    // «Mis tareas» en «Pendientes» de Inicio.
    await expect(page.getByTestId('pending-staff-tasks-value')).toHaveText('1', { timeout: 30_000 });
    await (phone ? accountItem : sidebarCounter).click();

    await expect(page.getByRole('heading', { name: 'Tareas', level: 1 })).toBeVisible({ timeout: 30_000 });
    const list =
      viewport.width === 390
        ? page.getByRole('list', { name: 'Mis tareas' })
        : page.getByRole('table', { name: 'Mis tareas' });
    await expect(list).toContainText(TITLE, { timeout: 15_000 });
    await expect(list).toContainText('Prioridad alta');
    await expectNoHorizontalScroll(page);
    await expectNoAxe(page, `la bandeja (${viewport.width} px)`);
    await shot(page, 'tareas-mias', viewport.width);

    await list.getByText(TITLE).first().click();
    const detail = page.getByRole('dialog', { name: TITLE });
    await expect(detail).toContainText(patientName, { timeout: 15_000 });
    await expect(detail).toContainText(dentist.fullName);
    await detail.getByLabel('Añadir una nota', { exact: true }).fill(NOTE);
    await detail.getByRole('button', { name: 'Añadir nota' }).click();
    await expect(detail.getByTestId('staff-task-notes')).toContainText(NOTE, { timeout: 15_000 });
    await expect(detail.getByTestId('staff-task-notes')).toContainText(dentist.fullName);
    await expectDialogInsideViewport(page, detail);
    await expectNoAxe(page, `el detalle (${viewport.width} px)`, detail);
    await shot(page, 'tareas-detalle', viewport.width);

    await detail.getByRole('button', { name: 'Marcar como hecha' }).click();
    await expect(detail.getByText('Tarea cerrada.')).toBeVisible({ timeout: 15_000 });
    await expect(detail.getByRole('button', { name: 'Reabrir' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();

    await expectCount('Tareas: Sin tareas pendientes');
    if (phone) {
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('tasks-avatar-dot')).toHaveCount(0);
    }
    await expect(page.getByText('No tienes tareas pendientes')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('tab', { name: 'Completadas' }).click();
    await expect(page.getByText(TITLE).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
    await expectNoHorizontalScroll(page);
    await shot(page, 'tareas-completadas', viewport.width);
  });
}

test('390 px · la ficha del paciente lista sus tareas en «Tareas»', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, session.origin, reception.email, PASSWORD);
  await page.goto(`${session.origin}/patients/${patientId}?tab=tasks`);
  const panel = page.locator('#tabpanel-tasks');
  await expect(panel.getByRole('heading', { name: 'Tareas' })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText('No hay tareas abiertas para este paciente')).toBeVisible({ timeout: 15_000 });
  await panel.getByRole('radio', { name: 'Completadas' }).click();
  await expect(panel.getByText(TITLE)).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalScroll(page);
  await expectNoAxe(page, 'la pestaña Tareas de la ficha', panel);
  await shot(page, 'tareas-ficha', 390);
});
