import { test, expect, type APIRequestContext, type Page } from './support/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { accessTokenOf, registerAndLogin } from './support/auth';
import { API_URL } from './support/urls';
import { shot } from './support/qa-shot';

/**
 * e2e (DX-066): deudas del periodontograma.
 *
 *   1. ADMIN: Ajustes › Periodontograma → umbrales 5 / 7 mm.
 *   2. Cuatro exámenes FINAL (por la API) y un borrador desde la ficha: la
 *      carta colorea con los umbrales de la clínica (5 ámbar, 7 rojo, 4 nada)
 *      y el nombre de la celda dice la alerta (FE-038).
 *   3. Furca MP/DP (sitios ML/DL) en molares superiores, L en inferiores, CALC
 *      y notas: se guardan y siguen ahí al recargar (y en la API).
 *   4. Comparación de 2 y de 4 FINAL: Δ por sitio con el empeoramiento ≥ 2 mm
 *      resaltado, la evolución (BOP% y sitios ≥ alerta / ≥ severo).
 *   5. Informe A4 del paciente desde un FINAL: semáforo por sextante,
 *      comparación con el anterior y UNA hoja (page.pdf + pdfinfo).
 *   6. A 390 px: celdas de ≥ 40 px y autoavance con texto del teclado virtual
 *      (insertText: solo beforeinput/input, sin keydown).
 *
 * Con `E2E_QA_DIR` deja las capturas de QA (390/1440, claro y oscuro).
 */
const rawSuffix = process.env.E2E_RUN_SUFFIX ?? randomUUID();
const suffix = rawSuffix.replace(/[^a-z0-9]/gi, '').toLowerCase();
const clinicName = `Clinica Perio Caracas ${suffix}`;
const subdomain = `test-clinic-perio66-${suffix}`;
const email = `test.user.perio66.${suffix}@example.com`;
const password = 'Password123!';

type Site = 'MB' | 'B' | 'DB' | 'ML' | 'L' | 'DL';
interface SiteInput {
  toothFdi: number;
  site: Site;
  probingMm?: number | null;
  recessionMm?: number | null;
  bleeding?: boolean;
  furcation?: number | null;
  calculus?: boolean;
}

function headers(origin: string, token: string) {
  return { Authorization: `Bearer ${token}`, 'X-Tenant-Host': new URL(origin).host };
}

