import { test, expect } from './support/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { fillDate } from './support/dates';
import { E2E_DATABASE_URL } from './support/db';
import { atSede, sedeDayFromToday } from './support/clock';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-126-ter: el enlace wa.me de «Respondió por WhatsApp» abre el móvil
 * del responsable de avisos del menor (lo da la API, no lo calcula la web) y,
 * si el responsable no tiene móvil válido, no hay enlace y se dice por qué; y
 * los «No enviados» del mes como cifra propia en la tarjeta de la sede del
 * panel «Mensajes» (vacío, error con reintento y 390 px).
 *
 * Necesita la API de la rama (`/appointments/:id/whatsapp-reply/contact`): la
 * E2E del PR corre contra la de main, así que este spec se verifica en local.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `waresp-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.waresp.${suffix}@example.com` };
const phoneNumberId = `12${Date.now()}`.slice(0, 15);
const MOM_MOBILE = '+584249876543';
const NO_OPT_IN_REASON = 'No se envió: el paciente no aceptó recibir WhatsApp.';

let session: ApiSession;
let tenantId: string;
let locationId: string;
let withMom: string;
let withoutMobile: string;
const apptDay = sedeDayFromToday(2);
const lastName = `Responsable${suffix}`.slice(0, 30);

function sql(input: string, vars: Record<string, string>): void {
  if (!E2E_DATABASE_URL) throw new Error('E2E_DATABASE_URL no definido');
  const args = [E2E_DATABASE_URL, '-v', 'ON_ERROR_STOP=1'];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  execFileSync('psql', args, { input });
}

function markReply(appointmentId: string, text: string): void {
  sql(
    `UPDATE appointments SET "whatsappReplyAt" = timezone('UTC', now()), "whatsappReplyText" = :'text'
      WHERE id = :'id';`,
    { id: appointmentId, text },
  );
}

/** Un «no enviado» como lo deja el worker: CANCELLED, sin teléfono, con su motivo. */
function seedSkipped(appointmentId: string, lead: number): void {
  sql(
    `INSERT INTO outbound_messages
       ("id","tenantId","channel","template","recipientMasked","recipientKind","status","lastError",
        "appointmentId","locationId","reminderLeadHours","reminderStart","attempts","updatedAt")
     SELECT gen_random_uuid(), :'tenant', 'WHATSAPP', 'appointment-reminder', '***', 'PATIENT',
            'CANCELLED', :'reason', a."id", a."locationId", :lead, a."start", 0, timezone('UTC', now())
       FROM appointments a WHERE a."id" = :'appt';`,
    { tenant: tenantId, reason: NO_OPT_IN_REASON, lead: String(lead), appt: appointmentId },
  );
}

async function openAppointment(page: import('@playwright/test').Page, time: string) {
  await page.goto(`${origin}/agenda`);
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Día', exact: true }).click();
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await fillDate(page, 'Fecha', apptDay);
  const open = page.getByRole('button', { name: new RegExp(`Detalle de la cita de ${time}`) }).first();
  await expect(open).toBeVisible({ timeout: 10_000 });
  await open.click();
  return page.getByRole('dialog');
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Responsable ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  const locations = (await (await request.get(`${API_URL}/locations`, { headers: session.headers })).json()) as {
    id: string;
  }[];
  locationId = locations[0].id;
  const staff = (await (await request.get(`${API_URL}/staff`, { headers: session.headers })).json()) as {
    userId: string;
  }[];
  await request.put(`${API_URL}/locations/schedule`, { headers: session.headers, data: { ranges: [] } });
  const channel = await request.put(`${API_URL}/whatsapp/channel`, {
    headers: session.headers,
    data: {
      phoneNumberId,
      businessAccountId: null,
      displayPhone: '+582125550101',
      templateName: 'recordatorio_cita',
      templateLanguage: null,
      utilityRateUsd: null,
      accessToken: 'EAAGplaywrightTokenNoReal0000Rs88',
      appSecret: 'abcdefabcdefabcdefabcdefabcdef34',
      verifyToken: `verify-${suffix}`.padEnd(20, 'x'),
    },
  });
  expect(channel.ok(), await channel.text()).toBeTruthy();

  async function minor(firstName: string, doc: string, responsible: Record<string, unknown>, time: string) {
    const patient = await apiPost<{ id: string }>(request, session, '/patients', {
      firstName,
      lastName,
      docType: 'NATIONAL_ID',
      docNumber: `${doc}${suffix}`.slice(0, 20),
      sex: 'F',
      birthDate: '2016-04-10',
      phone: '+58 414 555 0101',
    });
    await apiPost(request, session, `/patients/${patient.id}/responsible-parties`, {
      relationship: 'MOTHER',
      isPayer: true,
      ...responsible,
    });
    const [h, m] = time.split(':').map(Number);
    const appt = await apiPost<{ id: string }>(request, session, '/appointments', {
      patientId: patient.id,
      providerId: staff[0].userId,
      start: atSede(apptDay, time).toISOString(),
      end: atSede(apptDay, `${String(h).padStart(2, '0')}:${String(m + 30).padStart(2, '0')}`).toISOString(),
    });
    return appt.id;
  }

  withMom = await minor('Sofía', 'WRA', { fullName: 'María González', phone: '+58 424 987 6543' }, '10:00');
  withoutMobile = await minor('Mateo', 'WRB', { fullName: 'Carmen Díaz', email: 'carmen@example.com' }, '11:00');
  tenantId = execFileSync('psql', [E2E_DATABASE_URL!, '-tA', '-v', `id=${withMom}`], {
    input: `SELECT "tenantId" FROM appointments WHERE id = :'id';`,
  })
    .toString()
    .trim();
  markReply(withMom, 'Sofía tiene fiebre, ¿podemos moverla?');
  markReply(withoutMobile, 'Llegamos tarde');
});

