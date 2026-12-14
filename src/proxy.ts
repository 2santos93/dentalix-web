import { NextRequest, NextResponse } from 'next/server';
import { parseTenantFromHost } from './lib/tenant';
import { buildCsp, generateNonce } from './lib/security/csp';
import {
  API_PROXY_MAX_BODY_BYTES,
  API_PROXY_PATH,
  apiOrigin,
  apiProxyDestination,
  apiUrl,
  filesOrigin,
} from './lib/api/api-base';
import { errorReportingOrigin, readErrorReportingConfig } from './lib/error-reporting/config';
import { REQUEST_ID_HEADER, resolveRequestId } from './lib/request-id';

/** Cuerpo del 413 con el formato de errores de la API (DX-259). */
export const API_BODY_TOO_LARGE = {
  statusCode: 413,
  error: 'Payload Too Large',
  message: 'La petición es demasiado grande.',
};

/**
 * `/api/v1/*` del host de la clínica → la API (DX-062). Aquí y no en
 * `rewrites()` de next.config (DX-083, OPS-041): esas reglas se fijan al
 * compilar (routes-manifest), y así la URL de la API (`API_URL`) se lee en
 * RUNTIME y la misma imagen sirve contra cualquier API. Next reenvía la
 * reescritura externa igual que un rewrite (mismo proxy, `X-Forwarded-Host`
 * con el host de la clínica, tope de cuerpo `proxyClientMaxBodySize`).
 * Ojo: en una reescritura externa Next devuelve al navegador la cabecera
 * `x-middleware-rewrite` con el destino, o sea, con `API_URL`. Next la fija
 * después de este proxy, así que aquí no se puede quitar: lo hace la imagen
 * (SEC-062, `scripts/docker/strip-middleware-rewrite.cjs`, precargado con
 * `NODE_OPTIONS=--require` en el Dockerfile) y lo comprueba la prueba de humo
 * (`scripts/docker-smoke/web.sh`). Fuera de la imagen (`next dev`, `next
 * start`) la cabecera sigue saliendo.
 *
 * DX-259 (OPS-038): una petición con más cuerpo del que Next copia
 * (`API_PROXY_MAX_BODY_BYTES`, 1 MB) se rechaza antes con 413, por su
 * `Content-Length` y sin leer el cuerpo. Sin esto Next copiaba el primer MB,
 * lo reenviaba con el `Content-Length` original, la API cortaba la conexión
 * al ver el tamaño y el cliente recibía un 500. Un cuerpo sin
 * `Content-Length` (chunked) no se rechaza aquí: Next copia como mucho 1 MB y
 * la API lo rechaza igual.
 */
function proxyToApi(req: NextRequest): NextResponse {
  const length = Number(req.headers.get('content-length'));
  if (Number.isFinite(length) && length > API_PROXY_MAX_BODY_BYTES) {
    return NextResponse.json(API_BODY_TOO_LARGE, { status: 413, headers: { Connection: 'close' } });
  }
  // DX-087: el request id viaja a la API (el del balanceador si es válido;
  // si no, uno nuevo) y la API lo devuelve en `X-Request-Id`.
  const headers = new Headers(req.headers);
  headers.set(REQUEST_ID_HEADER, resolveRequestId(req.headers.get(REQUEST_ID_HEADER)));
  return NextResponse.rewrite(apiProxyDestination(req.nextUrl, apiUrl()), { request: { headers } });
}