async function seedPatient(request: APIRequestContext, origin: string, token: string): Promise<string> {
  const res = await request.post(`${API_URL}/patients`, {
    headers: headers(origin, token),
    data: {
      firstName: 'Ana',
      lastName: `Rondón${suffix}`.slice(0, 40),
      docType: 'NATIONAL_ID',
      docNumber: `V${suffix}`.slice(0, 20),
      sex: 'F',
    },
  });
  expect(res.ok(), `POST /patients falló: ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** Un examen FINAL por la API: crear, medir y finalizar. */
async function seedFinalExam(
  request: APIRequestContext,
  origin: string,
  token: string,
  patientId: string,
  examDate: string,
  sites: SiteInput[],
): Promise<string> {
  const base = `${API_URL}/patients/${patientId}/perio-exams`;
  const created = await request.post(base, { headers: headers(origin, token), data: { examDate } });
  expect(created.ok(), `POST perio-exams falló: ${await created.text()}`).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const saved = await request.put(`${base}/${id}/measures`, {
    headers: headers(origin, token),
    data: { sites, teeth: [] },
  });
  expect(saved.ok(), `PUT measures falló: ${await saved.text()}`).toBeTruthy();
  const fin = await request.post(`${base}/${id}/finalize`, { headers: headers(origin, token) });
  expect(fin.ok(), `finalize falló: ${await fin.text()}`).toBeTruthy();
  return id;
}

/** Sitios de un examen de evolución: el 16 MB empeora, el 26 B mejora. */
function examSites(pd16: number, pd26: number, bleeding: boolean): SiteInput[] {
  return [
    { toothFdi: 16, site: 'MB', probingMm: pd16, recessionMm: 1, bleeding },
    { toothFdi: 16, site: 'B', probingMm: 3, bleeding: false },
    { toothFdi: 26, site: 'B', probingMm: pd26, bleeding },
    { toothFdi: 11, site: 'B', probingMm: 2 },
    { toothFdi: 46, site: 'B', probingMm: 3, bleeding },
    { toothFdi: 31, site: 'B', probingMm: 2 },
  ];
}

function pdfPages(pdf: Buffer): number {
  const dir = mkdtempSync(path.join(tmpdir(), 'perio-report-'));
  const file = path.join(dir, 'informe.pdf');
  writeFileSync(file, pdf);
  const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
  const pages = /^Pages:\s+(\d+)/m.exec(info);
  const size = /^Page size:\s+([\d.]+) x ([\d.]+)/m.exec(info);
  // A4 = 595 × 842 pt.
  expect(size && Math.round(Number(size[1])), info).toBe(595);
  expect(size && Math.round(Number(size[2])), info).toBe(842);
  return Number(pages?.[1] ?? 0);
}

async function noPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('DX-066: umbrales del ADMIN, furca MP/DP + CALC + notas, comparación 2–4, informe A4 y celdas a 390 px', async ({
  page,
  context,
}) => {
  test.setTimeout(360_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await registerAndLogin(page, {
    subdomain,
    clinicName,
    fullName: 'Dra María Rondón',
    email,
    password,
  });
  const token = await accessTokenOf(page);
  const patientId = await seedPatient(page.request, origin, token);

  // --- 1. Umbrales (solo ADMIN) ---
  await test.step('Ajustes › Periodontograma: 5 / 7 mm', async () => {
    await page.goto(`${origin}/settings`);
    await page.getByRole('link', { name: /Periodontograma/ }).click();
    await expect(page).toHaveURL(/\/settings\/periodontograma$/);
    const alert = page.getByRole('textbox', { name: /Alerta desde/ });
    await expect(alert).toHaveValue('4', { timeout: 15_000 });
    await shot(page, 'settings', 1440);
    // Alerta ≥ severo: lo frena la pantalla.
    await alert.fill('6');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('El umbral de alerta debe ser menor que el severo.')).toBeVisible();
    await alert.fill('5');
    await page.getByRole('textbox', { name: /Severo desde/ }).fill('7');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Umbrales guardados.')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await noPageOverflow(page);
    await shot(page, 'settings', 390);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // --- 2. Cuatro FINAL (16 MB: 3 → 4 → 5 → 7; 26 B: 7 → 6 → 5 → 4) ---
  const finals: string[] = [];
  for (const [date, pd16, pd26, bleeding] of [
    ['2025-11-10', 3, 7, true],
    ['2026-02-10', 4, 6, true],
    ['2026-05-10', 5, 5, false],
    ['2026-08-10', 7, 4, true],
  ] as const) {
    finals.push(await seedFinalExam(page.request, origin, token, patientId, date, examSites(pd16, pd26, bleeding)));
  }

  await page.goto(`${origin}/patients/${patientId}?tab=perio`);
  const panel = page.locator('#tabpanel-perio');
  await expect(panel.getByText('Umbrales de la clínica: alerta ≥ 5 mm · severo ≥ 7 mm.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(panel.getByRole('link', { name: 'Cambiar umbrales' })).toBeVisible();

  // --- 3. Borrador: colores, furca MP/DP, CALC y notas ---
  await test.step('borrador con furca MP/DP, CALC y notas', async () => {
    await panel.getByRole('button', { name: 'Nuevo examen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo examen periodontal' });
    await dialog.getByRole('button', { name: 'Crear examen' }).click();
    await expect(dialog).toBeHidden();
    const upper = panel.getByRole('table', { name: 'Arcada superior' });
    const lower = panel.getByRole('table', { name: 'Arcada inferior' });
    await upper.getByRole('textbox', { name: 'Sondaje 16 DB' }).click();
    await page.keyboard.type('457');
    await expect(upper.getByRole('textbox', { name: 'Sondaje 16 DB' })).not.toHaveAttribute('data-tone');
    await expect(upper.getByRole('textbox', { name: 'Sondaje 16 B, bolsa en alerta' })).toHaveAttribute(
      'data-tone',
      'alert',
    );
    await expect(upper.getByRole('textbox', { name: 'Sondaje 16 MB, bolsa severa' })).toHaveAttribute(
      'data-tone',
      'severe',
    );
    await expect(panel.getByText('Sondaje en ámbar: bolsa en alerta (≥ 5 mm). En rojo: bolsa severa (≥ 7 mm).')).toBeVisible();
    const indices = panel.getByRole('region', { name: 'Índices' });
    await expect(indices.getByText('Sitios ≥ 5 mm (alerta)')).toBeVisible();

    // Furca: solo molares; superiores B/MP/DP, inferiores B/L.
    await expect(upper.getByRole('combobox', { name: /^Furca 16 / })).toHaveCount(3);
    await expect(upper.getByRole('combobox', { name: /^Furca 15 / })).toHaveCount(0);
    await expect(lower.getByRole('combobox', { name: /^Furca 46 / })).toHaveCount(2);
    await upper.getByRole('combobox', { name: 'Furca 16 MP' }).selectOption('2');
    await upper.getByRole('combobox', { name: 'Furca 26 DP' }).selectOption('1');
    await lower.getByRole('combobox', { name: 'Furca 46 L' }).selectOption('3');
    // CALC del 16 MB y, con flechas (FE-038), el sangrado del 16 B.
    await upper.getByRole('button', { name: 'Cálculo 16 MB' }).click();
    await expect(upper.getByRole('button', { name: 'Cálculo 16 MB' })).toHaveAttribute('aria-pressed', 'true');
    await upper.getByRole('button', { name: 'Sangrado 16 DB' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(upper.getByRole('button', { name: 'Sangrado 16 B' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(upper.getByRole('button', { name: 'Sangrado 16 B' })).toHaveAttribute('aria-pressed', 'true');

    await panel.getByRole('textbox', { name: 'Notas del examen' }).fill('Control en 3 meses tras el raspado.');
    await shot(page, 'editor', 1440);
    await panel.getByRole('button', { name: 'Guardar' }).click();
    await expect(panel.getByText('Cambios guardados')).toBeVisible();

    // Solo notas → PATCH.
    const patch = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/perio-exams/'));
    await panel.getByRole('textbox', { name: 'Notas del examen' }).fill('Control en 3 meses. Reforzar higiene interproximal.');
    await panel.getByRole('button', { name: 'Guardar' }).click();
    await patch;
    await expect(panel.getByText('Cambios guardados')).toBeVisible();

    await page.reload();
    const table = panel.getByRole('table', { name: 'Histórico de exámenes periodontales' });
    await expect(table).toBeVisible({ timeout: 15_000 });
    await table.getByRole('row').filter({ hasText: 'Borrador' }).getByRole('button', { name: /Abrir examen/ }).click();
    const reUpper = panel.getByRole('table', { name: 'Arcada superior' });
    await expect(reUpper.getByRole('combobox', { name: 'Furca 16 MP' })).toHaveValue('2');
    await expect(reUpper.getByRole('combobox', { name: 'Furca 26 DP' })).toHaveValue('1');
    await expect(panel.getByRole('table', { name: 'Arcada inferior' }).getByRole('combobox', { name: 'Furca 46 L' })).toHaveValue('3');
    await expect(reUpper.getByRole('button', { name: 'Cálculo 16 MB' })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('textbox', { name: 'Notas del examen' })).toHaveValue(
      'Control en 3 meses. Reforzar higiene interproximal.',
    );

    // Y en la API: MP = sitio ML, DP = sitio DL; CALC en el bit de cálculo.
    const list = await page.request.get(`${API_URL}/patients/${patientId}/perio-exams`, { headers: headers(origin, token) });
    const draftId = ((await list.json()) as { id: string; status: string }[]).find((e) => e.status === 'DRAFT')!.id;
    const detail = (await (
      await page.request.get(`${API_URL}/patients/${patientId}/perio-exams/${draftId}`, { headers: headers(origin, token) })
    ).json()) as { sites: (SiteInput & { calculus: boolean })[]; notes: string | null };
    const at = (fdi: number, s: Site) => detail.sites.find((x) => x.toothFdi === fdi && x.site === s);
    expect(at(16, 'ML')?.furcation).toBe(2);
    expect(at(26, 'DL')?.furcation).toBe(1);
    expect(at(46, 'L')?.furcation).toBe(3);
    expect(at(16, 'MB')?.calculus).toBe(true);
    expect(detail.notes).toBe('Control en 3 meses. Reforzar higiene interproximal.');

    // --- 6. A 390 px: celdas ≥ 40 px y autoavance con el teclado virtual ---
    await page.setViewportSize({ width: 390, height: 844 });
    const cell = reUpper.getByRole('textbox', { name: 'Sondaje 15 DB' });
    await cell.scrollIntoViewIfNeeded();
    for (const control of [
      cell,
      reUpper.getByRole('button', { name: 'Sangrado 15 DB' }),
      reUpper.getByRole('combobox', { name: 'Furca 16 MP' }),
    ]) {
      const box = await control.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(40);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    }
    await cell.focus();
    // insertText = lo que manda un teclado virtual: beforeinput/input sin keydown.
    await page.keyboard.insertText('3');
    await expect(cell).toHaveValue('3');
    await expect(reUpper.getByRole('textbox', { name: 'Sondaje 15 B' })).toBeFocused();
    await page.keyboard.insertText('6');
    await expect(reUpper.getByRole('textbox', { name: 'Sondaje 15 B, bolsa en alerta' })).toHaveValue('6');
    await expect(reUpper.getByRole('textbox', { name: 'Sondaje 15 MB' })).toBeFocused();
    await noPageOverflow(page);
    await shot(page, 'editor', 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Lo tecleado a 390 px no se guarda: «Salir sin guardar».
    await panel.getByRole('button', { name: 'Volver al histórico' }).click();
    await page.getByRole('dialog', { name: '¿Salir sin guardar?' }).getByRole('button', { name: 'Salir sin guardar' }).click();
  });

  // --- 4. Comparación 2 y 4 ---
  await test.step('comparación de 2 y de 4 FINAL', async () => {
    await panel.getByRole('button', { name: 'Comparar exámenes' }).click();
    const picker = panel.getByRole('group', { name: /Exámenes a comparar/ });
    await expect(picker.getByRole('checkbox')).toHaveCount(4);
    await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(2);
    const sites = panel.getByRole('table', { name: 'Sondaje y NIC por sitio' });
    // Dos más recientes: 16 MB 5 → 7 (+2, empeora); 26 B 5 → 4 (−1, sin marcar).
    const row16 = sites.getByRole('row', { name: /^16 MB/ });
    await expect(row16).toHaveAttribute('data-worsened', 'true', { timeout: 15_000 });
    await expect(row16).toContainText('+2');
    await expect(row16).toContainText('Empeora');
    await expect(sites.getByRole('row', { name: /^26 B/ })).not.toHaveAttribute('data-improved');
    await expect(panel.getByText(/1 sitio empeora y 0 mejoran 2 mm o más/)).toBeVisible();

    // Los cuatro: 16 MB 3 → 7 (+4) y 26 B 7 → 4 (−3, mejora).
    await picker.getByRole('checkbox', { checked: false }).first().check();
    await picker.getByRole('checkbox', { checked: false }).first().check();
    await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(4);
    await expect(panel.getByText('Como mucho 4: quita uno para elegir otro.')).toBeVisible();
    await expect(sites.getByRole('row', { name: /^16 MB/ })).toContainText('+4');
    await expect(sites.getByRole('row', { name: /^26 B/ })).toHaveAttribute('data-improved', 'true');
    await expect(panel.getByText(/1 sitio empeora y 1 mejora 2 mm o más/)).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Sangrado al sondaje (%)' })).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Sitios con bolsa' })).toBeVisible();
    const indices = panel.getByRole('table', { name: 'Índices de cada examen' });
    await expect(indices.getByRole('row', { name: /Sitios ≥ 5 mm \(alerta\)/ })).toBeVisible();
    await panel.getByRole('radio', { name: /Empeoran/ }).click();
    await expect(sites.getByRole('row', { name: /^26 B/ })).toHaveCount(0);
    await panel.getByRole('radio', { name: /Todos/ }).click();
    await shot(page, 'compare', 1440);
    await page.setViewportSize({ width: 390, height: 844 });
    await noPageOverflow(page);
    await shot(page, 'compare', 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await panel.getByRole('button', { name: 'Volver al histórico' }).click();
  });

  // --- 5. Informe A4 desde el último FINAL ---
  await test.step('informe para el paciente: una hoja A4', async () => {
    const table = panel.getByRole('table', { name: 'Histórico de exámenes periodontales' });
    await table.getByRole('row').filter({ hasText: 'Finalizado' }).first().getByRole('button', { name: /Abrir examen/ }).click();
    const link = panel.getByRole('link', { name: /Informe para el paciente/ });
    await expect(link).toHaveAttribute('href', `/print/patients/${patientId}/perio-report?exam=${finals[3]}`);
    const [report] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await report.setViewportSize({ width: 1440, height: 900 });
    await expect(report.getByRole('heading', { name: 'Informe de tus encías' })).toBeVisible({ timeout: 15_000 });
    await expect(report.getByText(clinicName)).toBeVisible();
    const upperList = report.getByRole('list', { name: 'Dientes de arriba' });
    // 16 MB 7 mm (≥ severo 7) → «Necesita tratamiento», peor que antes (5 mm: «Vigilar»).
    await expect(upperList.getByRole('listitem', { name: /Arriba, lado derecho: Necesita tratamiento\. Peor que antes/ })).toBeVisible();
    // 26 B 4 mm (< 5) con sangrado → «Vigilar» por el sangrado; antes 5 mm → «Vigilar».
    await expect(upperList.getByRole('listitem', { name: /Arriba, lado izquierdo: Vigilar\. Igual que antes/ })).toBeVisible();
    await expect(report.getByRole('row', { name: /Encía que sangra/ })).toBeVisible();
    await expect(report.getByRole('button', { name: 'Imprimir' })).toBeEnabled();
    await shot(report, 'report', 1440);
    await report.setViewportSize({ width: 390, height: 844 });
    await noPageOverflow(report);
    await shot(report, 'report', 390);

    await report.emulateMedia({ media: 'print' });
    await expect(report.getByRole('toolbar', { name: 'Acciones del informe periodontal' })).toBeHidden();
    const qaDir = process.env.E2E_QA_DIR;
    const pdf = await report.pdf({ preferCSSPageSize: true, ...(qaDir ? { path: path.join(qaDir, 'report-a4.pdf') } : {}) });
    expect(pdfPages(pdf)).toBe(1);
    await report.close();
  });
});
