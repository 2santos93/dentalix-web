import { randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext } from './support/test';
import { loginAs } from './support/auth';
import { addStaffViaApi, registerClinicViaApi, type ApiSession } from './support/api';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { API_URL } from './support/urls';

/**
 * SEC-015: el ADMIN de la clínica A edita el «Nombre visible en esta clínica»
 * de una odontóloga que también trabaja en B. A lo ve en la cabecera y en el
 * directorio; B y la cuenta conservan su nombre. Vaciarlo vuelve al de la
 * cuenta. A 390 y 1440 px; capturas claro/oscuro en `E2E_QA_DIR`.
 */
const PASSWORD = 'Password123!';
const suffix = randomUUID().slice(0, 8);
const clinicA = {
  subdomain: `nombre-a-${suffix}`,
  clinicName: `Clínica Nombre A ${suffix}`,
  fullName: 'Dueña A',
  email: `nombre-a.${suffix}@example.com`,
  password: PASSWORD,
};
const clinicB = {
  subdomain: `nombre-b-${suffix}`,
  clinicName: `Clínica Nombre B ${suffix}`,
  fullName: 'Dueño B',
  email: `nombre-b.${suffix}@example.com`,
  password: PASSWORD,
};
const compartida = {
  fullName: 'Dra. María Rondón',
  email: `rondon.${suffix}@example.com`,
  role: 'DENTIST',
  password: PASSWORD,
};
const VISIBLE = 'Dra. Rondón (Caracas)';
const HINT = `Solo cambia cómo aparece en esta clínica, no su nombre en otras clínicas ni en su cuenta. Vacío, se usa el de su cuenta: ${compartida.fullName}.`;

let adminA: ApiSession;
let adminB: ApiSession;
let memberId = '';

async function nameSeenBy(request: APIRequestContext, admin: ApiSession): Promise<string> {
  const res = await request.get(`${API_URL}/staff/${memberId}`, { headers: admin.headers });
  expect(res.ok(), `GET /staff/${memberId} falló: ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { fullName: string }).fullName;
}

test.beforeAll(async ({ playwright }) => {
  const api = await playwright.request.newContext();
  adminA = await registerClinicViaApi(api, clinicA);
  adminB = await registerClinicViaApi(api, clinicB);
  await addStaffViaApi(api, adminA, compartida);
  await addStaffViaApi(api, adminB, compartida);
  const staff = await api.get(`${API_URL}/staff`, { headers: adminA.headers });
  const members = (await staff.json()) as { userId: string; email: string }[];
  memberId = members.find((m) => m.email === compartida.email)!.userId;
  await api.dispose();
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`${viewport.width} px: el nombre visible solo cambia en esta clínica y vaciarlo vuelve al de la cuenta`, async ({
    page,
    request,
  }) => {
    // Cada viewport parte de cero (el otro pudo dejarlo puesto si falló).
    const reset = await request.patch(`${API_URL}/staff/${memberId}`, {
      headers: adminA.headers,
      data: { displayName: null },
    });
    expect(reset.ok()).toBeTruthy();
    await page.setViewportSize(viewport);
    await loginAs(page, adminA.origin, clinicA.email, PASSWORD);

    await page.goto(`${adminA.origin}/staff/${memberId}`);
    await expect(page.getByRole('heading', { level: 1, name: compartida.fullName })).toBeVisible({
      timeout: 15_000,
    });
    const field = page.getByLabel('Nombre visible en esta clínica');
    await expect(field).toHaveValue('');
    await expect(field).toHaveAttribute('placeholder', compartida.fullName);
    await expect(field).toHaveAccessibleDescription(HINT);
    const save = page.getByRole('button', { name: 'Guardar cambios' });
    await expect(save).toBeDisabled();
    await expectNoHorizontalScroll(page);
    await shot(page, 'SEC-015-perfil', viewport.width);

    await field.fill(VISIBLE);
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: VISIBLE })).toBeVisible();
    await expect(save).toBeDisabled();
    await expectNoHorizontalScroll(page);
    await shot(page, 'SEC-015-guardado', viewport.width);

    // A lo ve en el directorio; B (otra clínica), con el nombre de la cuenta.
    await page.goto(`${adminA.origin}/staff`);
    await expect(page.getByText(VISIBLE).first()).toBeVisible({ timeout: 15_000 });
    await shot(page, 'SEC-015-directorio', viewport.width);
    expect(await nameSeenBy(request, adminA)).toBe(VISIBLE);
    expect(await nameSeenBy(request, adminB)).toBe(compartida.fullName);

    // Vaciarlo: vuelve el de la cuenta, también en A.
    await page.goto(`${adminA.origin}/staff/${memberId}`);
    await expect(field).toHaveValue(VISIBLE, { timeout: 15_000 });
    await field.fill('');
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: compartida.fullName })).toBeVisible();
    await expect(field).toHaveValue('');
    expect(await nameSeenBy(request, adminA)).toBe(compartida.fullName);
  });
}
