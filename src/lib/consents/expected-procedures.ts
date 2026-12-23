/** Cuántos procedimientos nombra el aviso antes de «y N más». */
const NAMED = 3;

/**
 * DX-421-bis: el aviso, que no bloquea, cuando el plan elegido no trae ninguno
 * de los procedimientos que espera la plantilla. Lo decide la API
 * (`mismatchedTemplateIds` del plan); aquí solo el texto, igual en la firma en
 * la clínica y a distancia.
 */
export function expectedProceduresWarning(names: readonly string[]): string {
  const more = names.length - NAMED;
  const list =
    more > 0
      ? `${names.slice(0, NAMED).join(', ')} y ${more} más`
      : names.length > 1
        ? `${names.slice(0, -1).join(', ')} o ${names[names.length - 1]}`
        : names[0];
  return `Este consentimiento es para ${list}, y el plan elegido no lo incluye. Comprueba que sea el plan correcto.`;
}
