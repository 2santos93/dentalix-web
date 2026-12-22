import { test, expect, type Locator, type Page } from './support/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { accessTokenOf, registerAndLogin } from './support/auth';
import { API_URL } from './support/urls';
import { expectNoHorizontalScroll } from './support/layout';

/**
 * e2e (DX-444): series fotográficas en «Documentos».
 *
 *   1. A 1440: vacío → «Nueva serie» de ortodoncia → 5 fotos → «5 de 8», con
 *      las otras 3 en «Falta»; las fotos también salen en los documentos.
 *   2. Reemplazar una toma conserva la foto anterior en los documentos.
 *   3. A 390: dos columnas sin scroll horizontal y captura desde «Tomar foto».
 *   4. Al recargar, todo sigue ahí. Anular con motivo.
 *
 * Con E2E_QA_DIR guarda capturas en claro y oscuro.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const QA_DIR = process.env.E2E_QA_DIR;

/** `at`: lo que debe verse; la ficha se desplaza dentro de la app, no la página. */
async function shoot(page: Page, name: string, at?: Locator): Promise<void> {
  if (!QA_DIR) return;
  await at?.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await mkdir(QA_DIR, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(QA_DIR, `${name}-${scheme}.png`), fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

/** JPG real y distinto por nombre: la API rechaza un contenido repetido (409). */
async function photo(page: Page, name: string) {
  const base64 = await page.evaluate((text) => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = `hsl(${(text.charCodeAt(text.length - 1) * 47) % 360} 45% 60%)`;
    ctx.fillRect(0, 0, 800, 600);
    ctx.fillStyle = '#fff';
    ctx.font = '64px sans-serif';
    ctx.fillText(text, 60, 320);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }, name);
  return { name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

test('crear una serie, completar tomas, reemplazar, capturar en el móvil y anular (1440 y 390)', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await registerAndLogin(page, {
    subdomain: `test-clinic-series-${suffix}`.slice(0, 63),
    clinicName: `Clinica Series ${suffix}`,
    fullName: 'Dra Series',
    email: `test.user.series.${suffix}@example.com`,
    password: 'Password123!',
  });
  const res = await page.request.post(`${API_URL}/patients`, {
    headers: { 'X-Tenant-Host': new URL(origin).host, Authorization: `Bearer ${await accessTokenOf(page)}` },
    data: {
      firstName: 'Ana',
      lastName: `Series${suffix}`.slice(0, 40),
      docType: 'NATIONAL_ID',
      docNumber: `SER${suffix}`.slice(0, 20),
      sex: 'F',
    },
  });
  expect(res.ok(), `POST /patients falló: ${await res.text()}`).toBeTruthy();
  const patient = (await res.json()) as { id: string };

  const panel = page.locator('#tabpanel-documents');
  const slot = (name: string) => panel.getByRole('listitem', { name, exact: true });
  const toggle = panel.getByRole('button', { name: /^Ortodoncia/ });
  await page.goto(`${origin}/patients/${patient.id}?tab=documents`);

  // --- 1. Vacío, alta y cinco fotos ---
  await expect(panel.getByText('Aún no hay series fotográficas')).toBeVisible({ timeout: 15_000 });
  await shoot(page, 'series-vacio-1440');
  await panel.getByRole('button', { name: 'Nueva serie' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Etiqueta (opcional)').fill('Inicio');
  await shoot(page, 'series-nueva-1440');
  await dialog.getByRole('button', { name: 'Crear serie' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByText('Falta', { exact: true })).toHaveCount(8);

  const first = [
    'Frontal en reposo',
    'Frontal sonriendo',
    'Perfil derecho',
    'Intraoral frontal',
    'Lateral derecha',
  ];
  for (const [i, name] of first.entries()) {
    await panel.getByLabel(`Archivo para ${name}`, { exact: true }).setInputFiles(await photo(page, `toma ${i + 1}`));
  }
  await expect(toggle).toContainText('5 de 8', { timeout: 30_000 });
  await expect(panel.getByText('Falta', { exact: true })).toHaveCount(3);
  await expect(slot('Frontal en reposo').locator('img')).toBeVisible();
  await expect(panel.getByText('toma 5.jpg').first()).toBeVisible();
  await shoot(page, 'series-5de8-1440', toggle);

  // --- 2. Reemplazar conserva la anterior ---
  await panel.getByLabel('Archivo para Frontal en reposo', { exact: true }).setInputFiles(await photo(page, 'toma 9'));
  await expect(panel.getByText('toma 9.jpg').first()).toBeVisible({ timeout: 15_000 });
  await expect(slot('Frontal en reposo')).toHaveAttribute('data-slot-status', 'filled');
  await expect(toggle).toContainText('5 de 8');
  await expect(panel.getByText('toma 1.jpg').first()).toBeVisible();

  // --- 3. Móvil: dos columnas y captura de cámara ---
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalScroll(page);
  const [a, b, c] = await Promise.all(first.slice(0, 3).map((name) => slot(name).boundingBox()));
  expect(a!.y, 'dos por fila').toBeCloseTo(b!.y, 0);
  expect(c!.y).toBeGreaterThan(a!.y);
  const camera = panel.getByLabel('Tomar foto para Lateral izquierda', { exact: true });
  await expect(camera).toHaveAttribute('capture', 'environment');
  await camera.setInputFiles(await photo(page, 'toma 6'));
  await expect(toggle).toContainText('6 de 8', { timeout: 15_000 });
  await shoot(page, 'series-6de8-390', toggle);
  await expectNoHorizontalScroll(page);

  // --- 4. Persiste, se ve y se anula ---
  await page.reload();
  await expect(toggle).toContainText('6 de 8', { timeout: 15_000 });
  await toggle.click();
  await panel.getByRole('button', { name: 'Ver la foto de Lateral izquierda' }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Lateral izquierda' })).toBeVisible();
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'Anular serie' }).click();
  await page.getByRole('dialog').getByLabel('Motivo de la anulación').fill('Serie de prueba');
  await page.getByRole('dialog').getByRole('button', { name: 'Anular serie' }).click();
  await expect(panel.getByText(/Motivo: Serie de prueba/)).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Elegir archivo para/ })).toHaveCount(0);
  await shoot(page, 'series-anulada-390', toggle);
});
