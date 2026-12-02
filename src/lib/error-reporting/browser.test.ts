import { ApiError } from '@/lib/api/api-error';
import { reportBoundaryError } from '@/components/errors/report-boundary-error';
import { TEST_DSN, captureTransport } from './capture-transport.testutil';
import { setBrowserErrorSink } from './browser-sink';

/**
 * DX-087: un error del navegador (el de un `error.tsx` con el 500 de la API)
 * llega al servicio con el request id de la API y el de la página, y sin
 * datos del paciente. Transporte falso: nunca se habla con un servicio real.
 */
describe('servicio de errores del navegador (DX-087)', () => {
  afterEach(() => setBrowserErrorSink(null));

  it('sin servicio encendido, reportBoundaryError no manda nada ni falla', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => reportBoundaryError(new Error('x'))).not.toThrow();
    error.mockRestore();
  });

  it('un 500 de la API atrapado por el error boundary sale con request id y sin datos del paciente', async () => {
    const { initBrowserErrorReporting } = await import('./browser');
    const { close } = await import('@sentry/nextjs');
    const capture = captureTransport();
    initBrowserErrorReporting(
      { dsn: TEST_DSN, environment: 'test', release: 'web1234', pageRequestId: 'page-req-0000001' },
      capture.transport,
    );
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    reportBoundaryError(
      Object.assign(
        new ApiError(500, 'No se pudo guardar a Juan Pérez (V-12345678)', {
          requestId: 'api-req-0000001',
          existingPatient: { id: 'p1', firstName: 'Juan', lastName: 'Pérez' },
        }),
        { digest: '97531ab' },
      ),
    );
    consoleError.mockRestore();
    await close(2000);

    const [event] = capture.events();
    expect(event).toMatchObject({
      release: 'web1234',
      tags: {
        request_id: 'api-req-0000001',
        page_request_id: 'page-req-0000001',
        digest: '97531ab',
        runtime: 'browser',
      },
    });
    const text = capture.raw.join('\n');
    for (const leaked of ['Juan', 'Pérez', '12345678', 'localhost']) {
      expect({ leaked, found: text.includes(leaked) }).toEqual({ leaked, found: false });
    }
    const [value] = (event.exception as { values: { type: string; value?: string }[] }).values;
    expect(value.type).toBe('ApiError');
    expect(value.value).toBeFalsy();
  });
});
