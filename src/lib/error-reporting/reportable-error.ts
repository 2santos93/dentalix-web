/**
 * Copia de un error apta para el servicio de errores (DX-087, revisión de
 * seguridad): mismo nombre, SIN mensaje, y un stack que quita la cabecera
 * entera («Nombre: mensaje», con todas sus líneas, aunque alguna empiece por
 * «at») y solo deja las líneas con forma de marco real (V8: `at … (fichero:
 * línea:columna)`; Firefox y Safari: `función@fichero:línea:columna`). La
 * cadena `cause` va igual, hasta 5 niveles. El `digest` de Next se conserva:
 * es un hash que cruza con el log del servidor.
 */
const V8_FRAME = /^\s+at (?:.+ \()?(?:.+:\d+:\d+|native|<anonymous>)\)?$/;
const GECKO_FRAME = /^[^\s@]*@.+:\d+:\d+$/;

export function reportableStack(error: Error): string {
  let lines = (error.stack ?? '').split('\n');
  // Se lee el mensaje solo para QUITARLO del stack; nunca se muestra ni se envía.
  // eslint-disable-next-line no-restricted-syntax
  const header = (error.message ? `${error.name}: ${error.message}` : error.name).split('\n');
  if (header.every((line, i) => lines[i] === line)) lines = lines.slice(header.length);
  return [error.name, ...lines.filter((line) => V8_FRAME.test(line) || GECKO_FRAME.test(line))].join('\n');
}

export function reportableError(error: unknown, depth = 0): Error & { digest?: string } {
  const copy: Error & { digest?: string } = new Error('');
  if (!(error instanceof Error)) {
    copy.name = 'NonError';
    copy.stack = copy.name;
    return copy;
  }
  copy.name = error.name;
  copy.stack = reportableStack(error);
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest === 'string' && /^[A-Za-z0-9]{1,64}$/.test(digest)) copy.digest = digest;
  if (error.cause !== undefined && depth < 5) copy.cause = reportableError(error.cause, depth + 1);
  return copy;
}
