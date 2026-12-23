import { test, expect, type APIRequestContext } from './support/test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { accessTokenOf, registerAndLogin } from './support/auth';
import { API_URL } from './support/urls';
import { shot } from './support/qa-shot';

/**
 * e2e (DX-573): diagnóstico periodontal asistido. Un examen finalizado con NIC
 * interproximal de 5 mm y furca II propone el estadio III y dice por qué; un
 * dato nuevo recalcula; nada se guarda hasta que el profesional confirma;
 * cambiarlo es una adenda con motivo; el informe del paciente lo cuenta y
 * sigue cabiendo en una hoja.
 */
const suffix = (process.env.E2E_RUN_SUFFIX ?? randomUUID()).replace(/[^a-z0-9]/gi, '').toLowerCase();

async function seedExam(request: APIRequestContext, origin: string, token: string) {
  const headers = { Authorization: `Bearer ${token}`, 'X-Tenant-Host': new URL(origin).host };
  const call = async (method: 'post' | 'put', url: string, data: object = {}) => {
    const res = await request[method](`${API_URL}${url}`, { headers, data });
    expect(res.ok(), `${method} ${url}: ${await res.text()}`).toBeTruthy();
    return (await res.json()) as { id: string };
  };
  const { id: patientId } = await call('post', '/patients', {
    firstName: 'Ana',
    lastName: `Rondón${suffix}`.slice(0, 40),
    docType: 'NATIONAL_ID',
    docNumber: `V${suffix}`.slice(0, 20),
    sex: 'F',
    birthDate: '1976-03-01',
  });
  const base = `/patients/${patientId}/perio-exams`;
  const healthy = [1, 2, 3, 4].flatMap((q) =>
    [1, 2, 3, 4, 5, 6, 7].flatMap((t) =>
      ['MB', 'DB', 'ML', 'DL'].map((site) => ({ toothFdi: q * 10 + t, site, probingMm: 2, recessionMm: -2 })),
    ),
  );
  const deep = new Map([
    ['16:MB', [4, 1]],
    ['26:DB', [3, 0]],
  ]);
  // El anterior, igual: el informe lleva también la comparación (lo más alto que puede salir).
  let examId = '';
  for (const examDate of ['2025-10-10', '2026-04-10']) {
    const { id } = await call('post', base, { examDate });
    await call('put', `${base}/${id}/measures`, {
      sites: [
        ...healthy.map((s) => {
          const m = deep.get(`${s.toothFdi}:${s.site}`);
          return m ? { ...s, probingMm: m[0], recessionMm: m[1] } : s;
        }),
        { toothFdi: 16, site: 'B', probingMm: 3, recessionMm: 0, furcation: 2 },
      ],
      teeth: [],
    });
    await call('post', `${base}/${id}/finalize`);
    examId = id;
  }
  return { patientId, examId };
}

