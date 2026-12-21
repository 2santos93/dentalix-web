import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { test, expect, type APIRequestContext, type Page } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes, axeViolations } from './support/axe';
import { atSede, sedeWeekdayFromToday } from './support/clock';
import { E2E_DATABASE_URL } from './support/db';
import { expectDialogInsideViewport, expectNoHorizontalScroll, expectNoHorizontalScrollIn } from './support/layout';
import { linkFromMail, mailMark } from './support/mail';
import { shot } from './support/qa-shot';
import { API_URL } from './support/urls';

/**
 * e2e DX-171 — Encuesta de satisfacción tras la visita, sin mocks, en una
 * clínica nueva (la dueña ADMIN y una recepcionista):
 *  1. ADMIN la activa en la sede principal desde Ajustes › Encuesta de
 *     satisfacción (email y WhatsApp, 1 h, todo el día, enlace de reseña);
 *     sin canales → error junto a los canales. Persiste al recargar. 1440 y 390.
 *  2. Una visita atendida hace 2 h recibe el email (el barrido de la cola se
 *     encola con psql: corre cada 15 min); el paciente abre /s/<token> a 390,
 *     pone un 3 con comentario y ve las gracias y el enlace de reseña. El mismo
 *     enlace después: «ya respondida»; uno inventado: «Enlace no válido».
 *  3. Reportes › Satisfacción (ADMIN): NPS −100 y el comentario sin el nombre
 *     del paciente, a 1440 y 390. Recepción no ve la pestaña.
 * Las fechas de la visita y de la activación se mueven con psql (no hay
 * endpoint): sin E2E_DATABASE_URL se salta el envío y el informe.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 8);
const password = 'Password123!';
const admin = { fullName: 'Dra. Encuesta Titular', email: `enc.${suffix}@example.com` };
const reception = { fullName: 'Rosa Recepción Encuesta', email: `enc.rec.${suffix}@example.com` };
const patientEmail = `paciente.enc.${suffix}@example.com`;
const REVIEW_URL = 'https://g.page/r/clinica-caracas-e2e/review';
const COMMENT = 'Esperé mucho en recepción.';
const PATIENT_LAST = `Encuesta${suffix}`;

let session: ApiSession;
let appointmentId: string;
let locationId: string;
let surveyPath = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  session = await registerClinicViaApi(request, {
    subdomain: `encuesta-${suffix}`,
    clinicName: `Clínica Encuesta ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
  appointmentId = await completedVisit(request);
  const settings = await request.get(`${API_URL}/satisfaction-survey-settings`, { headers: session.headers });
  expect(settings.ok(), await settings.text()).toBeTruthy();
  locationId = ((await settings.json()) as { locationId: string }[])[0].locationId;
});

/** Paciente con email y una cita atendida (por la API). */
async function completedVisit(request: APIRequestContext): Promise<string> {
  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Carmen',
    lastName: PATIENT_LAST,
    docType: 'NATIONAL_ID',
    docNumber: `ENC${suffix}`.slice(0, 20),
    sex: 'F',
    email: patientEmail,
    phone: '+58 412 555 0123',
  });
  const me = (await (await request.get(`${API_URL}/me`, { headers: session.headers })).json()) as { id: string };
  const day = sedeWeekdayFromToday(2);
  const appointment = await apiPost<{ id: string }>(request, session, '/appointments', {
    patientId: patient.id,
    providerId: me.id,
    start: atSede(day, '10:00').toISOString(),
    end: atSede(day, '10:30').toISOString(),
  });
  const res = await request.patch(`${API_URL}/appointments/${appointment.id}`, {
    headers: session.headers,
    data: { status: 'COMPLETED' },
  });
  expect(res.ok(), `completar la cita falló: ${await res.text()}`).toBeTruthy();
  return appointment.id;
}

/**
 * La visita terminó hace 2 h, la encuesta se activó ayer y el barrido corre
 * ya (la cola lo toma en su siguiente vuelta). La BD fija `completedAt` al
 * pasar a COMPLETED: se cambia sin triggers.
 */
