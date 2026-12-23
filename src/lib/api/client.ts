import { useAuthStore } from '@/lib/auth/auth-store';
import { getTokenAllowedLocationIds } from '@/lib/auth/token-role';
import {
  getActiveLocationId,
  setActiveLocationId,
} from '@/lib/locations/location-store';
import { apiBaseUrl } from './api-base';
import {
  ApiError,
  NetworkError,
  type ExistingPatientRef,
  type AffectedAppointmentsRef,
  type FamilyBlockConflictRef,
  type SeriesConflictRef,
  type ExistingRecordRef,
  type CandidateRef,
} from './api-error';
import { reportNetworkFailure, reportNetworkSuccess } from '@/lib/offline/connectivity';
import { parseRetryAfter } from './error-message';
import { rememberIdleLogout } from '@/lib/auth/idle-logout';

export { ApiError, NetworkError };

const REFRESH_PATH = '/auth/refresh';

// DX-111: códigos estables del 400 con el que la API rechaza la sede de
// `X-Location-Id`: no es de esta clínica (o se borró) o no es un id. Antes solo
// había el texto en inglés «Unknown location for this clinic», que se sigue
// reconociendo mientras haya una API anterior desplegada.
const LOCATION_STALE_CODES = new Set(['LOCATION_UNKNOWN', 'LOCATION_INVALID']);
const UNKNOWN_LOCATION = 'unknown location';

// DX-089: código estable del 403 con el que la API rechaza una sede que el
// miembro ya no puede usar (un ADMIN le acotó las sedes y su sesión se renovó).
const LOCATION_NOT_ALLOWED = 'LOCATION_NOT_ALLOWED';

// SEC-014: código estable del 400 con el que la API rechaza escribir en una
// sede desactivada. Trae `locationId`: la sede desactivada.
const LOCATION_INACTIVE = 'LOCATION_INACTIVE';

/**
 * SEC-014: `true` si la API rechazó una escritura porque la sede de la
 * CABECERA está desactivada (otra pestaña o un ADMIN la desactivó con esta
 * abierta). Si la desactivada es la de un dato del cuerpo (el sillón o la
 * caja de otra sede), la cabecera vale y no se toca.
 */
export function isInactiveLocationError(error: ApiError, sentLocationId: string | null): boolean {
  return (
    sentLocationId !== null &&
    error.status === 400 &&
    error.code === LOCATION_INACTIVE &&
    error.locationId === sentLocationId
  );
}

/**
 * `true` si la API rechazó la sede enviada en `X-Location-Id` y conviene
 * soltarla y reintentar sin cabecera: o no es del tenant (400 «unknown
 * location»: sede borrada, desactivada o de un reseed), o existe pero ya no
 * está entre las permitidas del miembro (DX-089, 403 LOCATION_NOT_ALLOWED),
 * o está desactivada (SEC-014, 400 LOCATION_INACTIVE de una escritura: ver
 * `isInactiveLocationError`, que NO se reintenta).
 *
 * OJO con el 403: la API lanza ese mismo código al tocar un RECURSO de otra
 * sede (abrir una cita de l3 con l1 activa); ahí la sede activa es válida y no
 * se suelta. Solo es la cabecera cuando la sede enviada queda fuera del claim
 * `loc` del token con el que se hizo la petición.
 *
 * Lo comparten `doFetch` y la subida con progreso (`upload.ts`) para
 * autocurarse igual.
 */
export function isStaleLocationError(
  error: ApiError,
  sentLocationId: string | null,
  token: string | null | undefined,
): boolean {
  if (!sentLocationId) return false;
  if (
    error.status === 400 &&
    ((error.code !== null && LOCATION_STALE_CODES.has(error.code)) ||
      error.message.toLowerCase().includes(UNKNOWN_LOCATION))
  ) {
    return true;
  }
  if (isInactiveLocationError(error, sentLocationId)) return true;
  if (error.status !== 403 || error.code !== LOCATION_NOT_ALLOWED) return false;
  const allowedBySentToken = getTokenAllowedLocationIds(token);
  return allowedBySentToken !== null && !allowedBySentToken.includes(sentLocationId);
}

interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string;
  // Per-call extra headers (e.g. Idempotency-Key on POST payments). Merged on
  // top of the built-in Content-Type/Authorization/X-Tenant-Host headers.
  headers?: Record<string, string>;
}

// A single in-flight refresh shared by every request that hits a 401 at the
// same time. Access tokens are short-lived (JWT_ACCESS_TTL, ~15m), so when
// one expires it's common for several concurrent requests to 401 together —
// without this, each would POST /auth/refresh and, because the backend
// ROTATES the refresh token on every call, the second refresh would race the
// first. Funnelling them through one promise rotates exactly once.
let refreshInFlight: Promise<string | null> | null = null;

// Nombre del Web Lock que serializa el refresh ENTRE pestañas del mismo host.
const REFRESH_LOCK = 'dentalix-refresh';
// Sin Web Locks, otra pestaña puede gastar la misma cookie a la vez: la que
// pierde espera esto (a que la ganadora reciba la cookie nueva) y reintenta.
const NO_LOCKS_SETTLE_MS = 300;

// Estado de sesión de antes de DX-062: el par entero en localStorage.
const LEGACY_STORAGE_KEY = 'dentalix-auth';

/**
 * Refresh token del estado antiguo (`localStorage['dentalix-auth']`), si lo
 * hay. Un estado sin refresh o corrupto se borra directamente.
 */
function legacyRefreshToken(): string | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const token = (JSON.parse(raw) as { state?: { refreshToken?: unknown } }).state?.refreshToken;
    if (typeof token === 'string' && token) return token;
  } catch {
    /* corrupto: se borra abajo */
  }
  forgetLegacyState();
  return null;
}

function forgetLegacyState(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* sin almacenamiento: nada que borrar */
  }
}

function webLocks(): LockManager | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
}

/** `true` si el error es un 401 de la API (refresh muerto), no red ni 5xx. */
function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

/**
 * Un `POST /auth/refresh`. Sin argumento, el refresh viaja en la cookie
 * HttpOnly; con `legacyToken`, en el body (migración: la API lo pasa a la
 * cookie). Resuelve al access token nuevo.
 */
async function postRefresh(legacyToken?: string): Promise<string> {
  // `allowRefresh: false` — never recurse: a 401 from the refresh call
  // itself means the refresh token is dead, not that we should refresh.
  const res = await doFetch(
    REFRESH_PATH,
    { method: 'POST', body: legacyToken ? { refreshToken: legacyToken } : undefined },
    false,
  );
  const { accessToken } = (await res.json()) as { accessToken: string };
  useAuthStore.getState().setAccessToken(accessToken);
  return accessToken;
}

/**
 * El refresh, ya dentro del lock entre pestañas. El refresh token es de UN SOLO
 * USO y la cookie la comparten todas las pestañas del host: con el lock, cada
 * pestaña rota a su turno con la cookie que dejó la anterior.
 *
 * Migración (sesiones de antes de DX-062): si queda el par antiguo en
 * localStorage, su refresh se usa UNA vez para obtener la cookie y se borra
 * (también si ya no vale). Solo un error de red/5xx lo conserva para otro
 * intento. Dentro del lock, otra pestaña ya no lo encuentra.
 */
async function refreshUnderLock(hasLocks: boolean): Promise<string | null> {
  const legacy = legacyRefreshToken();
  if (legacy) {
    try {
      const token = await postRefresh(legacy);
      forgetLegacyState();
      return token;
    } catch (err) {
      if (!isUnauthorized(err)) return null;
      forgetLegacyState();
    }
  }
  try {
    return await postRefresh();
  } catch (err) {
    // Network error or 5xx: the session is not known to be dead, so keep it
    // (the current request fails; a later one will retry the refresh).
    if (!isUnauthorized(err)) return null;
    if (!hasLocks) {
      // Sin lock, otra pestaña pudo gastar la misma cookie a la vez: se le da
      // tiempo a recibir la nueva y se reintenta una vez.
      await new Promise((resolve) => setTimeout(resolve, NO_LOCKS_SETTLE_MS));
      try {
        return await postRefresh();
      } catch (retryErr) {
        if (!isUnauthorized(retryErr)) return null;
      }
    }
    // DX-137: la API cerró la sesión por inactividad (`SESSION_IDLE`): el
    // próximo /login lo dice.
    if (err instanceof ApiError && err.code === 'SESSION_IDLE') rememberIdleLogout();
    useAuthStore.getState().clear();
    // DX-405: sesión muerta → fuera la copia cifrada de la agenda y su clave.
    void import('@/lib/offline/offline-agenda').then((m) => m.forgetOfflineSession()).catch(() => undefined);
    return null;
  }
}

