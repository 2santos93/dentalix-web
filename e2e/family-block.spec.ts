import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { atSede, sedeDayFromToday } from './support/clock';
import { fillDate } from './support/dates';
import {
  expectDialogInsideViewport,
  expectNoHorizontalOverflowInDialog,
  expectNoHorizontalScroll,
} from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL } from './support/urls';

/**
 * e2e DX-563 — citas del grupo familiar en un paso.
 *
 * 1. Ficha de la madre › «Agendar también a…»: ella y su hijo, 30 min cada uno,
 *    con un solo profesional: huecos seguidos de 60 min; un clic crea las dos
 *    citas (comprobado por API). Un paciente ajeno a la familia no se ofrece.
 * 2. Desde una cita de la madre en la agenda, con un segundo profesional libre:
 *    el hijo a la vez que ella; la cita de la madre no se mueve.
 *
 * A 1440 y 390 px (y el diálogo a 320), claro y oscuro (axe).
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
const SEARCH_DAY = sedeDayFromToday(2);
const ANCHOR_DAY = sedeDayFromToday(4);
const MINUTES = 60_000;

interface Clinic {
  session: ApiSession;
  email: string;
  motherId: string;
  sonId: string;
  lastName: string;
  typeId: string;
}

interface CreatedAppointment {
  id: string;
  patientId: string;
  providerId: string;
  start: string;
  end: string;
  status: string;
  familyBlockId?: string | null;
}

const ADMIN = 'Dra. Ana Titular';
const SECOND = 'Dr. Luis Segundo';

async function newClinic(request: APIRequestContext, tag: string): Promise<Clinic> {
  const email = `dx563.${tag}.${suffix}@example.com`;
  const session = await registerClinicViaApi(request, {
    subdomain: `test-dx563-${tag}-${suffix}`.slice(0, 40),
    clinicName: `Clinica Familia ${tag} ${suffix}`,
    fullName: ADMIN,
    email,
    password,
  });
  // Abierta los siete días: el día buscado puede caer en fin de semana.
  const schedule = await request.put(`${API_URL}/locations/schedule`, {
    headers: session.headers,
    data: { ranges: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 8 * 60, endMinute: 18 * 60 })) },
  });
  expect(schedule.ok(), await schedule.text()).toBeTruthy();
  await addStaffViaApi(request, session, {
    fullName: SECOND,
    email: `dx563.${tag}.2.${suffix}@example.com`,
    role: 'DENTIST',
    password,
  });
  const { id: typeId } = await apiPost<{ id: string }>(request, session, '/appointment-types', {
    name: 'Control familiar',
    durationMinutes: 30,
    color: '#7C3AED',
  });
  // Un apellido ancho y sin espacios, siempre el mismo: con uno al azar, el
  // desborde a 320 px salía unas veces sí y otras no.
  const lastName = `Rojas${'W'.repeat(25)}`;
  const patient = (firstName: string, birthDate: string, surname = lastName) =>
    apiPost<{ id: string }>(request, session, '/patients', {
      firstName,
      lastName: surname,
      docType: 'NATIONAL_ID',
      docNumber: `F${randomUUID().replace(/-/g, '')}`.slice(0, 20),
      sex: 'F',
      birthDate,
    });
  const { id: motherId } = await patient('Claudia', '1985-01-01');
  const { id: sonId } = await patient('Tomás', '2016-04-10');
  await patient('Ajena', '1990-01-01', 'Vecina');
  await apiPost(request, session, `/patients/${sonId}/responsible-parties`, {
    responsiblePatientId: motherId,
    relationship: 'MOTHER',
    isPayer: true,
    receivesNotices: true,
  });
  return { session, email, motherId, sonId, lastName, typeId };
}

async function getAppointment(request: APIRequestContext, clinic: Clinic, id: string): Promise<CreatedAppointment> {
  const res = await request.get(`${API_URL}/appointments/${id}`, { headers: clinic.session.headers });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as CreatedAppointment;
}

/** Pulsa «Agendar» en un hueco y devuelve lo que creó la API. */
async function book(
  page: Page,
  button: Locator,
): Promise<{ familyBlockId: string; appointments: CreatedAppointment[] }> {
  const response = page.waitForResponse(
    (res) => res.request().method() === 'POST' && new URL(res.url()).pathname.endsWith('/family-block/confirm'),
  );
  await button.click();
  const res = await response;
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { familyBlockId: string; appointments: CreatedAppointment[] };
}

/** El diálogo con huecos: dentro de la pantalla, sin scroll horizontal (también a 320) y axe en los dos temas. */
async function checkLayout(page: Page, dialog: Locator, name: string, width: number) {
  await expectDialogInsideViewport(page, dialog);
  await expectNoHorizontalScroll(page);
  await expectNoHorizontalOverflowInDialog(dialog);
  const violations = await axeInBothThemes(page, dialog, (scheme) => shot(page, `${name}-${scheme}`, width));
  expect(violations.light, 'axe en claro').toEqual([]);
  expect(violations.dark, 'axe en oscuro').toEqual([]);
  if (width !== 390) return;
  await page.setViewportSize({ width: 320, height: 640 });
  await expectDialogInsideViewport(page, dialog);
  await expectNoHorizontalOverflowInDialog(dialog);
  await page.setViewportSize({ width, height: 844 });
}

