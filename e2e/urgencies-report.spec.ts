import { randomUUID } from 'node:crypto';
import { test, expect } from './support/test';
import { addStaffViaApi, apiPost, createLocationViaApi, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { SEDE_TODAY_TZ } from './support/clock';
import { dataList } from './support/data-list';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { E2E_REGION } from './support/regional';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-471-bis · Reportes › Urgencias. Clínica nueva con dos sedes: en la
 * principal se atiende sin cita a dos pacientes (con señales) y a una se le
 * presenta un plan; un hueco reservado de hoy aún no ha terminado. El ADMIN
 * lo ve por sede y mes; en Norte no hay nada. Recepción no ve la pestaña.
 * La clasificación de los huecos y los 30 días los prueba la API con su reloj.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
const NORTE = 'Sede Norte';
const region = { ...E2E_REGION, timeZone: SEDE_TODAY_TZ };
let origin: string;
let admin: { fullName: string; email: string };
let reception: { fullName: string; email: string };
let session: ApiSession;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }, testInfo) => {
  test.setTimeout(120_000);
  const run = `r${testInfo.retry}${suffix}`;
  const subdomain = `urgrep-${run}`.slice(0, 40);
  origin = tenantOrigin(subdomain);
  admin = { fullName: 'Ana Titular', email: `ana.urg.${run}@example.com` };
  reception = { fullName: 'Rita Mostrador', email: `rita.urg.${run}@example.com` };
  const dentist = { fullName: 'Óscar Urgencias', email: `oscar.urg.${run}@example.com` };
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Urgencias ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
    location: region,
  });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password });
  const get = async <T>(path: string) => {
    const res = await request.get(`${API_URL}${path}`, { headers: session.headers });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()) as T;
  };
  const [main] = await get<{ id: string }[]>('/locations');
  await createLocationViaApi(request, session, { name: NORTE, ...region });
  const providerId = (await get<{ userId: string; fullName: string }[]>('/staff')).find(
    (m) => m.fullName === dentist.fullName,
  )!.userId;
  const type = await apiPost<{ id: string }>(request, session, '/appointment-types', {
    name: 'Consulta de urgencia',
    durationMinutes: 30,
    color: '#DC2626',
    isUrgent: true,
  });

  const atMain: ApiSession = { ...session, headers: { ...session.headers, 'X-Location-Id': main.id } };
  let lucia = '';
  for (const [firstName, triageFlags] of [
    ['Lucía', ['PAIN', 'SWELLING']],
    ['Berta', ['PAIN']],
  ] as const) {
    const { id: patientId } = await apiPost<{ id: string }>(request, session, '/patients', {
      firstName,
      lastName: 'Urgente',
      docType: 'NATIONAL_ID',
      docNumber: `UR${firstName[0]}${suffix}`.slice(0, 20),
      sex: 'F',
      phone: '+58 412 555 0101',
    });
    if (firstName === 'Lucía') lucia = patientId;
    const { id } = await apiPost<{ id: string }>(request, atMain, '/appointments/walk-in', {
      patientId,
      providerId,
      triageFlags,
      overbookReason: 'Dolor agudo, no puede esperar',
    });
    for (const status of ['IN_CHAIR', 'READY_FOR_CHECKOUT', 'COMPLETED']) {
      const res = await request.patch(`${API_URL}/appointments/${id}`, {
        headers: session.headers,
        data: { status },
      });
      expect(res.ok(), `${status}: ${await res.text()}`).toBeTruthy();
    }
  }

  const item = await apiPost<{ id: string }>(request, session, '/catalog/items', {
    code: `urg-${suffix}`.slice(0, 30),
    kind: 'PROCEDURE',
    labelEs: 'Resina',
    color: '#3366CC',
    defaultPrice: 100,
  });
  const plan = await apiPost<{ id: string }>(request, atMain, `/patients/${lucia}/treatment-plans`, {
    currency: 'USD',
  });
  await apiPost(request, session, `/treatment-plans/${plan.id}/items`, { toothNumber: '16', catalogItemId: item.id });
  await apiPost(request, atMain, `/treatment-plans/${plan.id}/present`, {});

  // Hoy en la sede: SEDE_TODAY_TZ deja al menos 3 h hasta su medianoche.
  const step = 5 * 60_000;
  const start = new Date(Math.ceil((Date.now() + 60 * 60_000) / step) * step);
  await apiPost(request, session, '/schedule-blocks', {
    providerId,
    locationId: main.id,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
    kind: 'RESERVED',
    reservedForTypeIds: [type.id],
  });
});

