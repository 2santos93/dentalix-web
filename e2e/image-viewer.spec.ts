import { test, expect, type Page } from './support/test';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { accessTokenOf, registerAndLogin } from './support/auth';
import { API_URL } from './support/urls';
import { expectNoHorizontalScroll } from './support/layout';

/**
 * e2e (DX-008-bis): visor de imágenes desde «Documentos». Abre una foto, hace
 * zoom con el teclado, invierte, la compara con otra y descarga el PNG, del que
 * se miran los píxeles: los ajustes salen en la copia. A 390, sin scroll
 * horizontal. Con E2E_QA_DIR guarda capturas en claro y oscuro.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();
const QA_DIR = process.env.E2E_QA_DIR;

async function shoot(page: Page, name: string): Promise<void> {
  if (!QA_DIR) return;
  await mkdir(QA_DIR, { recursive: true });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(QA_DIR, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

/** Imagen lisa de un color, 400×300. */
async function solid(page: Page, name: string, color: string) {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 400, 300);
    return canvas.toDataURL('image/png').split(',')[1];
  }, color);
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

test('zoom, inversión, comparación y PNG de dos fotos (1440 y 390)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await registerAndLogin(page, {
    subdomain: `test-clinic-visor-${suffix}`.slice(0, 63),
    clinicName: `Clinica Visor ${suffix}`,
    fullName: 'Dra Visor',
    email: `test.user.visor.${suffix}@example.com`,
    password: 'Password123!',
  });
  const headers = { 'X-Tenant-Host': new URL(origin).host, Authorization: `Bearer ${await accessTokenOf(page)}` };
  const res = await page.request.post(`${API_URL}/patients`, {
    headers,
    data: {
      firstName: 'Ana',
      lastName: 'Visor',
      docType: 'NATIONAL_ID',
      docNumber: `VIS${suffix}`.slice(0, 20),
      sex: 'F',
    },
  });
  expect(res.ok(), `POST /patients falló: ${await res.text()}`).toBeTruthy();
  const patient = (await res.json()) as { id: string };
  for (const [name, color] of [
    ['roja.png', '#ff0000'],
    ['azul.png', '#0000ff'],
  ]) {
    const up = await page.request.post(`${API_URL}/patients/${patient.id}/documents`, {
      headers,
      multipart: { category: 'PHOTO', clinicalDate: '2026-03-01', file: await solid(page, name, color) },
    });
    expect(up.ok(), `subida de ${name}: ${await up.text()}`).toBeTruthy();
  }

  await page.goto(`${origin}/patients/${patient.id}?tab=documents`);
  await page.getByRole('button', { name: 'Ver roja.png' }).click({ timeout: 15_000 });
  const dialog = page.getByRole('dialog', { name: 'roja.png' });
  await expect(dialog.getByRole('img', { name: 'roja.png' })).toBeVisible();
  await shoot(page, 'visor-una-1440');

  // Comparar, y el teclado mueve los dos paneles.
  const select = dialog.getByLabel('Comparar con otra imagen');
  await select.selectOption({ index: 1 });
  const blue = dialog.getByRole('img', { name: 'azul.png' });
  await expect(blue).toBeVisible();
  const red = dialog.getByRole('group', { name: /^roja\.png/ });
  await red.focus();
  await page.keyboard.press('+');
  for (const name of ['roja.png', 'azul.png']) {
    await expect(dialog.getByRole('img', { name }).locator('..')).toHaveAttribute('style', /scale\(1\.25\)/);
  }
  // Solo la roja se invierte: es la activa.
  await dialog.getByRole('button', { name: 'Invertir' }).click();
  await shoot(page, 'visor-dos-1440');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Descargar PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('comparacion.png');
  const base64 = (await readFile(await download.path())).toString('base64');
  const colors = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const at = (x: number) => [...ctx.getImageData(img.width * x, 600, 1, 1).data].slice(0, 3);
    return [at(0.25), at(0.75)];
  }, base64);
  expect(colors, 'la roja invertida es cian; la azul, igual').toEqual([
    [0, 255, 255],
    [0, 0, 255],
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalScroll(page);
  await shoot(page, 'visor-dos-390');
  // Dos es el tope en el móvil.
  await expect(select).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
