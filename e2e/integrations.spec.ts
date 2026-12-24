import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './support/test';
import { apiPost, registerClinicViaApi, type ApiSession } from './support/api';
import { loginAs } from './support/auth';
import { axeInBothThemes } from './support/axe';
import { expectNoHorizontalScroll } from './support/layout';
import { shot } from './support/qa-shot';
import { totpNow } from './support/totp';
import { API_URL, tenantOrigin } from './support/urls';

/**
 * e2e DX-578 contra la API real: Ajustes › Integraciones (ADMIN) a 1440 y
 * 390 px, claro y oscuro, con axe limpio. Sin segundo factor no se crea nada y
 * el formulario lleva a Mi perfil; con él, la clave se ve UNA vez, lee lo suyo
 * (y nada más) en la API pública y deja de valer al revocarla; el destino de
 * avisos se crea, enseña sus entregas, se pausa y se quita.
 *
 * Una clínica nueva por corrida. En serie: cada test sigue donde lo dejó el anterior.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const subdomain = `integra-${suffix}`.slice(0, 40);
const origin = tenantOrigin(subdomain);
const password = 'Password123!';
const email = `ana.${suffix}@example.com`;

let session: ApiSession;
let mfaSecret = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  session = await registerClinicViaApi(request, {
    subdomain,
    clinicName: `Clínica Ávila ${suffix}`.slice(0, 60),
    fullName: 'Ana Titular',
    email,
    password,
  });
});

async function openIntegrations(page: Page) {
  await page.goto(`${origin}/settings/integraciones`);
  await expect(page.getByRole('heading', { level: 1, name: 'Integraciones' })).toBeVisible();
}

async function expectAccessible(page: Page, scope: Parameters<typeof axeInBothThemes>[1], what: string) {
  const report = await axeInBothThemes(page, scope);
  expect(report.light, `axe en claro (${what})`).toEqual([]);
  expect(report.dark, `axe en oscuro (${what})`).toEqual([]);
}

/** Entra; desde que hay segundo factor, también con su código. */
async function enter(page: Page) {
  if (!mfaSecret) return loginAs(page, origin, email, password);
  await page.goto(`${origin}/login`);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  // Cada código vale una vez: se espera al siguiente si hace falta.
  await expect(async () => {
    await page.getByLabel('Código de verificación').fill(totpNow(mfaSecret, 1));
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 4_000 });
  }).toPass({ timeout: 90_000 });
}

