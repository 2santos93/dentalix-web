'use client';

import { useEffect } from 'react';
import type { BrowserErrorReportingConfig } from '@/lib/error-reporting/browser';

/**
 * DX-087: arranca el servicio de errores del navegador. El layout raíz solo
 * lo pinta cuando hay `SENTRY_DSN` (en runtime): sin DSN no existe, y con DSN
 * el SDK llega en un chunk aparte (`import()`), así que el JS de primera
 * carga de las páginas no crece.
 */
/** Una sola vez por carga de la app (el layout raíz no se vuelve a montar). */
let started = false;

export function ErrorReportingBootstrap({ config }: { config: BrowserErrorReportingConfig }) {
  useEffect(() => {
    if (started) return;
    started = true;
    import('@/lib/error-reporting/browser')
      .then((reporting) => reporting.initBrowserErrorReporting(config))
      .catch(() => {
        // Sin el chunk (red caída, bloqueador) la app sigue igual.
        started = false;
      });
  }, [config]);
  return null;
}