/**
 * Renueva el access token con el refresh de la cookie (`POST /auth/refresh`),
 * lo guarda en memoria y lo devuelve. `null` si no se pudo; solo un 401 (sin
 * sesión o sesión muerta) la cierra. En el servidor (sin `window`) no hay
 * cookie de sesión que usar: siempre `null`.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    if (typeof window === 'undefined') return null;
    const locks = webLocks();
    if (!locks) return refreshUnderLock(false);
    return locks.request(REFRESH_LOCK, () => refreshUnderLock(true));
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Ejecuta `fn` bajo el MISMO lock entre pestañas que el refresh. Lo usa el
 * logout: si otra pestaña está rotando la cookie, el logout espera y revoca la
 * cookie ya rotada; si no, la respuesta del refresh llegaría después de la del
 * logout y dejaría viva una cookie nueva. Sin Web Locks, ejecuta `fn` sin más.
 */
export function withSessionLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof window === 'undefined' ? null : webLocks();
  return locks ? (locks.request(REFRESH_LOCK, fn) as Promise<T>) : fn();
}

let bootstrapInFlight: Promise<void> | null = null;

/**
 * Arranque de sesión al cargar la página (DX-062): el access token no se
 * persiste, así que se pide uno nuevo con la cookie. Termina con la sesión
 * resuelta (`_hasHydrated`), con o sin access token. Si ya está resuelta (p. ej.
 * tras el login en esta misma carga) no hace nada.
 */
export function bootstrapSession(): Promise<void> {
  if (useAuthStore.getState()._hasHydrated) return Promise.resolve();
  bootstrapInFlight ??= refreshAccessToken()
    .then(() => useAuthStore.getState().markResolved())
    .finally(() => {
      bootstrapInFlight = null;
    });
  return bootstrapInFlight;
}

/**
 * Las cabeceras de cada petición a la API: `Content-Type` JSON (salvo
 * multipart), el bearer, el host del tenant, el modo cookie del refresh y la
 * sede activa. Las comparten `doFetch` y la subida con progreso por XHR
 * (`upload.ts`), para que ambas viajen igual.
 */
export function buildRequestHeaders(opts: {
  token?: string;
  /** `false` en multipart: el navegador pone el `boundary`. */
  json?: boolean;
  extra?: Record<string, string>;
}): { headers: Record<string, string>; sentLocationId: string | null } {
  const headers: Record<string, string> = {};
  if (opts.json !== false) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  // The backend resolves the tenant from the request host (see
  // `select-host.ts`: `x-tenant-host` → `x-forwarded-host` → `Host`, in that
  // order, outside prod). In the browser, `window.location.host` IS the
  // tenant's host (e.g. `agendademo7z.localhost:3001`), so send it — this
  // makes the tenant travel automatically without any caller having to know
  // or pass it. Server-side callers (no `window`) don't set this header; the
  // backend then falls back to `x-forwarded-host`/`Host` from the proxied
  // request, which is fine — there is no browser host to read here.
  if (typeof window !== 'undefined') {
    headers['X-Tenant-Host'] = window.location.host;
    // Modo cookie (DX-062): los endpoints que abren o renuevan sesión dejan el
    // refresh en la cookie HttpOnly y solo devuelven el access token.
    headers['X-Refresh-Transport'] = 'cookie';
  }
  // Sede activa: igual que el tenant, viaja sola en cada request en vez de
  // tener que pasarla por parámetro a cada llamada. Si no hay ninguna elegida
  // no se manda la cabecera, y el backend responde la vista CONSOLIDADA de la
  // clínica — que es el comportamiento de siempre.
  const sentLocationId = getActiveLocationId();
  if (sentLocationId) headers['X-Location-Id'] = sentLocationId;
  if (opts.extra) Object.assign(headers, opts.extra);
  return { headers, sentLocationId: sentLocationId ?? null };
}