test('sin verificación en dos pasos no se crea la clave; con ella se ve una vez, lee y se revoca', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await openIntegrations(page);
  const main = page.getByRole('main');
  await expect(main.getByText('No hay claves')).toBeVisible();
  await expect(main.getByText('No hay destinos')).toBeVisible();
  await expectAccessible(page, main, 'vacío');
  await shot(page, 'integraciones-vacio', 1440);

  const dialog = page.getByRole('dialog');
  const fillKey = async () => {
    await main.getByRole('button', { name: 'Nueva clave' }).click();
    await dialog.getByLabel('Nombre', { exact: true }).fill('Web de la clínica');
    await dialog.getByRole('checkbox', { name: 'Pacientes' }).check();
  };
  await fillKey();
  await expectAccessible(page, dialog, 'formulario de clave');
  await shot(page, 'integraciones-clave', 1440);
  await dialog.getByRole('button', { name: 'Crear clave' }).click();
  await expect(dialog.getByText(/Activa la verificación en dos pasos/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Ir a Mi perfil' }).click();
  await expect(page).toHaveURL(/\/settings\/profile/);

  await page.getByRole('button', { name: 'Activar' }).click();
  await page.getByLabel('Contraseña actual').fill(password);
  await page.getByRole('button', { name: 'Continuar' }).click();
  mfaSecret = (await page.getByTestId('mfa-secret').innerText()).replace(/\s/g, '');
  await page.getByLabel('Código de la app').fill(totpNow(mfaSecret));
  await page.getByRole('button', { name: 'Activar' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Listo' }).click();
  await expect(page.getByText('Quedan 10')).toBeVisible();

  await openIntegrations(page);
  await fillKey();
  await dialog.getByRole('button', { name: 'Crear clave' }).click();
  const secret = dialog.getByTestId('integration-secret');
  await expect(secret).toHaveValue(/^dxk_[\w-]{43}$/);
  const key = await secret.inputValue();
  await expectAccessible(page, dialog, 'clave creada');
  await shot(page, 'integraciones-clave-creada', 1440);
  await dialog.getByRole('button', { name: 'Listo' }).click();
  await expect(dialog).toBeHidden();

  const read = (path: string) =>
    request.get(`${API_URL}/public/v1/${path}`, {
      headers: { ...session.headers, Authorization: `Bearer ${key}` },
    });
  expect((await read('patients')).status()).toBe(200);
  expect((await read('payments')).status()).toBe(403);

  await page.reload();
  const row = main.getByRole('row', { name: /Web de la clínica/ });
  await expect(row).toContainText(key.slice(0, 12));
  await expect(row).not.toContainText('Sin usar');
  await expect(page.locator('body')).not.toContainText(key);
  await row.getByRole('button', { name: /Web de la clínica/ }).click();
  await page.getByRole('menuitem', { name: 'Revocar' }).click();
  await dialog.getByRole('button', { name: 'Revocar' }).click();
  await expect(row).toContainText('Revocada');
  expect((await read('patients')).status()).toBe(401);
});

test('el destino de avisos se crea, enseña sus entregas, se pausa y se quita, también a 390 px', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await openIntegrations(page);
  const main = page.getByRole('main');
  const dialog = page.getByRole('dialog');
  await main.getByRole('button', { name: 'Nuevo destino' }).click();
  await dialog.getByLabel('Nombre', { exact: true }).fill('Panel propio');
  await dialog.getByLabel('Dirección').fill('https://localhost/avisos');
  await dialog.getByRole('button', { name: 'Crear destino' }).click();
  await expect(dialog.getByText('Escribe una dirección completa que empiece por https://')).toBeVisible();
  // `.invalid` no resuelve nunca (RFC 2606): la prueba no sale a Internet, y la API lo rechaza.
  await dialog.getByLabel('Dirección').fill('https://avisos.invalid/');
  await dialog.getByRole('button', { name: 'Crear destino' }).click();
  await expect(dialog.getByText(/Escribe una dirección pública/)).toBeVisible();
  await dialog.getByLabel('Dirección').fill('https://avisos.example.com/dentalix');
  await expectAccessible(page, dialog, 'formulario de destino');
  await shot(page, 'integraciones-destino', 390);
  await dialog.getByRole('button', { name: 'Crear destino' }).click();
  await expect(dialog.getByTestId('integration-secret')).toHaveValue(/^whs_/);
  await dialog.getByRole('button', { name: 'Listo' }).click();
  await expect(dialog).toBeHidden();
  await expectNoHorizontalScroll(page);
  await expectAccessible(page, main, 'con datos a 390');
  await shot(page, 'integraciones-datos', 390);

  const patient = await apiPost<{ id: string }>(request, session, '/patients', {
    firstName: 'Ana',
    lastName: 'Rivas',
    docType: 'NATIONAL_ID',
    docNumber: `INT${suffix}`.slice(0, 20),
    sex: 'F',
  });
  const staff = (await (await request.get(`${API_URL}/staff`, { headers: session.headers })).json()) as {
    userId: string;
  }[];
  const schedule = await request.put(`${API_URL}/locations/schedule`, { headers: session.headers, data: { ranges: [] } });
  expect(schedule.ok()).toBeTruthy();
  const start = new Date(Date.now() + 3 * 86_400_000);
  await apiPost(request, session, '/appointments', {
    patientId: patient.id,
    providerId: staff[0].userId,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
  });

  const menu = async (item: string) => {
    await main.getByRole('button', { name: /acciones.*Panel propio|Panel propio.*acciones/i }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await menu('Ver entregas');
  await expect(dialog.getByText('Cita creada')).toBeVisible();
  await expectAccessible(page, dialog, 'entregas');
  await shot(page, 'integraciones-entregas', 390);
  await page.keyboard.press('Escape');

  await menu('Pausar');
  await expect(main.getByText('En pausa')).toBeVisible();
  await menu('Quitar');
  await dialog.getByRole('button', { name: 'Quitar' }).click();
  await expect(main.getByText('No hay destinos')).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await shot(page, 'integraciones-datos', 1440);
});
