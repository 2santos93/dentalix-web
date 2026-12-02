import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test, expect } from './support/test';
import { loginAs, waitForHydratedForm } from './support/auth';
import { registerClinicViaApi } from './support/api';
import { expectNoHorizontalScroll } from './support/layout';
import { enrollPlatformAdmin } from './support/platform-mfa';
import { totpNow } from './support/totp';
import { tenantOrigin } from './support/urls';
import { shot } from './support/qa-shot';
import { E2E_REGION, type RegionalSettings } from './support/regional';
import { SEDE_TZ } from './support/clock';
import { regionalFormat } from '../src/lib/format/regional-format';

/**
 * SEC-008 — acceso de soporte (break-glass) del superadmin a una clínica.
 *
 * 1. El superadmin activa la verificación en dos pasos en el área de
 *    plataforma (apex, /admin): el test hace de app de autenticación con la
 *    clave que enseña el modal. Recién activada, el acceso de soporte espera
 *    el periodo de seguridad (el test lo adelanta en la BD).
 * 2. En el login de una clínica de la que NO es miembro, tras la contraseña la
 *    web pide el código y el motivo; entra a la clínica.
 * 3. El ADMIN de la clínica ve el acceso en Ajustes → «Accesos de soporte»
 *    (también a 390 px, sin scroll horizontal).
 *
 * Ser superadmin solo se otorga en la BD: hace falta E2E_DATABASE_URL (psql).
 */

const PASSWORD = 'Password123!';
const REASON = 'Ticket e2e: revisar el cierre de caja';

/**
 * DX-221: la clínica de destino, con su sede en una zona y un reloj que NO son
 * los del navegador de la suite (America/Caracas): así el aviso de la sesión de
 * soporte demuestra que pinta la hora de la sede.
 */
const TARGET_REGION: RegionalSettings = {
  ...E2E_REGION,
  timeZone: 'Europe/Madrid',
  locale: 'es-ES',
  hourCycle: 'h23',
};

function clinic(tag: string, location?: RegionalSettings) {
  const suffix = `${tag}${randomUUID().slice(0, 8)}`;
  return {
    subdomain: `bg-${suffix}`,
    clinicName: `Soporte ${suffix}`,
    fullName: `Persona ${tag}`,
    email: `bg.${suffix}@example.com`,
    password: PASSWORD,
    ...(location ? { location } : {}),
  };
}