/**
 * `ApiError` a partir del cuerpo de error ya parseado (o `null` si no era
 * JSON). El cuerpo de la API es `{ statusCode, message, error }`, con `message`
 * texto o el array de class-validator. Se guarda tal cual en `messages`; qué se
 * enseña lo decide `apiErrorMessage()`. Sin cuerpo JSON (proxy caído, HTML),
 * `message` queda en `HTTP <status>`, solo para logs.
 */
export function apiErrorFromBody(
  status: number,
  body: unknown,
  retryAfterHeader: string | null,
): ApiError {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const raw = data.message;
  const messages =
    typeof raw === 'string' && raw
      ? [raw]
      : Array.isArray(raw)
        ? raw.filter((m): m is string => typeof m === 'string')
        : [];
  const affected = data.affectedAppointments;
  const message = messages.length > 0 ? messages.join('; ') : `HTTP ${status}`;
  return new ApiError(status, message, {
    messages,
    // DX-568: los 429 de los topes del email (y la prueba del resumen semanal)
    // dicen la espera en el cuerpo, sin cabecera `Retry-After`.
    retryAfterSeconds: parseRetryAfter(retryAfterHeader) ?? index(data.retryAfterSeconds),
    code: text(data.code),
    field: text(data.field),
    locationId: text(data.locationId),
    holidayId: text(data.holidayId),
    line: index(data.line),
    canOverride: typeof data.canOverride === 'boolean' ? data.canOverride : null,
    existingPatientId: text(data.existingPatientId),
    existingPatient: parseExistingPatient(data.existingPatient),
    affectedAppointments:
      affected && typeof affected === 'object' ? (affected as AffectedAppointmentsRef) : null,
    mergedIntoId: text(data.mergedIntoId),
    // DX-559: la línea de la plantilla de plan (al guardarla, `position`; al aplicarla, `lineId`).
    position: index(data.position),
    lineId: text(data.lineId),
    // DX-091: el último día cerrado del 409 `PERIOD_LOCKED`.
    lockedThrough:
      typeof data.lockedThrough === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.lockedThrough)
        ? data.lockedThrough
        : null,
    // DX-016: la sesión de reintento del 409 de la reserva online.
    sessionToken: text(data.sessionToken),
    // DX-391: el enlace del aviso de recall que ya no vale trae el contacto de la sede.
    contact:
      data.code === 'RECALL_LINK_INVALID'
        ? { phone: text(data.phone), whatsappUrl: whatsAppLink(data.whatsappUrl) }
        : null,
    // DX-556: el 409 del teléfono repetido y el de la conversión con varios pacientes.
    existingRecord: parseExistingRecord(data.existing),
    candidates: parseCandidates(data.candidates),
    // DX-562: el 409 de una serie (fechas que chocan) y el de citas que cambiaron a la vez.
    seriesConflicts: parseSeriesConflicts(data.conflicts),
    // DX-563: el 409 de las citas de una familia nombra al paciente de cada una.
    familyBlockConflicts: parseFamilyBlockConflicts(data.conflicts),
    appointmentIds: idList(data.appointmentIds),
    // DX-465: el 404 del lote de intentos nombra los recalls que no existen.
    recallIds: idList(data.recallIds),
    // DX-087: el request id de un 5xx, para el servicio de errores.
    requestId: text(data.requestId),
  });
}

function idList(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id !== '') : null;
}

/** Las razones con texto de una cita en conflicto (serie o familia). */
function parseReasons<R>(value: unknown): R[] {
  return Array.isArray(value)
    ? value.filter(
        (r): r is R => !!r && typeof r === 'object' && typeof (r as { message?: unknown }).message === 'string',
      )
    : [];
}

function parseFamilyBlockConflicts(value: unknown): FamilyBlockConflictRef[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((c) => {
    if (!c || typeof c !== 'object') return [];
    const { patientId, start, end, reasons } = c as Record<string, unknown>;
    if (typeof patientId !== 'string' || typeof start !== 'string') return [];
    return [{ patientId, start, end: typeof end === 'string' ? end : start, reasons: parseReasons(reasons) }];
  });
}