for (const width of [1440, 390] as const) {
  test(`${width} px: madre e hijo seguidos desde la ficha y a la vez desde la cita`, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const clinic = await newClinic(request, `f${width}`);
    const { origin } = clinic.session;
    const son = `Tomás ${clinic.lastName}`;
    const mother = `Claudia ${clinic.lastName}`;
    await loginAs(page, origin, clinic.email, password);

    // --- 1. Desde la ficha: seguidas con un profesional ---
    await page.goto(`${origin}/patients/${clinic.motherId}`);
    const family = page.getByRole('region', { name: 'Responsable y familia' });
    await family.getByRole('button', { name: 'Agendar también a…' }).click({ timeout: 15_000 });
    const fromRecord = page.getByRole('dialog', { name: 'Agendar a la familia' });
    await expect(fromRecord.getByTestId('family-candidate')).toHaveCount(2, { timeout: 15_000 });
    await expect(fromRecord.getByText(/Ajena/)).toHaveCount(0);
    await expect(fromRecord.getByRole('checkbox', { name: mother })).toBeChecked();
    await fromRecord.getByRole('checkbox', { name: son }).check();
    for (const name of [mother, son]) {
      await fromRecord.getByLabel(`Tipo de cita de ${name}`).selectOption(clinic.typeId);
    }
    await fromRecord.getByRole('checkbox', { name: ADMIN }).check();
    await fromRecord.getByRole('checkbox', { name: SECOND }).uncheck();
    await fillDate(fromRecord, 'Desde', SEARCH_DAY);
    await fillDate(fromRecord, 'Hasta', SEARCH_DAY);
    await fromRecord.getByRole('button', { name: 'Buscar huecos' }).click();
    const consecutive = fromRecord.getByTestId('family-consecutive');
    await expect(consecutive.getByTestId('family-option').first()).toBeVisible({ timeout: 15_000 });
    // Con un solo profesional no puede ser a la vez, y se dice por qué.
    await expect(fromRecord.getByTestId('family-parallel').getByTestId('family-option')).toHaveCount(0);
    await expect(fromRecord.getByTestId('family-parallel')).toContainText('hacen falta 2 profesionales');
    await checkLayout(page, fromRecord, 'familia-seguidas', width);

    const block = await book(page, consecutive.getByRole('button', { name: /^Agendar seguidas/ }).first());
    await expect(fromRecord).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByText(/^2 citas agendadas el /)).toBeVisible();
    const [first, second] = [...block.appointments].sort((a, b) => a.start.localeCompare(b.start));
    expect(new Set([first.patientId, second.patientId])).toEqual(new Set([clinic.motherId, clinic.sonId]));
    expect(second.start).toBe(first.end);
    expect(Date.parse(second.end) - Date.parse(first.start)).toBe(60 * MINUTES);
    expect(second.providerId).toBe(first.providerId);
    for (const { id } of block.appointments) {
      expect((await getAppointment(request, clinic, id)).familyBlockId).toBe(block.familyBlockId);
    }

    // --- 2. Desde una cita de la madre: el hijo a la vez, con el otro profesional ---
    const start = atSede(ANCHOR_DAY, '10:00');
    const anchor = await apiPost<CreatedAppointment>(request, clinic.session, '/appointments', {
      patientId: clinic.motherId,
      providerId: first.providerId,
      appointmentTypeId: clinic.typeId,
      start: start.toISOString(),
      end: new Date(start.getTime() + 30 * MINUTES).toISOString(),
    });
    await page.goto(`${origin}/agenda`);
    await page.getByRole('button', { name: 'Día', exact: true }).click();
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await fillDate(page, 'Fecha', ANCHOR_DAY);
    await page
      .getByRole('button', { name: /Detalle de la cita/ })
      .filter({ visible: true })
      .first()
      .click({ timeout: 15_000 });
    const sheet = page.getByRole('dialog', { name: mother });
    await sheet.getByRole('button', { name: 'Agendar también a…' }).click({ timeout: 15_000 });
    const fromAppointment = page.getByRole('dialog', { name: 'Agendar también a…' });
    await expect(fromAppointment.getByTestId('family-candidate')).toHaveCount(1, { timeout: 15_000 });
    // El hijo ya tiene la cita del bloque anterior.
    await expect(fromAppointment.getByTestId('family-candidate')).toContainText('Próxima cita:');
    await fromAppointment.getByRole('checkbox', { name: son }).check();
    await fromAppointment.getByLabel(`Tipo de cita de ${son}`).selectOption(clinic.typeId);
    await expect(fromAppointment.getByRole('checkbox', { name: ADMIN })).toBeChecked();
    await fromAppointment.getByRole('checkbox', { name: SECOND }).check();
    await fromAppointment.getByRole('button', { name: 'Buscar huecos' }).click();
    const parallel = fromAppointment.getByTestId('family-parallel');
    await expect(parallel.getByTestId('family-option')).toHaveCount(1, { timeout: 15_000 });
    await expect(fromAppointment.getByTestId('family-consecutive').getByText('Junto a la cita').first()).toBeVisible();
    await checkLayout(page, fromAppointment, 'familia-a-la-vez', width);

    const joined = await book(page, parallel.getByRole('button', { name: /^Agendar a la vez/ }));
    await expect(fromAppointment).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByText(/^1 cita agendada el /)).toBeVisible();
    expect(joined.appointments).toHaveLength(1);
    expect(joined.appointments[0]).toMatchObject({ patientId: clinic.sonId, start: anchor.start, end: anchor.end });
    expect(joined.appointments[0].providerId).not.toBe(anchor.providerId);
    expect(await getAppointment(request, clinic, anchor.id)).toMatchObject({
      start: anchor.start,
      providerId: anchor.providerId,
      status: 'SCHEDULED',
      familyBlockId: joined.familyBlockId,
    });
    await expectNoHorizontalScroll(page);
  });
}