function runSweepForVisit(): void {
  execFileSync(
    'psql',
    [E2E_DATABASE_URL!, '-v', 'ON_ERROR_STOP=1', '-v', `id=${appointmentId}`, '-v', `location=${locationId}`],
    {
      input: `
        BEGIN;
        SET LOCAL session_replication_role = replica;
        UPDATE appointments SET "completedAt" = timezone('UTC', now()) - interval '2 hours' WHERE id = :'id';
        COMMIT;
        UPDATE location_satisfaction_survey_settings
           SET "enabledAt" = timezone('UTC', now()) - interval '1 day'
         WHERE "locationId" = :'location';
        INSERT INTO jobs (name, "tenantId", payload, "maxAttempts")
        VALUES ('satisfaction-survey.sweep', NULL, '{}'::jsonb, 1);
      `,
    },
  );
}

/** Captura de una página pública, de página entera, en claro y oscuro. */
async function shotPlain(page: Page, name: string, width: number): Promise<void> {
  const qaDir = process.env.E2E_QA_DIR;
  if (!qaDir) return;
  mkdirSync(qaDir, { recursive: true });
  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator('html')).toHaveClass(scheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/);
    await page.waitForTimeout(300);
    // Sin transiciones de color a medias (las notas llevan `transition-colors`).
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    await page.screenshot({ path: `${qaDir}/${name}-${width}-${scheme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

test('ADMIN activa la encuesta en la sede principal; sin canales, error junto a ellos; persiste (1440 y 390)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, session.origin, admin.email, password);
  await page.goto(`${session.origin}/settings`);
  await page.getByRole('link', { name: /Encuesta de satisfacción/ }).click({ timeout: 15_000 });
  await expect(page).toHaveURL(`${session.origin}/settings/encuesta-de-satisfaccion`);
  await expect(page.getByRole('heading', { level: 1, name: 'Encuesta de satisfacción' })).toBeVisible();

  const table = page.getByRole('table', { name: 'Encuesta de satisfacción por sede' });
  const row = table.getByRole('row', { name: /Sede principal/ });
  await expect(row).toContainText('Desactivada', { timeout: 15_000 });
  await shot(page, 'dx171-ajustes', 1440);
  await row.getByRole('button', { name: 'Configurar la encuesta de Sede principal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Encuesta de satisfacción en Sede principal' });

  await dialog.getByLabel('Enviar la encuesta tras cada visita').check();
  await dialog.getByLabel('Por email').uncheck();
  await dialog.getByLabel('Por WhatsApp').uncheck();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('Elige al menos un canal (email o WhatsApp) para activar la encuesta.')).toBeVisible();
  await shot(page, 'dx171-ajustes-error', 1440);

  await dialog.getByLabel('Por email').check();
  await dialog.getByLabel('Por WhatsApp').check();
  await dialog.getByLabel('Horas después de terminar la visita').fill('1');
  await dialog.getByLabel('De', { exact: true }).selectOption('0');
  await dialog.getByLabel('Hasta', { exact: true }).selectOption('24');
  await dialog.getByLabel('Enlace para dejar una reseña (opcional)').fill(REVIEW_URL);
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Activa');
  await expect(row).toContainText('Email y WhatsApp');
  await expect(row).toContainText('Con enlace');

  await page.reload();
  const reloaded = page
    .getByRole('table', { name: 'Encuesta de satisfacción por sede' })
    .getByRole('row', { name: /Sede principal/ });
  await expect(reloaded).toContainText('Activa', { timeout: 15_000 });
  await expect(reloaded).toContainText('1 hora después');
  await expectNoHorizontalScroll(page);
  const axe = await axeInBothThemes(page, page.getByRole('main'));
  expect(axe).toEqual({ light: [], dark: [] });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('list', { name: 'Encuesta de satisfacción por sede' })).toContainText('Activa');
  await expectNoHorizontalScroll(page);
  await expectNoHorizontalScrollIn(page);
  await shot(page, 'dx171-ajustes', 390);
  await page.getByRole('button', { name: 'Configurar la encuesta de Sede principal' }).click();
  const mobile = page.getByRole('dialog', { name: 'Encuesta de satisfacción en Sede principal' });
  await expect(mobile.getByLabel('Enlace para dejar una reseña (opcional)')).toHaveValue(REVIEW_URL);
  await expectDialogInsideViewport(page, mobile);
  await shot(page, 'dx171-ajustes-modal', 390);
});

test('recepción no ve la encuesta en Ajustes ni la pestaña «Satisfacción»', async ({ page }) => {
  await loginAs(page, session.origin, reception.email, password);
  await page.goto(`${session.origin}/settings`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: /Encuesta de satisfacción/ })).toHaveCount(0);
  await page.goto(`${session.origin}/settings/encuesta-de-satisfaccion`);
  await expect(page.getByText('Solo administración configura la encuesta de satisfacción.')).toBeVisible({
    timeout: 15_000,
  });
  await page.goto(`${session.origin}/reportes`);
  await expect(page.getByRole('tab', { name: 'Satisfacción' })).toHaveCount(0);
});

test('el paciente responde a 390 px: nota 3, comentario, gracias y el enlace de reseña; reutilizado e inventado', async ({
  page,
}) => {
  test.skip(!E2E_DATABASE_URL, 'sin E2E_DATABASE_URL no se puede fechar la visita');
  test.setTimeout(120_000);
  const since = mailMark();
  runSweepForVisit();
  const link = await linkFromMail(patientEmail, /(https?:\/\/\S+\/s\/[A-Za-z0-9_-]{43})/, { since });
  // Los jobs enlazan a <sub>.<dominio base>: se abre la ruta en el origen de pruebas.
  const url = new URL(link);
  expect(url.hostname.startsWith(`encuesta-${suffix}.`)).toBe(true);
  surveyPath = url.pathname;

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${session.origin}${surveyPath}`);
  await expect(page.getByRole('heading', { level: 1, name: `Clínica Encuesta ${suffix}` })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('survey-visit-date')).toContainText('Tu visita del');
  // Nada del paciente ni de la visita más allá de la fecha.
  await expect(page.locator('body')).not.toContainText(PATIENT_LAST);
  await expectNoHorizontalScroll(page);
  expect(await axeViolations(page, page.locator('main'))).toEqual([]);
  await shotPlain(page, 'dx171-publica', 390);

  await page.getByRole('button', { name: '3 de 10' }).click();
  await page.getByLabel(/contarnos algo más/).fill(COMMENT);
  await page.getByRole('button', { name: 'Enviar respuesta' }).click();
  await expect(page.getByRole('heading', { name: '¡Gracias por responder!' })).toBeVisible({ timeout: 15_000 });
  // Sin «gating»: con un 3 se ofrece el mismo enlace que con un 10.
  await expect(page.getByTestId('survey-review-link')).toHaveAttribute('href', REVIEW_URL);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await axeViolations(page, page.locator('main'))).toEqual([]);
  await page.emulateMedia({ colorScheme: 'light' });
  await shotPlain(page, 'dx171-publica-gracias', 390);

  await page.reload();
  await expect(page.getByRole('heading', { name: '¡Gracias por responder!' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Enviar respuesta' })).toHaveCount(0);

  await page.goto(`${session.origin}/s/${'A'.repeat(43)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Enlace no válido' })).toBeVisible({ timeout: 15_000 });
  await shotPlain(page, 'dx171-publica-invalida', 390);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${session.origin}${surveyPath}`);
  await expect(page.getByRole('heading', { name: '¡Gracias por responder!' })).toBeVisible({ timeout: 15_000 });
  await shotPlain(page, 'dx171-publica-gracias', 1440);
});

test('Reportes › Satisfacción: NPS −100 y el comentario sin el nombre del paciente (1440 y 390)', async ({ page }) => {
  test.skip(!E2E_DATABASE_URL || !surveyPath, 'sin respuesta sembrada');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, session.origin, admin.email, password);
  await page.goto(`${session.origin}/reportes?tab=satisfaccion`);
  await expect(page.getByRole('tab', { name: 'Satisfacción' })).toHaveAttribute('aria-selected', 'true', {
    timeout: 15_000,
  });
  await expect(page.getByTestId('satisfaction-nps')).toContainText('−100', { timeout: 15_000 });
  await expect(page.getByTestId('satisfaction-answered')).toContainText('1');
  const comments = page.getByTestId('satisfaction-comments');
  await expect(comments).toContainText(COMMENT);
  await expect(comments).toContainText('3/10');
  await expect(page.getByRole('main')).not.toContainText(PATIENT_LAST);
  await expect(page.getByTestId('satisfaction-export')).toBeEnabled();
  await expectNoHorizontalScroll(page);
  const axe = await axeInBothThemes(page, page.getByRole('main'));
  expect(axe).toEqual({ light: [], dark: [] });
  await shot(page, 'dx171-informe', 1440);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('satisfaction-nps')).toContainText('−100');
  await expectNoHorizontalScroll(page);
  await expectNoHorizontalScrollIn(page);
  await shot(page, 'dx171-informe', 390);
});
