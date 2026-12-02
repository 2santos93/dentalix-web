/**
 * Configuración del servicio de errores de la web (DX-087). TODO en runtime
 * (como `API_URL`, DX-083): la misma imagen sirve con o sin servicio y con
 * cualquier proveedor que hable el protocolo de Sentry (Sentry SaaS o
 * GlitchTip autoalojado). Sin `SENTRY_DSN`, apagado del todo: el servidor no
 * carga el SDK y el navegador ni siquiera descarga su chunk.
 *
 * - `SENTRY_DSN`: DSN del proyecto (el mismo para el servidor de Next y el
 *   navegador; el layout se lo pasa al navegador, el DSN es público).
 * - `SENTRY_ENVIRONMENT`: entorno (por defecto `NODE_ENV`).
 * - `APP_VERSION`: release (p. ej. el SHA corto de la imagen).
 */
export interface ErrorReportingConfig {
  dsn: string;
  environment: string;
  release?: string;
}

type Env = Record<string, string | undefined>;

/** `https://<clave pública>@<host>/<id del proyecto>` (o http, para pruebas locales). */
export function isValidDsn(dsn: string): boolean {
  try {
    const url = new URL(dsn);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') && url.username.length > 0 && /\/\d+$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

const SAFE_LABEL = /^[A-Za-z0-9._+-]{1,64}$/;

/**
 * La configuración del entorno, o `null` sin DSN (o con uno inválido: se
 * avisa una vez en el arranque, `instrumentation-node.ts`, y queda apagado).
 */
export function readErrorReportingConfig(env: Env = process.env): ErrorReportingConfig | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || !isValidDsn(dsn)) return null;
  const environment = env.SENTRY_ENVIRONMENT?.trim();
  const release = env.APP_VERSION?.trim();
  return {
    dsn,
    environment: environment && SAFE_LABEL.test(environment) ? environment : (env.NODE_ENV ?? 'development'),
    release: release && SAFE_LABEL.test(release) ? release : undefined,
  };
}

/** Aviso de arranque si hay un DSN que no se usará; nunca repite su valor. */
export function errorReportingWarnings(env: Env = process.env): string[] {
  const dsn = env.SENTRY_DSN?.trim();
  return dsn && !isValidDsn(dsn)
    ? [
        'SENTRY_DSN no es un DSN válido (https://<clave pública>@<host>/<id del proyecto>): el servicio de errores queda apagado.',
      ]
    : [];
}

/** Origen al que el navegador manda los eventos (para `connect-src` de la CSP), o `null`. */
export function errorReportingOrigin(config: ErrorReportingConfig | null): string | null {
  return config ? new URL(config.dsn).origin : null;
}
