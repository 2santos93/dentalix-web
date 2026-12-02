import type { Breadcrumb, ErrorEvent } from '@sentry/nextjs';

/**
 * Scrubber del servicio de errores de la web (DX-087): `beforeSend` y
 * `beforeBreadcrumb` COMPARTIDOS por el servidor de Next y el navegador. Es
 * la última barrera antes de que un evento salga; las mismas reglas que el de
 * la API (`dentalix-api`, `scrub-event.ts`).
 *
 * Quita, pase lo que pase:
 * - de la petición: el cuerpo, la query string, las cookies y TODAS las
 *   cabeceras (Authorization, Cookie y cualquiera con token); de la URL queda
 *   solo la ruta, con los ids, tokens, emails y números largos como `:id` y
 *   sin host (el subdominio identifica a la clínica);
 * - del usuario: todo salvo el id;
 * - el MENSAJE de las excepciones: en el navegador un error de render puede
 *   llevar el valor que lo rompió (un nombre, un documento) y en el servidor
 *   lo que el código interpoló. Como en el log (DX-061, DX-023), quedan el
 *   tipo, el `digest` y los marcos del stack, sin variables ni código, y solo
 *   los marcos con fichero real, línea y columna (una línea del mensaje que
 *   empiece por «at» no pasa), con función, módulo y fichero redactados;
 * - de `extra` y de los contextos propios: claves de credenciales o de un
 *   dato del paciente (nombres, documento, teléfono, email, nacimiento,
 *   direcciones, notas clínicas...);
 * - en los textos que quedan (migas): emails, UUID y números largos.
 *
 * Las etiquetas van por lista cerrada (`ALLOWED_TAGS`).
 */

export const REDACTED = '[REDACTED]';

/** Credenciales (la misma lista que el log de la API, DX-023). */
export const SENSITIVE_KEY =
  /^(authorization|proxy-authorization|cookie|set-cookie)$|password|token|secret|recovery[-_]?code|mfa[-_]?code|api[-_]?key|member[-_]?number|triage/i;

/** Claves de un dato del paciente (o de cualquier persona). */
export const PATIENT_KEY =
  /patient|person|guardian|responsible|name|document|doc[-_]?(number|type)|national[-_]?id|id[-_]?number|passport|phone|mobile|whats|e[-_]?mail|birth|dob|^age$|sex|gender|address|street|city|zip|postal|note|diagnos|allerg|medic|clinic(al)?[-_]?(entry|record|history)|symptom|observ|comment|reason|signature|anamnesis|treatment|tooth|body|query|cookie|header|payload|^ip$|ip[-_]?address|client[-_]?ip/i;

/** Las únicas etiquetas que salen. */
export const ALLOWED_TAGS = new Set([
  'request_id',
  'page_request_id',
  'tenant_id',
  'route',
  'route_type',
  'method',
  'digest',
  'runtime',
]);

/** Contextos estándar del SDK, sin datos de personas. */
const SAFE_CONTEXTS = new Set(['app', 'browser', 'cloud_resource', 'culture', 'device', 'os', 'runtime', 'trace']);

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#]+/g;
/** 5+ dígitos seguidos, con separadores habituales (documentos, teléfonos). */
const LONG_NUMBER = /\+?\d(?:[\d .-]{3,}\d)/g;

/** Emails, UUID y números largos fuera de un texto libre. */
export function redactText(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(UUID, ':id')
    .replace(LONG_NUMBER, (match) => (match.replace(/\D/g, '').length >= 5 ? '[number]' : match));
}

const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[A-Za-z0-9_-]{20,})$/i;

/**
 * Ruta plantilla de una URL: sin origen, query ni fragmento, y cada segmento
 * que parece un id (UUID, número, token largo) o lleva un email o un número
 * largo, como `:id`. `undefined` si no hay URL.
 */
export function templateUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length === 0) return undefined;
  let path: string;
  try {
    path = new URL(raw, 'http://x.invalid').pathname;
  } catch {
    return undefined;
  }
  return path
    .split('/')
    .map((segment) => {
      if (segment === '') return segment;
      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return ':id';
      }
      if (ID_SEGMENT.test(decoded)) return ':id';
      return redactText(decoded) === decoded ? segment : ':id';
    })
    .join('/');
}

function isPersonalKey(key: string): boolean {
  return SENSITIVE_KEY.test(key) || PATIENT_KEY.test(key);
}

