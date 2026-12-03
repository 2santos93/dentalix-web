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
 * e2e DX-126-bis: el detalle del panel «Mensajes» (fecha, cita, teléfono
 * enmascarado, estado y motivo; vacío, error con reintento; 390 px), el aviso
 * del canal mal configurado y el botón «Atendida» del detalle de la cita.
 *
 * Los mensajes los deja la BD (como los dejaría el worker): el envío real
 * por la cola está en la e2e de la API. Necesita la API de la rama
 * (`/whatsapp/messages`, `/appointments/:id/whatsapp-reply/resolve`): la E2E
 * del PR corre contra la de main, así que este spec se verifica en local.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `wamsg-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.wamsg.${suffix}@example.com` };
const phoneNumberId = `11${Date.now()}`.slice(0, 15);
const TOKEN_REASON = 'El token de acceso del canal caducó o no es válido: cámbialo en Ajustes.';
const NO_MOBILE_REASON = 'No se envió: el responsable que recibe los avisos del paciente no tiene un móvil válido.';

let session: ApiSession;
let tenantId: string;
let locationId: string;
let appointmentId: string;
const apptDay = sedeDayFromToday(2);
const lastName = `Mensajes${suffix}`.slice(0, 30);

function sql(input: string, vars: Record<string, string>): void {
  if (!E2E_DATABASE_URL) throw new Error('E2E_DATABASE_URL no definido');
  const args = [E2E_DATABASE_URL, '-v', 'ON_ERROR_STOP=1'];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  execFileSync('psql', args, { input });
}

/** Un recordatorio en outbound_messages como lo deja el worker (sin payload). */
function seedMessage(row: {
  status: string;
  masked: string;
  kind: 'PATIENT' | 'RESPONSIBLE';
  hash: string | null;
  lead: number;
  reason: string | null;
}): void {
  const sentAt = ['SENT', 'DELIVERED', 'READ'].includes(row.status) ? "timezone('UTC', now())" : 'NULL';
  const failedAt = row.status === 'FAILED' ? "timezone('UTC', now())" : 'NULL';
  sql(
    `INSERT INTO outbound_messages
       ("id","tenantId","channel","template","recipientMasked","recipientKind","status","lastError",
        "appointmentId","locationId","reminderLeadHours","reminderStart","recipientHash","sentAt","failedAt",
        "attempts","updatedAt")
     SELECT gen_random_uuid(), :'tenant', 'WHATSAPP', 'appointment-reminder', :'masked',
            :'kind'::"OutboundRecipientKind", :'status'::"OutboundMessageStatus",
            NULLIF(:'reason', ''), a."id", a."locationId", :lead, a."start",
            NULLIF(:'hash', ''), ${sentAt}, ${failedAt}, 1, timezone('UTC', now())
       FROM appointments a WHERE a."id" = :'appt';`,
    {
      tenant: tenantId,
      masked: row.masked,
      kind: row.kind,
      status: row.status,
      reason: row.reason ?? '',
      lead: String(row.lead),
      hash: row.hash ?? '',
      appt: appointmentId,
    },
  );
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Mensajes ${suffix}`,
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
      accessToken: 'EAAGplaywrightTokenNoReal0000Ms77',
      appSecret: 'abcdefabcdefabcdefabcdefabcdef12',
      verifyToken: `verify-${suffix}`.padEnd(20, 'x'),
    },
  });
  expect(channel.ok(), await channel.text()).toBeTruthy();
  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Lucía',
    lastName,
    docType: 'NATIONAL_ID',
    docNumber: `WAM${suffix}`.slice(0, 20),
    sex: 'F',
    phone: '+58 414 555 0404',
  });
  const appt = await apiPost<{ id: string }>(request, session, '/appointments', {
    patientId: patient.id,
    providerId: staff[0].userId,
    start: atSede(apptDay, '10:00').toISOString(),
    end: atSede(apptDay, '10:30').toISOString(),
  });
  appointmentId = appt.id;
  tenantId = execFileSync('psql', [E2E_DATABASE_URL!, '-tA', '-v', `id=${appointmentId}`], {
    input: `SELECT "tenantId" FROM appointments WHERE id = :'id';`,
  })
    .toString()
    .trim();
});

test('panel «Mensajes»: sin mensajes, el detalle de la sede dice que aún no hay', async ({ page }) => {
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/settings/recordatorios`);
  const panel = page.getByRole('region', { name: 'Mensajes' });
  await expect(panel.getByText('Aún no se han enviado recordatorios')).toBeVisible({ timeout: 15_000 });
});