/**
 * DX-099: el cuestionario de salud del paciente (`/anamnesis/<token>`) lleva el
 * token en la URL y datos de salud en la página: ni se manda el Referer a
 * terceros (el logo de la clínica en otro dominio), ni se guarda en cachés, ni
 * se indexa. Van en la respuesta, además de los metadatos de la página.
 * DX-243: lo mismo para la firma a distancia (`/firmar/<token>`), que tras el
 * código muestra el consentimiento. DX-435: y para la oferta de hueco
 * (`/hueco/<token>`), cuyo token de un solo uso reserva una cita. DX-443: y
 * para la copia del PDF firmado (`/copia/<token>`), de un solo uso. DX-467: y
 * para la verificación de una receta (`/receta/<código>`): sin caché, anularla
 * se ve en la carga siguiente, y sin indexar. DX-468: también la copia de la
 * receta para el paciente (`/receta/copia/<token>`), con la receta entera.
 * DX-306: y la copia de un certificado (`/certificado/copia/<token>`).
 * DX-569: y el enlace de pago (`/pago/<token>`), con los datos para pagar.
 * DX-572: y la copia de la orden de estudios o referencia (`/orden/copia/<token>`),
 * de un solo uso. DX-568: y la baja del resumen semanal (`/resumen/baja/<token>`),
 * cuyo token da de baja a un miembro del personal. DX-464: y la conformidad
 * del pago de honorarios (`/conformidad/<token>`), con el recibo del pago.
 * DX-101: y el portal del paciente (`/mi-clinica/<token>`), con sus citas,
 * presupuestos y estado de cuenta.
 * DX-016: y la reserva online (`/reservar`), con los datos del paciente.
 * DX-265: y el QR de llegada de la sede (`/llegada/<token>`), con documento y
 * fecha de nacimiento.
 * DX-171: y la encuesta de satisfacción (`/s/<token>`), de un solo uso.
 */
export const HEALTH_FORM_HEADERS: Record<string, string> = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const HEALTH_FORM_PREFIXES = ['/anamnesis', '/firmar', '/hueco', '/copia', '/receta', '/certificado', '/pago', '/orden', '/resumen', '/conformidad', '/mi-clinica', '/reservar', '/sala', '/llegada', '/s'];

function isHealthFormPath(pathname: string): boolean {
  return HEALTH_FORM_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Proxy de Next 16 (antes `middleware.ts`). En cada página:
 *
 * 1. `x-tenant`: el tenant derivado del host, para los Server Components
 *    (layout.tsx vía `headers()`). Se descarta el que mande el cliente.
 * 2. CSP con un nonce nuevo por petición (DX-062). Va en la RESPUESTA (la
 *    aplica el navegador) y en la PETICIÓN (Next extrae el nonce de ahí y lo
 *    pone en sus scripts); `x-nonce` lo expone a quien lo necesite (el script
 *    de next-themes en el layout).
 * 3. DX-087: `x-request-id` (el del balanceador si es válido; si no, uno
 *    nuevo) en la petición y en la respuesta: el servidor de Next lo reenvía
 *    a la API y lo pone en sus errores. También va en las llamadas `/api/v1`.
 */
export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith(`${API_PROXY_PATH}/`)) return proxyToApi(req);
  const tenant = parseTenantFromHost(req.headers.get('host'));
  const nonce = generateNonce();
  const csp = buildCsp({
    nonce,
    isDev: process.env.NODE_ENV === 'development',
    apiOrigin: apiOrigin(),
    filesOrigin: filesOrigin(),
    errorReportingOrigin: errorReportingOrigin(readErrorReportingConfig()),
  });
  // DX-087: request id de la página, para el servidor de Next (lo reenvía a la
  // API y etiqueta sus errores) y para el navegador (en la respuesta).
  const requestId = resolveRequestId(req.headers.get(REQUEST_ID_HEADER));

  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete('x-tenant');
  if (tenant) requestHeaders.set('x-tenant', tenant);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('content-security-policy', csp);
  res.headers.set('X-Request-Id', requestId);
  if (isHealthFormPath(req.nextUrl.pathname)) {
    for (const [key, value] of Object.entries(HEALTH_FORM_HEADERS)) res.headers.set(key, value);
  }
  return res;
}

// Las páginas: todo salvo `/api` (la API va por la segunda regla, y
// `/api/import-upload/*`, la subida de la importación de pacientes, NO debe
// pasar por aquí: Next copiaría su cuerpo en memoria y lo cortaría en 1 MB;
// ver `import-upload-proxy.ts`), los estáticos de Next y el favicon. Y
// `/api/v1/*` entero (DX-083): aquí se reescribe hacia la API en runtime.
export const config = {
  matcher: [
    { source: '/((?!api/|_next/static|_next/image|favicon.ico).*)' },
    { source: '/api/v1/:path*' },
  ],
};
