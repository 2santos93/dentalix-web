import { sendToErrorService } from '@/lib/error-reporting/browser-sink';

/**
 * Registro de los errores que capturan los `error.tsx` (DX-061, FE-026).
 *
 * En producción el mensaje y el stack pueden llevar datos del paciente (p. ej.
 * el valor que rompió un `Intl.NumberFormat`), así que solo se registran `name`
 * y `digest` (el `digest` permite cruzarlo con los logs del servidor). En
 * desarrollo se registra el error completo para depurar.
 *
 * DX-087: además va al servicio de errores si está encendido (con
 * `SENTRY_DSN`), como copia sin mensaje y por el scrubber; si no, nada.
 */
export function reportBoundaryError(error: Error & { digest?: string }): void {
  sendToErrorService(error);
  if (process.env.NODE_ENV === 'production') {
    console.error('Error de render', { name: error.name, digest: error.digest });
    return;
  }
  console.error(error);
}