test('con mensajes: «Ver mensajes» enseña cada uno con su estado y su motivo; el canal avisa del token', async ({
  page,
}) => {
  seedMessage({
    status: 'DELIVERED',
    masked: '+58******0404',
    kind: 'PATIENT',
    hash: 'a'.repeat(64),
    lead: 48,
    reason: null,
  });
  seedMessage({
    status: 'CANCELLED',
    masked: '***',
    kind: 'RESPONSIBLE',
    hash: null,
    lead: 24,
    reason: NO_MOBILE_REASON,
  });
  seedMessage({
    status: 'FAILED',
    masked: '+58******0404',
    kind: 'PATIENT',
    hash: 'b'.repeat(64),
    lead: 2,
    reason: TOKEN_REASON,
  });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/settings/recordatorios`);
    const channel = page.getByRole('region', { name: 'WhatsApp Business' });
    await expect(channel.getByText('El canal de WhatsApp está mal configurado')).toBeVisible({ timeout: 15_000 });
    await expect(channel.getByText(TOKEN_REASON)).toBeVisible();

    const panel = page.getByRole('region', { name: 'Mensajes' });
    await panel.getByRole('button', { name: 'Ver mensajes' }).click();
    const detail = panel.getByTestId(`whatsapp-messages-${locationId}`);
    await expect(detail.getByText('Entregado')).toBeVisible({ timeout: 15_000 });
    await expect(detail.getByText('No enviado')).toBeVisible();
    await expect(detail.getByText('Falló')).toBeVisible();
    await expect(detail.getByText(NO_MOBILE_REASON)).toBeVisible();
    await expect(detail.getByText('*** · al responsable')).toBeVisible();
    await expect(detail.getByText(`Lucía ${lastName}`).first()).toBeVisible();
    await expect(page.getByText('a'.repeat(64))).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await detail.getByText(NO_MOBILE_REASON).scrollIntoViewIfNeeded();
    await shot(page, 'whatsapp-messages-detail', width);
  }
});

test('detalle con error: escalón de sección y «Reintentar» (390 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, origin, admin.email, password);
  let failing = true;
  await page.route('**/api/v1/whatsapp/messages?**', async (route) => {
    if (!failing) return route.continue();
    await route.fulfill({ status: 500, json: { statusCode: 500, message: 'Error interno' } });
  });
  await page.goto(`${origin}/settings/recordatorios`);
  const panel = page.getByRole('region', { name: 'Mensajes' });
  await panel.getByRole('button', { name: 'Ver mensajes' }).click({ timeout: 15_000 });
  const detail = panel.getByTestId(`whatsapp-messages-${locationId}`);
  await expect(detail.getByRole('alert')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await shot(page, 'whatsapp-messages-error', 390);
  failing = false;
  await detail.getByRole('button', { name: /intent|reintent/i }).click();
  await expect(detail.getByText('Entregado')).toBeVisible();
});

test('«Atendida» quita «Respondió por WhatsApp» del detalle de la cita sin cambiar su estado', async ({ page }) => {
  sql(
    `UPDATE appointments SET "whatsappReplyAt" = timezone('UTC', now()),
       "whatsappReplyText" = 'Llego 10 minutos tarde' WHERE id = :'id';`,
    { id: appointmentId },
  );
  for (const width of [1440, 390]) {
    if (width === 390) {
      sql(
        `UPDATE appointments SET "whatsappReplyAt" = timezone('UTC', now()),
           "whatsappReplyText" = 'Llego 10 minutos tarde' WHERE id = :'id';`,
        { id: appointmentId },
      );
    }
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/agenda`);
    await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Día', exact: true }).click();
    await page.getByRole('button', { name: 'Lista', exact: true }).click();
    await fillDate(page, 'Fecha', apptDay);
    // La única cita del día en esta clínica.
    const open = page.getByRole('button', { name: /Detalle de la cita de 10:00/ }).first();
    await expect(open).toBeVisible({ timeout: 10_000 });
    await open.click();
    const sheet = page.getByRole('dialog');
    const notice = sheet.getByTestId('whatsapp-reply-notice');
    await expect(notice).toContainText('Llego 10 minutos tarde');
    await shot(page, 'whatsapp-reply-notice', width);
    await notice.getByRole('button', { name: 'Marcar como atendida la respuesta por WhatsApp' }).click();
    await expect(sheet.getByTestId('whatsapp-reply-notice')).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  const res = await page.request.get(`${API_URL}/appointments/${appointmentId}`, { headers: session.headers });
  expect(await res.json()).toMatchObject({ status: 'SCHEDULED', whatsappReplyText: null, whatsappReplyAt: null });
});
