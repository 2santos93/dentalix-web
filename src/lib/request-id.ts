/**
 * Request id de la web (DX-087): el mismo que usa la API (DX-023, cabecera
 * `X-Request-Id`). `proxy.ts` lo fija en cada página y en cada llamada
 * `/api/v1` reescrita hacia la API, y el servidor de Next lo reenvía en sus
 * propias llamadas a la API (marca del host, subida de la importación). Así
 * un error de la web y el de la API comparten id.
 */
export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Lo que la API acepta del cliente (`isValidRequestId` de DX-023): 8–128
 * caracteres sin espacios, comillas ni saltos de línea. Uno que no cumpla lo
 * cambiaría la API por otro y se perdería el cruce.
 */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

export function isValidRequestId(value: string | null | undefined): value is string {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value);
}

/** El id que trae la petición (balanceador) si es válido; si no, un UUID nuevo. */
export function resolveRequestId(incoming: string | null | undefined): string {
  return isValidRequestId(incoming) ? incoming : crypto.randomUUID();
}