/** Copia sin las claves personales o sensibles, con los textos redactados. */
export function scrubValue(value: unknown, seen: object[] = []): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.includes(value)) return '[Circular]';
  seen.push(value);
  let out: unknown;
  if (Array.isArray(value)) {
    out = value.map((item) => scrubValue(item, seen));
  } else {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      copy[key] = isPersonalKey(key) ? REDACTED : scrubValue(item, seen);
    }
    out = copy;
  }
  seen.pop();
  return out;
}

type Frame = NonNullable<
  NonNullable<NonNullable<NonNullable<ErrorEvent['exception']>['values']>[number]['stacktrace']>['frames']
>[number];

/** Fichero real: ruta absoluta, `node:`, `file://`, `webpack`, `app:///` o una URL http(s) (navegador). */
const REAL_FILENAME = /^(?:\/|node:|file:\/\/|webpack|app:\/\/\/|https?:\/\/|[A-Za-z]:\\)/;

/**
 * Defensa extra (revisión de seguridad de DX-087): un marco que el SDK sacó
 * de una línea del mensaje («at Juan Pérez (V-12345678)») no tiene fichero
 * real ni línea y columna; se descarta.
 */
function isRealFrame(frame: Frame): boolean {
  return (
    typeof frame.filename === 'string' &&
    REAL_FILENAME.test(frame.filename) &&
    typeof frame.lineno === 'number' &&
    typeof frame.colno === 'number'
  );
}

function redactOptional(text: string | undefined): string | undefined {
  return text === undefined ? undefined : redactText(text);
}

/** `beforeSend`: el evento sin datos personales ni de la petición. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const out: ErrorEvent = { ...event };

  if (out.request) {
    // Solo el método y la ruta plantilla.
    out.request = { method: out.request.method, url: templateUrl(out.request.url) };
  }
  if (out.user) {
    if (out.user.id !== undefined) out.user = { id: out.user.id };
    else delete out.user;
  }
  if (out.transaction) out.transaction = templateUrl(out.transaction);
  if (out.message) out.message = redactText(out.message);
  if (out.logentry) {
    out.logentry = { message: out.logentry.message !== undefined ? redactText(out.logentry.message) : undefined };
  }
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((value) => ({
        type: value.type,
        mechanism: value.mechanism ? { type: value.mechanism.type, handled: value.mechanism.handled } : undefined,
        stacktrace: value.stacktrace
          ? {
              frames: value.stacktrace.frames?.filter(isRealFrame).map((frame) => ({
                filename: templateUrl(frame.filename) ?? redactOptional(frame.filename),
                module: redactOptional(frame.module),
                function: redactOptional(frame.function),
                lineno: frame.lineno,
                colno: frame.colno,
                in_app: frame.in_app,
              })),
            }
          : undefined,
      })),
    };
  }
  if (out.tags) {
    out.tags = Object.fromEntries(Object.entries(out.tags).filter(([key]) => ALLOWED_TAGS.has(key)));
  }
  if (out.extra) out.extra = scrubValue(out.extra) as Record<string, unknown>;
  if (out.contexts) {
    out.contexts = Object.fromEntries(
      Object.entries(out.contexts).filter(([key]) => SAFE_CONTEXTS.has(key)),
    ) as ErrorEvent['contexts'];
  }
  if (out.breadcrumbs) {
    out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb).filter((crumb): crumb is Breadcrumb => crumb !== null);
  }
  return out;
}

/**
 * `beforeBreadcrumb`: las migas de consola y de interfaz (clics, teclas) se
 * descartan: un `console.log` o el texto de un botón pueden llevar cualquier
 * cosa. Las de navegación y red quedan con método, URL plantilla y status.
 */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === 'console' || crumb.category?.startsWith('ui.')) return null;
  const data = crumb.data ?? {};
  const kept: Record<string, unknown> = {};
  if (typeof data.method === 'string') kept.method = data.method;
  if (typeof data.status_code === 'number') kept.status_code = data.status_code;
  for (const key of ['url', 'from', 'to'] as const) {
    const url = templateUrl(data[key]);
    if (url) kept[key] = url;
  }
  return {
    type: crumb.type,
    category: crumb.category,
    level: crumb.level,
    timestamp: crumb.timestamp,
    message: crumb.message !== undefined ? redactText(crumb.message) : undefined,
    ...(Object.keys(kept).length > 0 ? { data: kept } : {}),
  };
}

/**
 * Sentry 11 recoge por defecto usuario, cookies, cabeceras, cuerpos, query,
 * variables locales y líneas de código: todo apagado (DX-087).
 */
export const NO_DATA_COLLECTION: {
  httpBodies: never[];
  [key: string]: unknown;
} = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
};
