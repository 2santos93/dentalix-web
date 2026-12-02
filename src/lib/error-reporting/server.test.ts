/**
 * @jest-environment node
 */
import { onRequestError } from '@/instrumentation';
import { TEST_DSN, captureTransport } from './capture-transport.testutil';
import { closeServerErrorReporting, initServerErrorReporting } from './server';

/**
 * DX-087: un error del servidor de Next llega al servicio con el request id
 * que puso `proxy.ts` (el mismo que viajó a la API) y sin datos del paciente.
 * Transporte falso: nunca se habla con un servicio real.
 */
describe('servicio de errores del servidor de Next (DX-087)', () => {
  const saved = { ...process.env };
  afterEach(async () => {
    process.env = { ...saved };
    await closeServerErrorReporting();
  });

  it('onRequestError manda el error con request id, ruta plantilla y digest, sin mensaje, URL ni cabeceras', async () => {
    Object.assign(process.env, { NEXT_RUNTIME: 'nodejs', SENTRY_DSN: TEST_DSN });
    const capture = captureTransport();
    initServerErrorReporting(
      { dsn: TEST_DSN, environment: 'test', release: 'web1234' },
      { transport: capture.transport },
    );

    const error = Object.assign(new Error('Paciente Juan Pérez V-12345678\n    at Juan Pérez (V-12345678)'), {
      digest: '1357abc',
    });
    await onRequestError(
      error,
      {
        path: '/patients/0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d?query=Juan',
        method: 'GET',
        headers: {
          'x-request-id': 'web-req-00000001',
          cookie: 'dx_refresh=secreto',
          authorization: 'Bearer eyJ.secreto',
          host: 'clinica-sonrisa.dentalix.app',
        },
      },
      { routePath: '/(app)/patients/[id]', routeType: 'render' },
    );
    await closeServerErrorReporting();

    const [event] = capture.events();
    expect(event).toMatchObject({
      release: 'web1234',
      environment: 'test',
      tags: {
        request_id: 'web-req-00000001',
        route: '/(app)/patients/[id]',
        route_type: 'render',
        method: 'GET',
        digest: '1357abc',
        runtime: 'server',
      },
    });
    const text = capture.raw.join('\n');
    for (const leaked of ['Juan', 'Pérez', '12345678', 'secreto', 'eyJ', 'clinica-sonrisa', '0b6f3c1e']) {
      expect({ leaked, found: text.includes(leaked) }).toEqual({ leaked, found: false });
    }
    const [value] = (event.exception as { values: { type: string; value?: string }[] }).values;
    expect(value.type).toBe('Error');
    expect(value.value).toBeFalsy();
  });

  it('sin SENTRY_DSN onRequestError no carga el módulo del SDK ni hace nada', async () => {
    delete process.env.SENTRY_DSN;
    process.env.NEXT_RUNTIME = 'nodejs';
    let loaded = false;
    await jest.isolateModulesAsync(async () => {
      jest.doMock('./server', () => {
        loaded = true;
        return { reportRequestError: jest.fn() };
      });
      const { onRequestError: isolated } = await import('@/instrumentation');
      await isolated(new Error('x'), { path: '/', method: 'GET', headers: {} }, {});
      const { startServerErrorReporting } = await import('@/instrumentation-node');
      await expect(startServerErrorReporting()).resolves.toBe(false);
    });
    jest.dontMock('./server');
    expect(loaded).toBe(false);
  });
});
