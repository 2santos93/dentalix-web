import { randomUUID } from 'node:crypto';
import { test, expect, type Locator, type Page } from './support/test';
import { addStaffViaApi, apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-512: los sillones y la edición de sede dejan su evento de
 * configuración con antes y después (dentalix-api #275), y la auditoría lo
 * pinta en español: el profesional por defecto por su nombre (nunca su id),
 * la dirección solo como «cambió» y el nº de registro sanitario en su propia
 * línea, sin repetirse en la lista de cambios.
 *
 * Una clínica nueva por corrida; los cambios, por la API real. A 1440 px
 * (tabla) y 390 px (tarjetas), sin scroll horizontal.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `audit-sillon-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Ana Titular', email: `ana.dx512.${suffix}@example.com` };
const dentist = { fullName: 'Luis Sillón', email: `luis.dx512.${suffix}@example.com` };

let session: ApiSession;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  test.setTimeout(90_000);
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Auditoría Sillones ${suffix}`,
    fullName: admin.fullName,
    email: admin.email,
    password,
  });
  await addStaffViaApi(request, session, { ...dentist, role: 'DENTIST', password });
  const headers = session.headers;
  const [location] = (await (await request.get(`${API_URL}/locations`, { headers })).json()) as { id: string }[];
  const staff = (await (await request.get(`${API_URL}/staff`, { headers })).json()) as {
    userId: string;
    fullName: string;
  }[];
  const idOf = (name: string) => staff.find((m) => m.fullName === name)!.userId;

  // Sillones: alta con Luis por defecto, edición (nombre y Ana), desactivar y ordenar.
  const one = await apiPost<{ id: string }>(request, session, '/chairs', {
    locationId: location.id,
    name: 'Sillón 1',
    defaultProviderId: idOf(dentist.fullName),
  });
  const two = await apiPost<{ id: string }>(request, session, '/chairs', { locationId: location.id, name: 'Sillón 2' });
  const patched = await request.patch(`${API_URL}/chairs/${one.id}`, {
    headers,
    data: { name: 'Sillón Chacao', defaultProviderId: idOf(admin.fullName) },
  });
  expect(patched.ok(), await patched.text()).toBeTruthy();
  const order = await request.put(`${API_URL}/chairs/order`, {
    headers,
    data: { locationId: location.id, chairIds: [two.id, one.id] },
  });
  expect(order.ok(), await order.text()).toBeTruthy();
  await apiPost(request, session, `/chairs/${two.id}/deactivate`, {});

  // Sede: nombre, teléfono, dirección y nº de registro sanitario en una edición.
  const sede = await request.patch(`${API_URL}/locations/${location.id}`, {
    headers,
    data: {
      name: 'Sede Chacao',
      phone: '+582125550199',
      address: 'Av. Francisco de Miranda, Chacao, Caracas',
      healthRegistrationNumber: 'MPPS-4521',
    },
  });
  expect(sede.ok(), await sede.text()).toBeTruthy();
});

const VIEWPORTS = [
  { name: 'escritorio', width: 1440, height: 900 },
  { name: 'móvil', width: 390, height: 844 },
];

function auditLog(page: Page, width: number): Locator {
  const name = 'Registro de auditoría';
  return width < 640 ? page.getByRole('list', { name }) : page.getByRole('table', { name });
}

/** La fila (o tarjeta) de la auditoría que contiene `text`. */
function rowWith(log: Locator, width: number, text: string): Locator {
  return log.locator(width < 640 ? ':scope > li' : 'tbody tr').filter({ hasText: text });
}

/** El texto visible (sin el «a» solo para el lector), con espacios normalizados. */
async function visible(row: Locator): Promise<string> {
  return row.evaluate((node) => {
    const clone = node.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.sr-only').forEach((n) => n.remove());
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  });
}

for (const viewport of VIEWPORTS) {
  test(`la auditoría pinta sillones y la edición de sede con antes y después en español (${viewport.name})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await loginAs(page, origin, admin.email, password);

    await page.goto(`${origin}/settings/auditoria?resourceType=CHAIR`);
    const chairs = auditLog(page, viewport.width);
    await expect(chairs).toBeVisible({ timeout: 15_000 });

    const created = rowWith(chairs, viewport.width, 'Sillón creado').filter({ hasText: 'Sillón 1' });
    await expect(created).toHaveCount(1);
    await expect.poll(() => visible(created)).toContain('Profesional por defecto: Luis Sillón');

    const edited = rowWith(chairs, viewport.width, 'Sillón editado');
    await expect(edited).toHaveCount(1);
    await expect.poll(() => visible(edited)).toContain('Nombre: Sillón 1 → Sillón Chacao');
    await expect.poll(() => visible(edited)).toContain('Profesional por defecto: Luis Sillón → Ana Titular');

    await expect
      .poll(() => visible(rowWith(chairs, viewport.width, 'Orden de los sillones')))
      .toContain('Orden: Sillón Chacao, Sillón 2 → Sillón 2, Sillón Chacao');
    await expect
      .poll(() => visible(rowWith(chairs, viewport.width, 'Sillón desactivado')))
      .toContain('Activo: Sí → No');
    // Nunca un id crudo ni una etiqueta en inglés.
    const all = await visible(chairs);
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i);
    expect(all).not.toMatch(/Default provider|Sort order/);
    await expectNoHorizontalScroll(page);
    await edited.scrollIntoViewIfNeeded();
    await shot(page, 'auditoria-sillones', viewport.width);

    await page.goto(`${origin}/settings/auditoria?resourceType=LOCATION`);
    const sedes = auditLog(page, viewport.width);
    await expect(sedes).toBeVisible({ timeout: 15_000 });
    const sede = rowWith(sedes, viewport.width, 'Sede Chacao');
    await expect(sede).toHaveCount(1);
    const text = await visible(sede);
    expect(text).toContain('Nº de registro sanitario: sin nº → «MPPS-4521»');
    expect(text).toContain('Nombre: Sede principal → Sede Chacao');
    expect(text).toMatch(/Teléfono: — → \+58/);
    expect(text).toContain('Dirección: cambió');
    // El nº de registro, una vez: en su línea, no también como «cambió».
    expect(text).not.toContain('Nº de registro sanitario: cambió');
    expect(text).not.toMatch(/Address|Health registration/);
    await expectNoHorizontalScroll(page);
    await shot(page, 'auditoria-sede', viewport.width);
  });
}
