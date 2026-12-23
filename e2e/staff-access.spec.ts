import { test, expect } from './support/test';
import { randomUUID } from 'node:crypto';
import { addStaffViaApi, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs, sessionCookie, waitForHydratedForm } from './support/auth';
import { expectDialogInsideViewport, expectNoHorizontalScroll } from './support/layout';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e (DX-130): el detalle de personal (/staff/[id]) por la UI. El ADMIN cambia
 * el rol de una persona, le quita el acceso y se lo devuelve; ella, en su
 * propio navegador, no puede entrar mientras está desactivada y después sí.
 *
 * Una clínica por fichero y una persona por test, a 1440 y 390 px.
 */
const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
const subdomain = `accesos-${suffix}`;
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const admin = { fullName: 'Alba Accesos', email: `admin.accesos.${suffix}@example.com` };

let session: ApiSession;

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Accesos ${suffix}`,
    ...admin,
    password,
  });
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`cambiar el rol, desactivar y reactivar (${viewport.width}px)`, async ({ page, request, browser }) => {
    test.setTimeout(120_000);
    const id = randomUUID().replaceAll('-', '').slice(0, 8);
    const person = { fullName: `Rosa Turno ${id}`, email: `rosa.${id}@example.com`, role: 'RECEPTION', password };
    await addStaffViaApi(request, session, person);

    await page.setViewportSize(viewport);
    await loginAs(page, origin, admin.email, password);
    await page.goto(`${origin}/staff`);
    await page.getByLabel('Buscar por nombre o correo').fill(id);
    await page.getByRole('link', { name: person.fullName }).click({ timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 1, name: person.fullName })).toBeVisible({ timeout: 15_000 });
    const userId = new URL(page.url()).pathname.split('/').pop()!;

    // --- Rol ---
    const role = page.getByLabel('Rol', { exact: true });
    const save = page.getByRole('button', { name: 'Guardar cambios' });
    await expect(role).toHaveValue('RECEPTION');
    await expect(save).toBeDisabled();
    await role.selectOption({ label: 'Asistente' });
    await save.click();
    // Guardado, el formulario vuelve a no tener cambios.
    await expect(save).toBeDisabled({ timeout: 10_000 });
    await page.reload();
    await expect(role).toHaveValue('ASSISTANT', { timeout: 15_000 });
    const saved = await request.get(`${API_URL}/staff/${userId}`, { headers: session.headers });
    expect(saved.ok(), `GET /staff/:id falló: ${await saved.text()}`).toBeTruthy();
    expect(((await saved.json()) as { role: string }).role).toBe('ASSISTANT');

    // --- Desactivar ---
    const access = page.getByRole('region', { name: 'Acceso' });
    await access.getByRole('button', { name: 'Desactivar acceso' }).click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(confirm).toContainText('Desactivar miembro del equipo');
    await expectDialogInsideViewport(page, confirm);
    await confirm.getByRole('button', { name: 'Sí, desactivar' }).click();
    await expect(confirm).toBeHidden({ timeout: 10_000 });
    await expect(access).toContainText('No puede entrar.', { timeout: 10_000 });
    await expect(page.getByText('Inactivo', { exact: true })).toBeVisible();
    if (viewport.width === 390) await expectNoHorizontalScroll(page);

    const memberContext = await browser.newContext({ viewport });
    try {
      const memberPage = await memberContext.newPage();
      await memberPage.goto(`${origin}/login`);
      await waitForHydratedForm(memberPage);
      await memberPage.getByLabel('Correo electrónico').fill(person.email);
      await memberPage.getByLabel('Contraseña', { exact: true }).fill(password);
      await memberPage.getByRole('button', { name: 'Iniciar sesión' }).click();
      await expect(memberPage.getByText('Correo o contraseña incorrectos.')).toBeVisible({ timeout: 10_000 });
      await expect(memberPage).toHaveURL(`${origin}/login`);
      expect(await sessionCookie(memberPage, origin)).toBeUndefined();

      // --- Reactivar ---
      await access.getByRole('button', { name: 'Reactivar acceso' }).click();
      await expect(access).toContainText('Puede entrar a la clínica con su cuenta.', { timeout: 10_000 });
      await expect(page.getByText('Activo', { exact: true })).toBeVisible();
      await expect(role).toHaveValue('ASSISTANT');
      await loginAs(memberPage, origin, person.email, password);
      expect(await sessionCookie(memberPage, origin)).toBeDefined();
    } finally {
      await memberContext.close();
    }
  });
}