test('el menor: «Contestar por WhatsApp» abre el móvil de su responsable de avisos', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    const sheet = await openAppointment(page, '10:00');
    const notice = sheet.getByTestId('whatsapp-reply-notice');
    await expect(notice).toContainText('Sofía tiene fiebre');
    const link = notice.getByRole('link', { name: /Contestar por WhatsApp/ });
    await expect(link).toHaveAttribute('href', `https://wa.me/${MOM_MOBILE.slice(1)}`);
    await expect(notice.getByTestId('whatsapp-reply-contact')).toHaveText(
      'Se contesta a María, quien recibe los avisos del paciente.',
    );
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-reply-responsible', width);
    await page.keyboard.press('Escape');
  }
});

test('el responsable sin móvil válido: sin enlace y el motivo', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    const sheet = await openAppointment(page, '11:00');
    const notice = sheet.getByTestId('whatsapp-reply-notice');
    await expect(notice.getByTestId('whatsapp-reply-contact')).toContainText(
      'Carmen, quien recibe los avisos del paciente, no tiene un móvil válido para abrir WhatsApp.',
    );
    await expect(notice.getByRole('link', { name: /Contestar por WhatsApp/ })).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await shot(page, 'whatsapp-reply-responsible-no-mobile', width);
    await page.keyboard.press('Escape');
  }
});

test('si el móvil no carga: reintento en el sitio del botón', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, origin, admin.email, password);
  let failing = true;
  await page.route('**/api/v1/appointments/*/whatsapp-reply/contact', async (route) => {
    if (!failing) return route.continue();
    await route.fulfill({ status: 500, json: { statusCode: 500, message: 'Error interno' } });
  });
  const sheet = await openAppointment(page, '10:00');
  const notice = sheet.getByTestId('whatsapp-reply-notice');
  await expect(notice.getByText('Móvil no disponible')).toBeVisible();
  await shot(page, 'whatsapp-reply-contact-error', 390);
  failing = false;
  await notice.getByRole('button', { name: 'Reintentar' }).click();
  await expect(notice.getByRole('link', { name: /Contestar por WhatsApp/ })).toBeVisible();
});

test('panel «Mensajes»: sin mensajes, el estado vacío', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/settings/recordatorios`);
  const panel = page.getByRole('region', { name: 'Mensajes' });
  await expect(panel.getByText('Aún no se han enviado recordatorios')).toBeVisible({ timeout: 15_000 });
});

test('panel «Mensajes»: «No enviados» es una cifra propia de la tarjeta, también a 390 px', async ({ page }) => {
  seedSkipped(withMom, 48);
  seedSkipped(withoutMobile, 48);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recordatorios`);
    const panel = page.getByRole('region', { name: 'Mensajes' });
    await expect(panel.getByText('No enviados', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByTestId('whatsapp-skipped')).toHaveText('2');
    await expect(panel.getByText(/Sin consentimiento, sin móvil válido/)).toBeVisible();
    await panel.getByRole('button', { name: 'Ver mensajes' }).click();
    const detail = panel.getByTestId(`whatsapp-messages-${locationId}`);
    await expect(detail.getByText(NO_OPT_IN_REASON).first()).toBeVisible({ timeout: 15_000 });
    await expectNoHorizontalScroll(page);
    await panel.getByTestId('whatsapp-skipped').scrollIntoViewIfNeeded();
    await shot(page, 'whatsapp-panel-skipped', width);
  }
});

test('panel «Mensajes» con error: escalón de sección y «Reintentar» (390 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, origin, admin.email, password);
  let failing = true;
  await page.route('**/api/v1/whatsapp/stats', async (route) => {
    if (!failing) return route.continue();
    await route.fulfill({ status: 500, json: { statusCode: 500, message: 'Error interno' } });
  });
  await page.goto(`${origin}/settings/recordatorios`);
  const panel = page.getByRole('region', { name: 'Mensajes' });
  await expect(panel.getByRole('alert')).toBeVisible({ timeout: 15_000 });
  await expectNoHorizontalScroll(page);
  await shot(page, 'whatsapp-panel-error', 390);
  failing = false;
  await panel.getByRole('button', { name: /intent|reintent/i }).click();
  await expect(panel.getByTestId('whatsapp-skipped')).toHaveText('2');
});