function parseSeriesConflicts(value: unknown): SeriesConflictRef[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((c) => {
    if (!c || typeof c !== 'object') return [];
    const item = c as Record<string, unknown>;
    if (typeof item.index !== 'number' || typeof item.start !== 'string') return [];
    const reasons = parseReasons<SeriesConflictRef['reasons'][number]>(item.reasons);
    return [
      {
        index: item.index,
        start: item.start,
        end: typeof item.end === 'string' ? item.end : item.start,
        reasons,
        ...(typeof item.appointmentId === 'string' ? { appointmentId: item.appointmentId } : {}),
      },
    ];
  });
}

function parseExistingRecord(value: unknown): ExistingRecordRef | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, id, name } = value as Record<string, unknown>;
  if (kind !== 'PATIENT' && kind !== 'LEAD') return null;
  return { kind, id: text(id), name: text(name) };
}

function parseCandidates(value: unknown): CandidateRef[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((c) => {
    if (!c || typeof c !== 'object') return [];
    const { id, name } = c as Record<string, unknown>;
    return typeof id === 'string' && id ? [{ id, name: typeof name === 'string' ? name : '' }] : [];
  });
}

/** Un texto no vacío del cuerpo de error, o `null`. */
function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

/** Solo un enlace de WhatsApp: va a un `href`. */
function whatsAppLink(value: unknown): string | null {
  const url = text(value);
  return url?.startsWith('https://wa.me/') ? url : null;
}

/** Un índice (entero ≥ 0) del cuerpo de error, o `null`. */
function index(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseExistingPatient(value: unknown): ExistingPatientRef | null {
  if (!value || typeof value !== 'object') return null;
  const { id, firstName, lastName } = value as Record<string, unknown>;
  return typeof id === 'string' && id && typeof firstName === 'string' && typeof lastName === 'string'
    ? { id, firstName, lastName }
    : null;
}

/**
 * `fetch` que relanza su rechazo como `NetworkError` (revisión D-2), salvo
 * `AbortError`/`TimeoutError`, que son de quien llama (cancelación o límite de
 * tiempo) y pasan tal cual.
 */
async function fetchOrNetworkError(url: string, init: RequestInit): Promise<Response> {
  try {
    const res = await fetch(url, init);
    // DX-405: la API contestó, hay red (cierra el «Sin conexión» por caída de internet).
    reportNetworkSuccess();
    return res;
  } catch (err) {
    const name = err instanceof Error || err instanceof DOMException ? err.name : null;
    if (name === 'AbortError' || name === 'TimeoutError') throw err;
    // DX-405: wifi sin internet — la agenda pasa a su copia sin conexión.
    reportNetworkFailure();
    throw new NetworkError(err);
  }
}

async function doFetch(
  path: string,
  opts: ApiOptions,
  allowRefresh = true,
  allowLocationReset = true,
): Promise<Response> {
  // A FormData body (e.g. avatar upload) must NOT be JSON-serialized and must
  // NOT carry a `Content-Type: application/json` header — the browser sets
  // the correct `multipart/form-data; boundary=...` header itself when the
  // fetch `body` is a FormData instance.
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const { headers, sentLocationId } = buildRequestHeaders({
    token: opts.token,
    json: !isForm,
    extra: opts.headers,
  });
  const res = await fetchOrNetworkError(`${apiBaseUrl()}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body:
      opts.body === undefined
        ? undefined
        : isForm
          ? (opts.body as FormData)
          : JSON.stringify(opts.body),
    cache: 'no-store',
    // Mismo origen (`/api/v1` del host de la clínica): así viaja la cookie de
    // sesión, que la API acota a `/api/v1/auth`.
    credentials: 'same-origin',
  });
  // Expired access token → transparently refresh once and replay the request
  // with the new token. Skipped for the auth endpoints themselves (a 401 from
  // /login is "wrong password", not "expired session") and when a prior call
  // in this chain already refreshed (`allowRefresh: false`) so we retry at
  // most once. Tampoco en los públicos (`/public/*`, sin sesión): el 401 de
  // aceptar una invitación es «contraseña incorrecta» (DX-029).
  if (
    res.status === 401 &&
    allowRefresh &&
    !path.startsWith('/auth/') &&
    !path.startsWith('/public/')
  ) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return doFetch(path, { ...opts, token: newToken }, false);
    }
  }
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* sin cuerpo JSON */
    }
    const error = apiErrorFromBody(res.status, body, res.headers?.get('Retry-After') ?? null);
    // Sede huérfana → autocuración. La sede elegida vive en localStorage y
    // sobrevive a la sede real: si se borra, se desactiva, o se reseedea la base
    // y cambian los ids, ese id se sigue mandando en CADA petición y el backend
    // las rechaza TODAS con este 400. Sin esto la app queda inservible hasta que
    // alguien limpia localStorage a mano, sin nada en pantalla que lo explique.
    //
    // `LocationSwitcher` ya reconcilia contra la lista real, pero solo mientras
    // está montado; aquí pasan todas las peticiones, así que cubre también las
    // pantallas que piden datos sin él. Se suelta la sede y se reintenta UNA
    // vez (`allowLocationReset: false`), ya sin la cabecera: eso devuelve la
    // vista consolidada, que es el comportamiento por defecto y siempre vale.
    //
    // Lo mismo con una sede que existe pero ya no es del miembro (DX-089, 403
    // LOCATION_NOT_ALLOWED): sin cabecera, la API responde sobre sus sedes
    // permitidas, que siempre vale. Ver `isStaleLocationError`.
    if (allowLocationReset && isStaleLocationError(error, sentLocationId, opts.token)) {
      setActiveLocationId(null);
      // SEC-014: la sede desactivada se suelta (las pantallas montadas
      // recargan con `onLocationChange`), pero la ESCRITURA no se repite sin
      // cabecera: caería en otra sede sin que nadie la eligiera. Se devuelve
      // el error («Esta sede está desactivada… Elige una sede activa»).
      if (isInactiveLocationError(error, sentLocationId)) throw error;
      return doFetch(path, opts, allowRefresh, false);
    }
    throw error;
  }
  return res;
}

