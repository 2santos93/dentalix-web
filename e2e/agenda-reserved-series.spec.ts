import { test, expect, type Locator, type Page } from './support/test';
import { randomUUID } from 'node:crypto';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { sedeDayFromToday, SEDE_TZ } from './support/clock';
import { API_URL, tenantOrigin } from './support/urls';
import { fillDate, fillTime } from './support/dates';
import { shot } from './support/qa-shot';
import { wallInstant } from '../src/lib/time/wall-clock';

/**
 * e2e DX-471: reservados recurrentes, edición desde la agenda, hora de
 * liberación y hora en Semana, y «Agendar igualmente» desde pendientes.
 *
 * Clínica nueva por corrida: odontólogo «Luis Serie», recepción «Rita Serie»,
 * horario lun–vie 9–19, «Consulta de urgencia» (urgente) y «Limpieza», dos
 * pacientes. En serie:
 * 1. recepción crea «Urgencias» 15:00–15:30 los días de la semana de DAY,
 *    tres semanas, liberado a las 11:00; Día dice «se libera a las 11:00» y
 *    la cita urgente de las 15:00 se ve distinta del reservado; Semana pone
 *    la hora en el chip;
 * 2. con teclado, editar «este día y los siguientes» a 15:00–16:00;
 * 3. 390 px: la edición cabe sin scroll horizontal y se maneja con teclado;
 * 4. ADMIN, desde «Pendientes», ve el hueco «Reservado» de una «Limpieza» y
 *    la agenda con motivo.
 *
 * DAY es un laborable a 3 días o más: la liberación (11:00 de ese día) aún no
 * ha llegado, corra cuando corra.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `series-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.ser.${suffix}@example.com` };
const dentist = { fullName: 'Luis Serie', email: `luis.ser.${suffix}@example.com` };
const reception = { fullName: 'Rita Serie', email: `rita.ser.${suffix}@example.com` };
const lastName = `Serie${suffix}`.slice(0, 40);

function weekdayFrom(from: number): string {
  for (let n = from; ; n++) {
    const day = sedeDayFromToday(n);
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (weekday >= 1 && weekday <= 5) return day;
  }
}
const DAY = weekdayFrom(3);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const NEXT_WEEK = addDays(DAY, 7);
const UNTIL = addDays(DAY, 14);

let session: ApiSession;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Series ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
  const schedule = await request.put(`${API_URL}/locations/schedule`, {
    headers: session.headers,
    data: { ranges: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1140 })) },
  });
  expect(schedule.ok()).toBeTruthy();
  const urgent = await apiPost<{ id: string }>(request, session, '/appointment-types', {
    name: 'Consulta de urgencia',
    durationMinutes: 30,
    color: '#DC2626',
    isUrgent: true,
  });
  const cleaning = await apiPost<{ id: string }>(request, session, '/appointment-types', {
    name: 'Limpieza',
    durationMinutes: 30,
    color: '#16A34A',
  });
  const patients: string[] = [];
  for (const [firstName, doc] of [
    ['Camila', `SERC${suffix}`.slice(0, 20)],
    ['Bruno', `SERB${suffix}`.slice(0, 20)],
  ]) {
    const p = await apiPost<{ id: string }>(request, session, '/patients', {
      firstName,
      lastName,
      docType: 'NATIONAL_ID',
      docNumber: doc,
      sex: 'M',
    });
    patients.push(p.id);
  }
  const staff = await request.get(`${API_URL}/staff`, { headers: session.headers });
  const luis = ((await staff.json()) as { userId: string; fullName: string }[]).find(
    (m) => m.fullName === dentist.fullName,
  )!;
  // Una urgencia de Camila a las 15:00 de NEXT_WEEK: se ve junto al reservado.
  await apiPost(request, session, '/appointments', {
    patientId: patients[0],
    providerId: luis.userId,
    start: wallInstant(NEXT_WEEK, 15 * 60, SEDE_TZ).toISOString(),
    appointmentTypeId: urgent.id,
  });
  // Bruno espera una «Limpieza» en pendientes.
  await apiPost(request, session, '/waitlist', {
    patientId: patients[1],
    providerId: luis.userId,
    appointmentTypeId: cleaning.id,
  });
});

function column(page: Page): Locator {
  return page.locator(`[data-testid="day-column"][aria-label="${dentist.fullName}"]`);
}

async function openDay(page: Page, day: string) {
  await page.goto(`${origin}/agenda`);
  await page.getByRole('button', { name: 'Día', exact: true }).click();
  await fillDate(page, 'Fecha', day);
  // A 390 px el Día abre en «Lista»: los bloqueos se pintan en «Columnas».
  const columns = page.getByRole('button', { name: 'Columnas', exact: true });
  if (await columns.isVisible()) await columns.click();
  await expect(page.getByTestId('day-column').first()).toBeVisible({ timeout: 15_000 });
}

test('recepción crea un reservado semanal; Día dice cuándo se libera y Semana pone la hora', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, reception.email, password);
  await page.goto(`${origin}/agenda`);

  await page.getByRole('button', { name: 'Bloquear horario' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bloquear horario' });
  await dialog.getByLabel('Profesional', { exact: true }).selectOption({ label: dentist.fullName });
  await dialog.getByLabel('Motivo', { exact: true }).selectOption('RESERVED');
  await expect(dialog.getByRole('checkbox', { name: /Consulta de urgencia/ })).toBeChecked();
  await fillDate(dialog, 'Desde', DAY);
  await dialog.getByRole('checkbox', { name: 'Repetir cada semana' }).check();
  await fillDate(dialog, 'Repetir hasta (incluido)', UNTIL);
  await fillTime(dialog, 'Hora de inicio', '15:00');
  await fillTime(dialog, 'Hora de fin', '15:30');
  await fillTime(dialog, 'Liberar a partir de (opcional)', '11:00');
  await shot(page, 'DX-471-crear-serie', 1440);
  await dialog.getByRole('button', { name: 'Bloquear', exact: true }).click();
  // La urgencia de Camila cae en uno de los días: se confirma (no se toca).
  const confirm = page.getByRole('dialog', { name: 'Hay citas en ese horario' });
  await expect(confirm).toContainText('Hay 1 cita en ese horario', { timeout: 10_000 });
  await confirm.getByRole('button', { name: 'Bloquear igualmente' }).click();
  await expect(confirm).toBeHidden({ timeout: 10_000 });

  await openDay(page, NEXT_WEEK);
  await expect(
    column(page).getByRole('note', { name: /^Bloqueo: Urgencias · reservado · se libera a las 11:00/ }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Hueco reservado (p. ej. urgencias): libre para sus tipos de cita')).toBeVisible();
  await column(page)
    .getByRole('note', { name: /^Bloqueo: Urgencias/ })
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, 'DX-471-dia-reservado-y-urgencia', 1440);

  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  const chip = page.getByTestId('week-block-chip').filter({ hasText: 'Urgencias' }).first();
  await expect(chip).toContainText('15:00–15:30 · Urgencias', { timeout: 10_000 });
  await shot(page, 'DX-471-semana-chips', 1440);
});

test('con teclado: editar el reservado «este día y los siguientes» a 15:00–16:00', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, reception.email, password);
  await openDay(page, NEXT_WEEK);

  const label = column(page).getByRole('button', { name: /^Editar bloqueo: Urgencias/ });
  await label.focus();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Editar hueco reservado' });
  await expect(edit).toBeVisible();
  const series = edit.getByRole('radio', { name: 'Este día y los siguientes de la serie' });
  await edit.getByRole('radio', { name: 'Solo este día' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(series).toBeChecked();
  await expect(edit.getByRole('checkbox', { name: 'Lunes' })).toBeVisible({ timeout: 10_000 });
  await fillTime(edit, 'Hora de fin', '16:00');
  await shot(page, 'DX-471-editar-serie', 1440);
  await edit.getByRole('button', { name: 'Guardar cambios' }).focus();
  await page.keyboard.press('Enter');
  // La urgencia de las 15:00 queda debajo: pide confirmar.
  await expect(page.getByRole('dialog', { name: 'Hay citas en ese horario' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Guardar igualmente' }).click();
  await expect(page.getByText('Bloqueo actualizado.')).toBeVisible({ timeout: 10_000 });
  await expect(column(page).getByRole('note', { name: /15:00–16:00$/ })).toBeVisible({ timeout: 10_000 });
});

test('390 px: la edición del reservado cabe sin scroll horizontal y se maneja con teclado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, origin, reception.email, password);
  await openDay(page, UNTIL);
  // A 390 px se ve una columna: la de Luis (la agenda puede volver a elegir la
  // primera mientras carga: se reintenta).
  const luis = page
    .getByRole('group', { name: 'Profesional visible' })
    .getByRole('button', { name: dentist.fullName, exact: true });
  const label = page
    .getByRole('button', { name: /^Editar bloqueo: Urgencias/ })
    .filter({ visible: true })
    .first();
  await expect(async () => {
    await luis.click();
    await expect(label).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await label.focus();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Editar hueco reservado' });
  await expect(edit).toBeVisible();
  await expect(edit.getByRole('checkbox', { name: /Consulta de urgencia/ })).toBeChecked({ timeout: 10_000 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const inner = await edit.evaluate((el) => {
    const content = el.querySelector('.dlg-content') ?? el;
    return content.scrollWidth - content.clientWidth;
  });
  expect(inner).toBeLessThanOrEqual(0);
  await shot(page, 'DX-471-editar', 390);
  await page.keyboard.press('Escape');
  await expect(edit).toBeHidden();
  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(page.getByTestId('week-block-chip').filter({ hasText: 'Urgencias' }).first()).toContainText(
    /\d{2}:\d{2}–\d{2}:\d{2} · Urgencias/,
    { timeout: 10_000 },
  );
  await shot(page, 'DX-471-semana', 390);
});

test('ADMIN, desde «Pendientes»: el hueco «Reservado» de una «Limpieza» se agenda igualmente con motivo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await openDay(page, UNTIL);
  const panel = page.getByRole('complementary', { name: 'Pendientes por agendar' });
  const entry = panel.getByTestId('waitlist-entry').filter({ hasText: `Bruno ${lastName}` });
  await entry.getByRole('button', { name: `Buscar hueco para Bruno ${lastName}` }).click();
  const search = page.getByRole('dialog', { name: `Buscar hueco para Bruno ${lastName}` });
  await fillDate(search, 'Hasta', UNTIL);
  await fillDate(search, 'Desde', UNTIL);
  await search.getByRole('button', { name: 'Buscar' }).click();
  const reserved = search.getByTestId('opening').filter({ has: page.getByTestId('opening-reserved') });
  await expect(reserved).toHaveCount(1, { timeout: 10_000 });
  await expect(reserved).toContainText('15:00');
  await shot(page, 'DX-471-pendientes-reservado', 1440);
  await reserved.getByRole('button', { name: /hueco reservado\)$/ }).click();
  const override = search.getByTestId('openings-override');
  await override.getByLabel('Motivo (obligatorio)').fill('Solo puede a esta hora');
  await shot(page, 'DX-471-pendientes-motivo', 1440);
  await override.getByRole('button', { name: 'Agendar igualmente' }).click();
  await expect(search).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText(/^Cita agendada: Bruno/)).toBeVisible();
});
