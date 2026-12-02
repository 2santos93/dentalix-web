/**
 * Puente sin dependencias entre los `error.tsx` y el servicio de errores del
 * navegador (DX-087): el SDK vive en un chunk aparte que solo se carga con
 * DSN, así que los error boundaries no lo importan; le pasan el error a este
 * «sumidero», que no hace nada hasta que `browser.ts` se registra.
 */
type Sink = (error: unknown) => void;

let sink: Sink | null = null;

export function setBrowserErrorSink(next: Sink | null): void {
  sink = next;
}

/** Manda el error al servicio si está encendido; si no, nada. */
export function sendToErrorService(error: unknown): void {
  try {
    sink?.(error);
  } catch {
    // Informar de un error nunca debe romper la página de error.
  }
}