for (const width of [1440, 390] as const) {
  test(`el ADMIN ve las urgencias del mes por sede a ${width} px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/reportes`);

    // Con el teclado: la pestaña se enfoca y Enter la elige.
    const tab = page.getByRole('tab', { name: 'Urgencias', exact: true });
    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/tab=urgencias/);

    const panel = page.getByRole('tabpanel');
    await expect(panel.getByTestId('urgencies-attended')).toContainText('2', { timeout: 30_000 });
    await expect(panel.getByTestId('urgencies-without-appointment')).toContainText('2');
    await expect(panel.getByTestId('urgencies-with-appointment')).toContainText('0');
    await expect(panel.getByTestId('urgencies-plan-rate')).toContainText('Ninguna ha cumplido los 30 días');
    await expect(panel.getByTestId('urgencies-plan-open')).toContainText('1 ya tiene plan');
    await expect(panel.getByTestId('urgencies-slots-pending')).toHaveText(
      '1 hueco aún no ha terminado y no cuenta.',
    );
    const bars = panel.getByRole('figure', { name: 'Señales más frecuentes' }).getByTestId('ranked-bar');
    await expect(bars.nth(0)).toContainText(/Dolor.*2 · 100\s?%/);
    await expect(bars.nth(1)).toContainText(/Inflamación.*1 · 50\s?%/);
    await expect(dataList(page, 'Urgencias por sede')).toContainText(NORTE);

    const found = await axeInBothThemes(page, page.locator('main'));
    for (const scheme of ['light', 'dark'] as const) {
      expect(found[scheme], `axe (${scheme}) a ${width} px`).toEqual([]);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, 'urgencies-report', width);
    await dataList(page, 'Urgencias por sede').scrollIntoViewIfNeeded();
    await shot(page, 'urgencies-report-by-location', width);

    await panel.getByLabel('Sede', { exact: true }).selectOption({ label: NORTE });
    await expect(panel.getByText('Sin urgencias ni huecos reservados en este mes')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/tab=urgencias.*sede=/);
    await expectNoHorizontalScroll(page);
    await shot(page, 'urgencies-report-empty', width);
  });
}

for (const width of [1440, 390] as const) {
  test(`QA visual a ${width} px: huecos ya terminados y plazos cumplidos`, async ({ page }) => {
    // La clínica de la corrida nace hoy y no tiene huecos pasados ni plazos de 30 días cumplidos: sobre la
    // respuesta real se cambian esas cifras. Cómo se calculan lo prueban las pruebas de la API.
    await page.route(/\/reports\/urgencies\?/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { totals: object; byLocation: object[] };
      const figures = {
        attended: 128,
        withoutAppointment: 85,
        withAppointment: 43,
        plan: { closed: 96, presented: 61, rate: 61 / 96, open: 32, openPresented: 14 },
        slots: {
          total: 160,
          used: 117,
          usedByOtherType: 12,
          released: 31,
          releasedFilled: 22,
          lost: 12,
          usedRate: 117 / 160,
          releasedRate: 31 / 160,
          lostRate: 12 / 160,
          pending: 9,
        },
      };
      Object.assign(body.totals, figures);
      Object.assign(body.byLocation[0], figures);
      await route.fulfill({ response, json: body });
    });
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/reportes?tab=urgencias`);
    const used = page.getByTestId('urgencies-slots-used');
    await expect(used).toContainText(/117 · 73\s?%/, { timeout: 30_000 });
    await expect(page.getByTestId('urgencies-slots-lost')).toContainText('Pasaron vacíos sin liberarse');
    await expect(page.getByTestId('urgencies-plan-rate')).toContainText('61 de 96 con los 30 días cumplidos');
    const found = await axeInBothThemes(page, page.locator('main'));
    for (const scheme of ['light', 'dark'] as const) {
      expect(found[scheme], `axe (${scheme}) a ${width} px`).toEqual([]);
    }
    await expectNoHorizontalScroll(page);
    await used.scrollIntoViewIfNeeded();
    await shot(page, 'urgencies-report-slots', width);
    await dataList(page, 'Urgencias por sede').scrollIntoViewIfNeeded();
    await shot(page, 'urgencies-report-slots-by-location', width);
  });
}

test('recepción no ve la pestaña', async ({ page }) => {
  await loginAs(page, origin, reception.email, password);
  await page.goto(`${origin}/reportes?tab=urgencias`);
  await expect(page.getByRole('heading', { level: 1, name: 'Reportes' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Urgencias', exact: true })).toHaveCount(0);
});
