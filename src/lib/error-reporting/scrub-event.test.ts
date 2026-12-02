/**
 * @jest-environment node
 */
import type { ErrorEvent } from '@sentry/nextjs';
import { REDACTED, redactText, scrubBreadcrumb, scrubEvent, templateUrl } from './scrub-event';

const PATIENT_ID = '0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d';

/** Un evento con todo lo que NO puede salir de la web (DX-087). */
function dirtyEvent(): ErrorEvent {
  return {
    type: undefined,
    request: {
      method: 'POST',
      url: `https://clinica-sonrisa.dentalix.app/patients/${PATIENT_ID}?query=Juan%20P%C3%A9rez&doc=12345678`,
      query_string: 'query=Juan%20P%C3%A9rez&doc=12345678',
      data: { firstName: 'Juan', lastName: 'Pérez', documentNumber: 'V-12345678' },
      cookies: { dx_refresh: 'secreto' },
      headers: {
        Authorization: 'Bearer eyJ.secreto',
        Cookie: 'dx_refresh=secreto',
        'X-Api-Token': 'tok',
        Referer: 'https://clinica-sonrisa.dentalix.app/x',
      },
    },
    user: { id: 'user-1', email: 'doctora@clinica.com', username: 'Dra. Ana Gómez', ip_address: '190.1.2.3' },
    transaction: `/patients/${PATIENT_ID}`,
    exception: {
      values: [
        {
          type: 'RangeError',
          value: 'Incorrect currency code "Juan Pérez V-12345678"\n    at Juan Pérez (V-12345678)',
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              {
                filename: 'https://clinica-sonrisa.dentalix.app/_next/static/chunks/app/page.js',
                function: 'render',
                lineno: 1,
                colno: 200,
                in_app: true,
                vars: { name: 'Juan' },
              },
              // Lo que el SDK saca de una línea del mensaje que empieza por «at».
              { filename: 'V-12345678', function: 'Juan Pérez', in_app: true },
              { filename: '<anonymous>', function: 'Juan', lineno: 1, colno: 1 },
            ],
          },
        },
      ],
    },
    tags: { request_id: 'req-12345', page_request_id: 'page-12345', clinic: 'Clínica Sonrisa', digest: '123abc' },
    extra: { patient: { firstName: 'Juan' }, phone: '+58 414 5551234', attempts: 2, accessToken: 'a' },
    contexts: { browser: { name: 'Chrome' }, patient: { firstName: 'Juan' } },
    breadcrumbs: [
      { category: 'console', message: 'Paciente Juan Pérez' },
      { category: 'ui.click', message: 'button[aria-label="Juan Pérez"]' },
      {
        category: 'fetch',
        type: 'http',
        data: { method: 'GET', url: `/api/v1/patients?query=Juan&doc=12345678`, status_code: 500 },
      },
      { category: 'navigation', data: { from: `/patients/${PATIENT_ID}`, to: '/agenda?d=1' } },
    ],
  };
}

describe('scrubber de la web (DX-087)', () => {
  it('no deja ningún dato del paciente, de la petición ni credenciales', () => {
    const text = JSON.stringify(scrubEvent(dirtyEvent()));
    for (const leaked of [
      'Juan',
      'Pérez',
      '12345678',
      'doctora@',
      'Gómez',
      '190.1.2.3',
      'secreto',
      'eyJ',
      'tok"',
      '5551234',
      'clinica-sonrisa',
      'Sonrisa',
      PATIENT_ID,
    ]) {
      expect({ leaked, found: text.includes(leaked) }).toEqual({ leaked, found: false });
    }
  });

  it('petición: solo método y ruta plantilla; usuario: solo id; transacción plantilla', () => {
    const out = scrubEvent(dirtyEvent());
    expect(out.request).toEqual({ method: 'POST', url: '/patients/:id' });
    expect(out.user).toEqual({ id: 'user-1' });
    expect(out.transaction).toBe('/patients/:id');
  });

  it('excepción: tipo y marcos reales sin mensaje; fuera los marcos sacados del mensaje', () => {
    const [value] = scrubEvent(dirtyEvent()).exception!.values!;
    expect(value).toEqual({
      type: 'RangeError',
      mechanism: { type: 'onerror', handled: false },
      stacktrace: {
        frames: [
          {
            filename: '/_next/static/chunks/app/page.js',
            module: undefined,
            function: 'render',
            lineno: 1,
            colno: 200,
            in_app: true,
          },
        ],
      },
    });
  });

  it('etiquetas por lista cerrada; extra sin claves personales; solo contextos estándar', () => {
    const out = scrubEvent(dirtyEvent());
    expect(out.tags).toEqual({ request_id: 'req-12345', page_request_id: 'page-12345', digest: '123abc' });
    expect(out.extra).toEqual({ patient: REDACTED, phone: REDACTED, attempts: 2, accessToken: REDACTED });
    expect(out.contexts).toEqual({ browser: { name: 'Chrome' } });
  });

  it('migas: fuera consola y clics; red y navegación con URL plantilla', () => {
    expect(scrubEvent(dirtyEvent()).breadcrumbs).toEqual([
      {
        type: 'http',
        category: 'fetch',
        level: undefined,
        timestamp: undefined,
        message: undefined,
        data: { method: 'GET', status_code: 500, url: '/api/v1/patients' },
      },
      {
        type: undefined,
        category: 'navigation',
        level: undefined,
        timestamp: undefined,
        message: undefined,
        data: { from: '/patients/:id', to: '/agenda' },
      },
    ]);
    expect(scrubBreadcrumb({ category: 'ui.input', message: 'x' })).toBeNull();
  });

  it('templateUrl y redactText', () => {
    expect(templateUrl('/anamnesis/abcdefghijklmnopqrstuvwxyz012345?x=1')).toBe('/anamnesis/:id');
    expect(templateUrl('/pacientes/V-12345678/ficha')).toBe('/pacientes/:id/ficha');
    expect(redactText(`a@b.co ${PATIENT_ID} +58 414-555-1234 pieza 36`)).toBe('[email] :id [number] pieza 36');
  });
});
