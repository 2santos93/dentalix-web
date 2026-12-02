/**
 * Content-Security-Policy de las páginas de la web (DX-062, FE-002). La genera
 * `proxy.ts` en cada petición con un nonce nuevo; Next lo lee de la cabecera de
 * la petición y lo pone en sus propios scripts.
 *
 * - `script-src`: solo scripts con el nonce y lo que ellos carguen
 *   (`'strict-dynamic'`). `'unsafe-eval'` SOLO en desarrollo (React reconstruye
 *   las trazas del servidor con eval); en producción no hace falta.
 * - `style-src 'unsafe-inline'`: React/Radix usan atributos `style` y el layout
 *   inyecta el color de la clínica; un nonce no cubre atributos `style`. Los
 *   estilos no ejecutan código; la barrera contra XSS es `script-src`.
 * - `connect-src 'self'`: el navegador llega a la API por `/api/v1` del mismo
 *   host (ver `api-base.ts`). Más `filesOrigin` (DX-259): la subida directa
 *   de documentos es un XHR al bucket (o a la API con el disco). DX-087: y
 *   el origen del servicio de errores, solo si hay `SENTRY_DSN`.
 * - `img-src`: logos y avatares los sirve la API (otro origen), `data:` para la
 *   firma de consentimientos y `blob:` para la vista previa de imágenes.
 * - `img-src`/`frame-src` + `filesOrigin` (DX-151): el visor de documentos
 *   pinta la URL firmada (imagen o PDF) del bucket, o de la API con el
 *   almacenamiento en disco. Sin `frame-src`, un `<iframe>` caería en
 *   `default-src 'self'` y el PDF no cargaría.
 * - `manifest-src 'self'` y `worker-src 'self'` (DX-405): el manifest de la
 *   clínica y el service worker (`/sw.js`) son del mismo origen. Sin
 *   `worker-src`, el registro caería en `script-src`, donde `'strict-dynamic'`
 *   anula `'self'` y el navegador lo bloquearía.
 */
export interface CspOptions {
  nonce: string;
  isDev: boolean;
  apiOrigin: string;
  /** Origen de las URL firmadas de documentos; por defecto, `apiOrigin`. */
  filesOrigin?: string;
  /**
   * DX-087: origen del servicio de errores (el del DSN), SOLO con
   * `SENTRY_DSN`: el navegador le manda los eventos. Sin DSN no se añade.
   */
  errorReportingOrigin?: string | null;
}

export function buildCsp({ nonce, isDev, apiOrigin, filesOrigin = apiOrigin, errorReportingOrigin }: CspOptions): string {
  const files = filesOrigin === apiOrigin ? [] : [filesOrigin];
  const reporting = errorReportingOrigin ? [errorReportingOrigin] : [];
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', apiOrigin, ...files]],
    ['frame-src', ["'self'", filesOrigin]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", filesOrigin, ...reporting]],
    ['manifest-src', ["'self'"]],
    ['worker-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}

/** Nonce de 128 bits en base64, distinto en cada petición. */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
