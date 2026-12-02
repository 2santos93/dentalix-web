import * as Sentry from '@sentry/nextjs';
import type { BaseTransportOptions, Transport } from '@sentry/core';
import type { ErrorReportingConfig } from './config';
import { reportableError } from './reportable-error';
import { NO_DATA_COLLECTION, scrubBreadcrumb, scrubEvent } from './scrub-event';
import { isValidRequestId, REQUEST_ID_HEADER } from '@/lib/request-id';

/**
 * Servicio de errores del SERVIDOR de Next (DX-087). Este módulo solo se
 * importa (dinámicamente, desde `instrumentation.ts`) en el runtime nodejs y
 * con `SENTRY_DSN`: sin DSN el SDK ni se carga.
 *
 * Sin integraciones automáticas ni OpenTelemetry: no se instrumentan
 * peticiones ni `fetch`, y lo único que sale son los errores que Next pasa a
 * `onRequestError` (render de Server Components, route handlers, server
 * actions y el proxy), como copia sin mensaje (`reportableError`) y por el
 * scrubber compartido.
 */
let enabled = false;

export interface InitOptions {
  /** Solo los tests: transporte que captura el sobre en memoria. */
  transport?: (options: BaseTransportOptions) => Transport;
}

export function initServerErrorReporting(config: ErrorReportingConfig, options: InitOptions = {}): void {
  Sentry.init({
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    // Sentry 11: no recoger nada de la petición ni del usuario (lo que
    // quedara lo quita igualmente el scrubber).
    dataCollection: NO_DATA_COLLECTION,
    defaultIntegrations: false,
    integrations: [Sentry.linkedErrorsIntegration()],
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    initialScope: { tags: { runtime: 'server' } },
    ...(options.transport ? { transport: options.transport } : {}),
  });
  enabled = true;
}

export interface RequestErrorInfo {
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface RequestErrorContext {
  /** Ruta del fichero (`/app/(app)/patients/[id]`): ya es una plantilla, sin ids. */
  routePath?: string;
  routeType?: string;
}

/**
 * Un error del servidor de Next, con el request id que `proxy.ts` fijó y que
 * viajó a la API (DX-087), la ruta plantilla y el `digest` (el mismo que ve
 * el navegador). Nunca la URL real, la query ni las cabeceras.
 */
export function reportRequestError(error: unknown, request: RequestErrorInfo, context: RequestErrorContext): void {
  if (!enabled) return;
  const raw = request.headers[REQUEST_ID_HEADER];
  const requestId = Array.isArray(raw) ? raw[0] : raw;
  const copy = reportableError(error);
  Sentry.withScope((scope) => {
    scope.setTags({
      method: request.method,
      ...(isValidRequestId(requestId) ? { request_id: requestId } : {}),
      ...(context.routePath ? { route: context.routePath } : {}),
      ...(context.routeType ? { route_type: context.routeType } : {}),
      ...(copy.digest ? { digest: copy.digest } : {}),
    });
    if (context.routePath) scope.setTransactionName(context.routePath);
    Sentry.captureException(copy);
  });
}

/** Solo tests: vacía la cola y apaga. */
export async function closeServerErrorReporting(): Promise<void> {
  enabled = false;
  await Sentry.close(2000);
}