export async function apiFetch<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await doFetch(path, opts);
  return (await res.json()) as T;
}

/**
 * Como `apiFetch`, pero devuelve el cuerpo como TEXTO: para las descargas que
 * no son JSON (el CSV de la cartera, DX-145). Mismos refresh, cabeceras y
 * errores (`ApiError` con el mensaje en español de la API).
 */
export async function apiFetchText(path: string, opts: ApiOptions = {}): Promise<string> {
  const res = await doFetch(path, opts);
  return res.text();
}

/**
 * El nombre de fichero de una cabecera `Content-Disposition`: `filename*`
 * (UTF-8, RFC 5987) si viene y se puede leer; si no, `filename`. `null` si no
 * hay ninguno.
 */
export function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim());
    } catch {
      return null;
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header);
  return plain ? plain[1] : null;
}

export interface ApiBlob {
  blob: Blob;
  /** El que propone la API en `Content-Disposition`, o `null`. */
  fileName: string | null;
}

/**
 * Como `apiFetch`, pero devuelve el cuerpo como `Blob` y el nombre del
 * fichero: para las descargas binarias (el PDF de la agenda de contingencia,
 * DX-339). Mismos refresh, cabeceras y errores (`ApiError` en español).
 */
export async function apiFetchBlob(path: string, opts: ApiOptions = {}): Promise<ApiBlob> {
  const res = await doFetch(path, opts);
  return {
    blob: await res.blob(),
    fileName: fileNameFromDisposition(res.headers?.get('Content-Disposition') ?? null),
  };
}

/**
 * Same as `apiFetch`, but tolerates a `200` response with an EMPTY body
 * (content-length 0) by returning `null` instead of throwing — `res.json()`
 * throws on an empty string, which is exactly what
 * `GET /patients/:id/medical-history` returns when the patient has no
 * anamnesis yet (a normal state, not an error; see `MedicalHistoryController`
 * on the backend, which deliberately never 404s for "no history"). Do NOT
 * use `apiFetch` for that endpoint.
 */
export async function apiFetchOrNull<T>(path: string, opts: ApiOptions = {}): Promise<T | null> {
  const res = await doFetch(path, opts);
  const text = await res.text();
  if (!text) return null;
  return JSON.parse(text) as T;
}