test('el superadmin enrola el MFA, entra a una clínica con código y motivo, y la clínica lo ve', async ({
  page,
  browser,
}) => {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  test.skip(!databaseUrl, 'E2E_DATABASE_URL no definido: no se puede otorgar el rol de superadmin');
  test.setTimeout(120_000);

  // La clínica a la que se entra como soporte, y otra cuyo dueño será el
  // superadmin (así tiene contraseña), sin membresía en la primera.
  const target = clinic('dest', TARGET_REGION);
  const home = clinic('sup');
  await registerClinicViaApi(page.request, target);
  await registerClinicViaApi(page.request, home);
  execFileSync('psql', [
    databaseUrl as string,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `UPDATE users SET "isPlatformAdmin" = true WHERE email = '${home.email}'`,
  ]);

  // --- 1. Alta del MFA en el login del apex (DX-021-bis) --------------------
  const { secret } = await enrollPlatformAdmin(page, home.email, PASSWORD);
  // Espera de seguridad tras el alta (riesgo de transición). Con `BREAK_GLASS_MFA_COOLDOWN_MINUTES=0` en la API (local) no hay
  // espera y el login va directo al paso del código.
  await expect(page.getByText(/Quedan 10/)).toBeVisible();
  const inCooldown = await page
    .getByText(/podrás usarla para entrar como soporte desde el/i)
    .isVisible();

  // --- 2. Login de soporte en la clínica ----------------------------------
  const origin = tenantOrigin(target.subdomain);
  await page.goto(`${origin}/login`);
  await waitForHydratedForm(page);
  await page.getByLabel('Correo electrónico').fill(home.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  if (inCooldown) {
    // Recién activado: aún en la espera de seguridad.
    await expect(page.locator('p[role="alert"]')).toContainText(
      'Activaste la verificación en dos pasos hace poco',
    );
    // Lo que haría el reloj: la espera ya pasó.
    execFileSync('psql', [
      databaseUrl as string,
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `UPDATE users SET "mfaEnabledAt" = now() - interval '2 days' WHERE email = '${home.email}'`,
    ]);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  }

  const code = page.getByLabel('Código de verificación');
  await expect(code).toBeVisible();
  await expect(page.getByText(/la clínica verá este acceso/i)).toBeVisible();
  // El paso del enrolado ya se usó: el siguiente (la API acepta +1).
  await code.fill(totpNow(secret, 1));
  await page.getByLabel('Motivo del acceso').fill(REASON);
  await page.getByRole('button', { name: 'Entrar como soporte' }).click();
  await expect(page).toHaveURL(/\/patients$/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Pacientes' })).toBeVisible();

  // --- DX-221: el aviso de la sesión de soporte ------------------------------
  // «Sesión de soporte · hasta HH:MM» con la hora de fin en la zona y el reloj
  // de la SEDE (no los del navegador), legible a 1440 y a 390 px.
  const banner = page.getByTestId('break-glass-banner');
  await expect(banner).toContainText('Sesión de soporte');
  const until = await banner.locator('time').getAttribute('datetime');
  expect(until).not.toBeNull();
  const endsAt = new Date(until as string);
  const sedeFmt = regionalFormat(TARGET_REGION);
  const expected = sedeFmt.time(endsAt, TARGET_REGION.timeZone);
  expect(expected).not.toBe(sedeFmt.time(endsAt, SEDE_TZ));
  await expect(banner).toContainText(`hasta ${expected}`);
  // Termina en ≤ 60 min (el TTL del token break-glass).
  expect(endsAt.getTime() - Date.now()).toBeLessThanOrEqual(60 * 60_000);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Salir', exact: true })).toBeVisible();
    if (width === 390) await expectNoHorizontalScroll(page);
    await shot(page, 'break-glass-banner', width);
  }

  // --- 3. El ADMIN de la clínica ve el acceso -----------------------------
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({ viewport });
    const adminPage = await context.newPage();
    await loginAs(adminPage, origin, target.email, PASSWORD);
    await adminPage.goto(`${origin}/settings/accesos-de-soporte`);
    await expect(adminPage.getByRole('heading', { name: 'Accesos de soporte' })).toBeVisible();
    // DataList: tabla desde 640 px; en el teléfono, lista de tarjetas con el mismo nombre.
    const table =
      viewport.width < 640
        ? adminPage.getByRole('list', { name: 'Accesos de soporte a la clínica' })
        : adminPage.getByRole('table', { name: 'Accesos de soporte a la clínica' });
    await expect(table).toContainText(REASON, { timeout: 15_000 });
    await expect(table).toContainText(home.email);
    // Una sesión normal no lleva el aviso de soporte.
    await expect(adminPage.getByTestId('break-glass-banner')).toHaveCount(0);
    if (viewport.width === 390) await expectNoHorizontalScroll(adminPage);
    await context.close();
  }

  // --- DX-221: «Salir» cierra la sesión de soporte -------------------------
  await banner.getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
  await expect(page.getByTestId('break-glass-banner')).toHaveCount(0);
});

test('sin MFA el superadmin no puede entrar a una clínica (mensaje claro)', async ({ page }) => {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  test.skip(!databaseUrl, 'E2E_DATABASE_URL no definido: no se puede otorgar el rol de superadmin');
  const target = clinic('sinmfa');
  const home = clinic('supsin');
  await registerClinicViaApi(page.request, target);
  await registerClinicViaApi(page.request, home);
  execFileSync('psql', [
    databaseUrl as string,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `UPDATE users SET "isPlatformAdmin" = true WHERE email = '${home.email}'`,
  ]);

  await page.goto(`${tenantOrigin(target.subdomain)}/login`);
  await waitForHydratedForm(page);
  await page.getByLabel('Correo electrónico').fill(home.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText(
    'activa la verificación en dos pasos en el área de plataforma',
  );
  await expect(page).toHaveURL(/\/login$/);
});
