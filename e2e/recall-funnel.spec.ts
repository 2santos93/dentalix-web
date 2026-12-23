import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { test, expect, type Page } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { addDays, atSede, sedeDayFromToday } from './support/clock';
import { dataList } from './support/data-list';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-391 · Embudo de recall. Clínica nueva con cuatro controles vencidos
 * este mes: a dos se les llama (uno reserva) y un tercero reserva sin que le
 * llamen. El ADMIN pone la meta en Ajustes › Recall, la ve en Inicio y abre
 * Reportes › Recall, con el CSV. Recepción no ve ni la tarjeta ni la pestaña.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const password = 'Password123!';
let origin: string;
let admin: { fullName: string; email: string };
let reception: { fullName: string; email: string };
let session: ApiSession;

test.describe.configure({ mode: 'serial' });

/** El mismo día del mes pasado (o su último día): con 1 mes de intervalo vence este mes, hoy como tarde. */
function sameDayLastMonth(today: string): string {
  const lastOfPrevious = addDays(`${today.slice(0, 7)}-01`, -1);
  const sameDay = `${lastOfPrevious.slice(0, 7)}-${today.slice(8)}`;
  return sameDay < lastOfPrevious ? sameDay : lastOfPrevious;
}

async function seedDue(request: APIRequestContext, firstName: string, doc: string, lastDoneAt: string) {
  const { id } = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName,
    lastName: 'Embudo',
    docType: 'NATIONAL_ID',
    docNumber: `${doc}${suffix}`.slice(0, 20),
    sex: 'F',
    phone: '+58 412 555 0188',
  });
  const res = await request.put(`${API_URL}/patients/${id}/recalls/CHECKUP`, {
    headers: session.headers,
    data: { intervalMonths: 1, lastDoneAt, active: true },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const list = await request.get(`${API_URL}/patients/${id}/recalls`, { headers: session.headers });
  const { recalls } = (await list.json()) as { recalls: { id: string }[] };
  return { id, recallId: recalls[0].id };
}

test.beforeAll(async ({ request }, testInfo) => {
  const run = `r${testInfo.retry}${suffix}`;
  const subdomain = `recfun-${run}`.slice(0, 40);
  origin = tenantOrigin(subdomain);
  admin = { fullName: 'Ana Titular', email: `ana.rfun.${run}@example.com` };
  reception = { fullName: 'Rita Mostrador', email: `rita.rfun.${run}@example.com` };
  const dentist = { fullName: 'Lina Embudo', email: `lina.rfun.${run}@example.com` };
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Embudo ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...reception, role: 'RECEPTION', password });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password });
  const staff = await request.get(`${API_URL}/staff`, { headers: session.headers });
  const providerId = ((await staff.json()) as { userId: string; fullName: string }[]).find(
    (m) => m.fullName === dentist.fullName,
  )!.userId;

  const lastDone = sameDayLastMonth(sedeDayFromToday(0));
  const [alba, berta, carla] = [
    await seedDue(request, 'Alba', 'FA', lastDone),
    await seedDue(request, 'Berta', 'FB', lastDone),
    await seedDue(request, 'Carla', 'FC', lastDone),
    await seedDue(request, 'Dora', 'FD', lastDone),
  ];
  for (const { recallId } of [alba, berta]) {
    await apiPost(request, session, '/recall/contacts/batch', {
      items: [{ recallId }],
      channel: 'CALL',
      outcome: 'NO_ANSWER',
    });
  }
  const day = sedeDayFromToday(7);
  for (const [i, { id }] of [alba, carla].entries()) {
    await apiPost(request, session, '/appointments', {
      patientId: id,
      providerId,
      start: atSede(day, `1${i}:00`).toISOString(),
      end: atSede(day, `1${i}:30`).toISOString(),
    });
  }
});

async function expectClean(page: Page, width: number, what: string): Promise<void> {
  const found = await axeInBothThemes(page, page.locator('main'));
  for (const scheme of ['light', 'dark'] as const) {
    expect(found[scheme], `axe (${scheme}) en ${what} a ${width} px`).toEqual([]);
  }
  await expectNoHorizontalScroll(page);
}

test('el ADMIN pone la meta en Ajustes › Recall', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, origin, admin.email, password);
  await page.goto(`${origin}/settings/recall`);
  const table = dataList(page, 'Intentos de llamada por sede');
  await expect(table).toContainText('Sin meta');
  await page.getByRole('button', { name: /^Configurar los intentos de / }).click();
  const dialog = page.getByRole('dialog', { name: /^Intentos de llamada en / });
  const goal = dialog.getByLabel('Meta de reservados (%, opcional)');
  await goal.fill('101');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByText('La meta de reservados va de 1 a 100 %, en enteros.')).toBeVisible();
  await expect(goal).toBeFocused();
  await expectDialogInsideViewport(page, dialog);
  await shot(page, 'recall-funnel-goal-modal', 1440);
  await goal.fill('70');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(table).toContainText('70 %');
});

for (const width of [1440, 390] as const) {
  test(`Inicio y Reportes › Recall a ${width} px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/dashboard`);
    const card = page.getByRole('region', { name: 'Recall del mes' });
    await expect(card.getByTestId('recall-funnel-due')).toContainText('4', { timeout: 30_000 });
    await expect(card.getByTestId('recall-funnel-goal')).toContainText('Falta 1 reserva');
    await card.scrollIntoViewIfNeeded();
    await shot(page, 'recall-funnel-inicio', width);

    await card.getByRole('link', { name: 'Ver el embudo' }).click();
    await expect(page.getByRole('tab', { name: 'Recall', exact: true })).toHaveAttribute('aria-selected', 'true');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByTestId('recall-funnel-due')).toContainText('4', { timeout: 30_000 });
    await expect(panel.getByTestId('recall-funnel-contacted')).toContainText(/2\s*50\s?%/);
    await expect(panel.getByTestId('recall-funnel-booked')).toContainText(/2\s*50\s?%/);
    await expect(panel.getByTestId('recall-funnel-attended')).toContainText(/0\s*0\s?%/);
    await expect(panel.getByTestId('recall-funnel-without-contact')).toContainText('1');
    await expect(dataList(page, 'Embudo por tipo de recall')).toContainText('Control');
    await expectClean(page, width, 'Reportes › Recall');
    await shot(page, 'recall-funnel-report', width);

    if (width === 1440) {
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: 'Descargar CSV' }).click();
      expect((await download).suggestedFilename()).toMatch(/^recall-\d{4}-\d{2}-01-.*\.csv$/);
    }
  });
}

test('recepción no ve la tarjeta ni la pestaña', async ({ page }) => {
  await loginAs(page, origin, reception.email, password);
  await page.goto(`${origin}/reportes?tab=recall`);
  await expect(page.getByRole('heading', { level: 1, name: 'Reportes' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Recall', exact: true })).toHaveCount(0);
  await page.goto(`${origin}/dashboard`);
  await expect(page.getByRole('heading', { level: 1, name: 'Inicio' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recall del mes' })).toHaveCount(0);
});
