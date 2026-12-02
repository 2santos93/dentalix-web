/**
 * Se ejecuta una vez al arrancar el servidor de Next, antes de atender
 * peticiones. OPS-024 (DX-083): en producción la web no arranca sin `API_URL`
 * válida (ver `instrumentation-node.ts`). Durante `next build` no se comprueba
 * (la URL es de runtime). El código de Node se importa solo en el runtime
 * nodejs, como pide la guía de instrumentation de Next.
 *
 * DX-087: con `SENTRY_DSN` (en runtime) arranca también el servicio de
 * errores del servidor; sin DSN no se importa ni el SDK.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const { checkRuntimeConfig, startServerErrorReporting } = await import('./instrumentation-node');
  checkRuntimeConfig();
  await startServerErrorReporting();
}

/**
 * DX-087: errores del servidor de Next (render de Server Components, route
 * handlers, server actions y proxy) hacia el servicio de errores, con el
 * request id que puso `proxy.ts`. Sin `SENTRY_DSN` (o fuera del runtime
 * nodejs) no hace nada.
 */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routePath?: string; routeType?: string },
): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.SENTRY_DSN) return;
  const { reportRequestError } = await import('./lib/error-reporting/server');
  reportRequestError(error, request, context);
}
