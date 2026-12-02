/**
 * @jest-environment node
 */
import { errorReportingOrigin, errorReportingWarnings, readErrorReportingConfig } from './config';

describe('configuración del servicio de errores de la web (DX-087)', () => {
  it('sin SENTRY_DSN, apagado (null) y sin avisos', () => {
    expect(readErrorReportingConfig({ NODE_ENV: 'production' })).toBeNull();
    expect(readErrorReportingConfig({ SENTRY_DSN: '  ' })).toBeNull();
    expect(errorReportingWarnings({})).toEqual([]);
    expect(errorReportingOrigin(null)).toBeNull();
  });

  it('un DSN inválido deja el servicio apagado y avisa sin repetir el valor', () => {
    expect(readErrorReportingConfig({ SENTRY_DSN: 'dsn-secreto-roto' })).toBeNull();
    const [warning] = errorReportingWarnings({ SENTRY_DSN: 'dsn-secreto-roto' });
    expect(warning).toMatch(/SENTRY_DSN/);
    expect(warning).not.toContain('dsn-secreto-roto');
  });

  it('release = APP_VERSION, entorno = SENTRY_ENVIRONMENT o NODE_ENV, y el origen del DSN para la CSP', () => {
    const config = readErrorReportingConfig({
      SENTRY_DSN: 'https://abc123@o1.ingest.sentry.io/42',
      APP_VERSION: 'abc1234',
      NODE_ENV: 'production',
    });
    expect(config).toEqual({
      dsn: 'https://abc123@o1.ingest.sentry.io/42',
      environment: 'production',
      release: 'abc1234',
    });
    expect(errorReportingOrigin(config)).toBe('https://o1.ingest.sentry.io');
    expect(
      readErrorReportingConfig({ SENTRY_DSN: 'https://k@glitchtip.example.com/7', SENTRY_ENVIRONMENT: 'demo' }),
    ).toMatchObject({
      environment: 'demo',
      release: undefined,
    });
  });
});
