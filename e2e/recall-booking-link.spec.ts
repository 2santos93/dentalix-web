import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test, expect, watchCspViolations } from './support/test';
import { apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { axeInBothThemes } from './support/axe';
import { insertRecallBookingLink } from './support/db';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-391 · El enlace del aviso de recall (`/reservar/aviso/<token>`): el
 * paciente elige hora sin identificarse, abrirlo no lo gasta y, tras reservar,
 * el mismo enlace manda a la clínica con el contacto de la sede.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12);
const TYPE_NAME = 'Limpieza de control';

async function put(request: Parameters<typeof registerClinicViaApi>[0], session: ApiSession, path: string, data: object) {
  const res = await request.put(`${API_URL}${path}`, { headers: session.headers, data });
  expect(res.ok(), `PUT ${path}: ${await res.text()}`).toBeTruthy();
}

test('el paciente reserva desde el enlace del aviso sin escribir datos y el enlace queda gastado', async ({
  browser,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  const run = `r${testInfo.retry}${suffix}`;
  const subdomain = `reclink-${run}`.slice(0, 40);
  const origin = tenantOrigin(subdomain);
  const session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Ávila ${run}`,
    fullName: 'Dra. Andreína Salazar',
    email: `reclink.${run}@example.com`,
    password: 'Password123!',
  });
  const locations = (await (await request.get(`${API_URL}/locations`, { headers: session.headers })).json()) as
    | { id: string }[]
    | { items: { id: string }[] };
  const [location] = Array.isArray(locations) ? locations : locations.items;
  const phone = await request.patch(`${API_URL}/locations/${location.id}`, {
    headers: session.headers,
    data: { phone: '+58 412 555 0101' },
  });
  expect(phone.ok(), await phone.text()).toBeTruthy();
  const type = await apiPost<{ id: string }>(request, session, '/appointment-types', {
    name: TYPE_NAME,
    durationMinutes: 30,
    color: '#0E7490',
  });
  await put(request, session, '/online-booking/settings', {
    enabled: true,
    newPatientMode: 'REQUEST',
    existingPatientMode: 'DIRECT',
    minLeadMinutesNew: 120,
    minLeadMinutesExisting: 120,
    maxAdvanceDays: 60,
    slotStepMinutes: 15,
  });
  await put(request, session, `/online-booking/types/${type.id}`, {
    visibleOnline: true,
    durationNewMinutes: null,
    durationExistingMinutes: null,
    providerIds: [],
    locationIds: [],
  });
  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Carmen',
    lastName: `Rivas ${run}`,
    docType: 'NATIONAL_ID',
    docNumber: `V${run}`.slice(0, 20),
    sex: 'F',
    email: `carmen.${run}@example.com`,
  });
  await put(request, session, `/patients/${patient.id}/recalls/HYGIENE`, { intervalMonths: 6, active: true });
  const token = randomBytes(32).toString('base64url');
  insertRecallBookingLink({
    patientId: patient.id,
    appointmentTypeId: type.id,
    tokenHash: createHash('sha256').update(token).digest('hex'),
  });

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const csp = watchCspViolations(ctx);
  const page = await ctx.newPage();
  const url = `${origin}/reservar/aviso/${token}`;
  const response = await page.goto(url);
  expect(response?.headers()['cache-control']).toBe('no-store');
  expect(response?.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page.getByRole('heading', { name: 'Elige día y hora' })).toBeVisible({ timeout: 15_000 });

  // Abrirlo no lo gasta: al recargar se vuelve a empezar.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Elige día y hora' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Paso 1 de 2')).toBeVisible();
  await expect(page.getByText(new RegExp(`^${TYPE_NAME} en `))).toBeVisible();
  const firstTime = page.getByTestId('booking-times').getByRole('button').first();
  await expect(firstTime).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalScroll(page);
  let axe = await axeInBothThemes(page, page.locator('main'));
  expect(axe.light).toEqual([]);
  expect(axe.dark).toEqual([]);
  await shot(page, 'dx391-enlace-horas', 390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, 'dx391-enlace-horas', 1440);
  await page.setViewportSize({ width: 390, height: 844 });

  await firstTime.click();
  await expect(page.getByRole('heading', { name: 'Confirma tu cita' })).toBeFocused();
  await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
  await shot(page, 'dx391-enlace-confirmar', 390);
  await page.getByRole('button', { name: 'Reservar la cita' }).click();
  await expect(page.getByRole('heading', { name: 'Tu cita está reservada' })).toBeVisible({ timeout: 20_000 });

  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Este enlace ya no sirve' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: /Escribir por WhatsApp/ })).toHaveAttribute('href', /^https:\/\/wa\.me\/584125550101/);
  await expect(page.getByRole('link', { name: /^Llamar al/ })).toHaveAttribute('href', 'tel:+584125550101');
  await expectNoHorizontalScroll(page);
  axe = await axeInBothThemes(page, page.locator('main'));
  expect(axe.light).toEqual([]);
  expect(axe.dark).toEqual([]);
  await shot(page, 'dx391-enlace-gastado', 390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, 'dx391-enlace-gastado', 1440);
  csp.expectNone();
  await ctx.close();
});