test('DX-573: sugerencia con su porqué, confirmación, adenda e informe del paciente', async ({ page, context }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await registerAndLogin(page, {
    subdomain: `test-clinic-perio573-${suffix}`,
    clinicName: `Clinica Perio Caracas ${suffix}`,
    fullName: 'Dra María Rondón',
    email: `test.user.perio573.${suffix}@example.com`,
    password: 'Password123!',
  });
  const { patientId, examId } = await seedExam(page.request, origin, await accessTokenOf(page));
  const openExam = async () => {
    await page.goto(`${origin}/patients/${patientId}?tab=perio`);
    await page
      .getByRole('button', { name: /^Abrir examen/ })
      .first()
      .click();
  };
  await openExam();
  const block = page.getByRole('region', { name: 'Diagnóstico', exact: true });
  const status = block.getByRole('region', { name: 'Sugerencia' }).getByRole('status').first();

  const capture = async (name: string, width: number) => {
    await block.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(page, `dx573-${name}`, width);
  };

  await test.step('propone el estadio III y explica qué lo decide', async () => {
    await expect(status).toHaveText('Periodontitis estadio III, localizada, grado B');
    const why = block.getByRole('list', { name: 'Estadio III' });
    await expect(why.getByRole('listitem')).toHaveText([
      'Pérdida de inserción interproximal máxima de 5 mm (diente 16) (lo decide)',
      'Furca de clase II (diente 16) (lo decide)',
    ]);
    await expect(block.getByText(/^Sin contestar: pérdida ósea en la radiografía/)).toBeVisible();
    await capture('sugerencia', 1440);
  });

  await test.step('un dato nuevo recalcula, y sin elegir no se guarda', async () => {
    await block.getByRole('textbox', { name: 'Pérdida ósea en la radiografía (%)' }).fill('60');
    await expect(status).toHaveText('Periodontitis estadio III, localizada, grado C');
    await block.getByRole('button', { name: 'Confirmar diagnóstico' }).click();
    await expect(block.getByRole('combobox', { name: 'Diagnóstico' })).toBeFocused();
    await openExam();
    await expect(status).toHaveText('Periodontitis estadio III, localizada, grado B');
  });

  await test.step('confirma la sugerencia', async () => {
    await block.getByRole('button', { name: 'Usar la sugerencia' }).click();
    await block.getByRole('button', { name: 'Confirmar diagnóstico' }).click();
    await expect(block.getByText('Diagnóstico confirmado.')).toBeVisible();
    await expect(block.getByText(/^Confirmado por Dra María Rondón/)).toBeVisible();
  });

  await test.step('cambiarlo exige una adenda con motivo y conserva el anterior', async () => {
    await block.getByRole('button', { name: 'Cambiar con una adenda' }).click();
    await block.getByRole('textbox', { name: 'Dientes perdidos por periodontitis' }).fill('6');
    await block.getByRole('textbox', { name: 'Pérdida ósea en la radiografía (%)' }).fill('60');
    await expect(status).toHaveText('Periodontitis estadio IV, localizada, grado C');
    await block.getByRole('button', { name: 'Usar la sugerencia' }).click();
    await block.getByRole('button', { name: 'Guardar adenda' }).click();
    await expect(block.getByText('Escribe el motivo, con al menos 10 caracteres.')).toBeVisible();
    await capture('adenda', 1440);
    await block.getByRole('textbox', { name: 'Motivo del cambio' }).fill('Consta la pérdida de seis dientes');
    await block.getByRole('button', { name: 'Guardar adenda' }).click();
    await expect(block.getByText('Adenda guardada.')).toBeVisible();
    await openExam();
    await expect(block.getByText('Periodontitis estadio IV, localizada, grado C')).toBeVisible();
    await block.getByRole('button', { name: /^Versiones anteriores/ }).click();
    await expect(block.getByText('Periodontitis estadio III, localizada, grado B')).toBeVisible();
    await capture('confirmado', 1440);
  });

  await test.step('a 390 px no se desborda', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await block.getByRole('button', { name: 'Cambiar con una adenda' }).click();
    await expect(block.getByRole('button', { name: 'Guardar adenda' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await capture('adenda', 390);
  });

  await test.step('el informe del paciente lo cuenta en una hoja', async () => {
    const report = await context.newPage();
    await report.goto(`${origin}/print/patients/${patientId}/perio-report?exam=${examId}`);
    await expect(report.getByRole('heading', { name: 'Tu diagnóstico' })).toBeVisible();
    await expect(report.getByText(/^Tienes periodontitis/)).toBeVisible();
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'perio-dx-')), 'informe.pdf');
    writeFileSync(file, await report.pdf({ preferCSSPageSize: true, printBackground: true }));
    expect(execFileSync('pdfinfo', [file], { encoding: 'utf8' })).toMatch(/^Pages:\s+1$/m);
    await shot(report, 'dx573-informe', 1440);
  });
});
