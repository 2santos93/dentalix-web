import {
  breadcrumbsIntegration,
  captureException,
  dedupeIntegration,
  globalHandlersIntegration,
  init,
  linkedErrorsIntegration,
  withScope,
} from '@sentry/nextjs';
import type { BaseTransportOptions, Transport } from '@sentry/core';
import { ApiError } from '@/lib/api/api-error';
import { isValidRequestId } from '@/lib/request-id';
import { setBrowserErrorSink } from './browser-sink';
import { reportableError } from './reportable-error';
import { NO_DATA_COLLECTION, scrubBreadcrumb, scrubEvent } from './scrub-event';

/**
 * Servicio de errores del NAVEGADOR (DX-087). Va en su propio chunk: lo
 * importa dinámicamente `ErrorReportingBootstrap` SOLO si el layout recibió
 * `SENTRY_DSN`; sin DSN, el navegador no descarga ni un byte del SDK.
 *
 * Integraciones mínimas: errores no capturados y promesas rechazadas
 * (`globalHandlers`), causas encadenadas, sin duplicados y migas de
 * navegación y red (nada de consola ni de clics). Sin trazas, sin replay y
 * `dataCollection` apagado. Todo pasa por el scrubber compartido.
 */
export interface BrowserErrorReportingConfig {
  dsn: string;
  environment: string;
  release?: string;
  /** Request id de la página (el que el servidor de Next usó con la API). */
  pageRequestId?: string | null;
}

export function initBrowserErrorReporting(
  config: BrowserErrorReportingConfig,
  /** Solo los tests: transporte que captura el sobre en memoria. */
  transport?: (options: BaseTransportOptions) => Transport,
): void {
  init({
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    // Sentry 11: no recoger nada de la petición ni del usuario (lo que
    // quedara lo quita igualmente el scrubber).
    dataCollection: NO_DATA_COLLECTION,
    defaultIntegrations: false,
    integrations: [
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
      breadcrumbsIntegration({ dom: false, sentry: false, fetch: true, xhr: true, history: true }),
    ],
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    initialScope: {
      tags: {
        runtime: 'browser',
        ...(isValidRequestId(config.pageRequestId) ? { page_request_id: config.pageRequestId } : {}),
      },
    },
    ...(transport ? { transport } : {}),
  });
  setBrowserErrorSink(captureBoundaryError);
}

/**
 * Un error que atrapó un `error.tsx` o `global-error.tsx`: copia sin mensaje,
 * con el `digest` (cruza con el servidor) y, si es un 5xx de la API, su
 * request id (`requestId` del cuerpo del error).
 */
export function captureBoundaryError(error: unknown): void {
  const copy = reportableError(error);
  const requestId = error instanceof ApiError ? error.requestId : null;
  withScope((scope) => {
    if (copy.digest) scope.setTag('digest', copy.digest);
    if (isValidRequestId(requestId)) scope.setTag('request_id', requestId);
    captureException(copy, { mechanism: { type: 'react.error-boundary', handled: true } });
  });
}
