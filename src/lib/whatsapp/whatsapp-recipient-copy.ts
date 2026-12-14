/**
 * DX-126-ter / DX-565-quater: cómo se dice en pantalla que un wa.me va al
 * responsable de avisos del paciente (la regla de destinatario la aplica la
 * API). Lo comparten «Contestar por WhatsApp» y la confirmación de la cita.
 */

/** «María, quien recibe los avisos del paciente» o, sin nombre, «quien recibe…». */
export function noticesHolder(name: string | null | undefined): string {
  return name ? `${name}, quien recibe los avisos del paciente` : 'quien recibe los avisos del paciente';
}

/** El responsable de avisos no tiene un móvil válido: no hay wa.me y dónde se arregla. */
export function responsibleWithoutMobile(name: string | null | undefined): string {
  const who = name ? `${noticesHolder(name)},` : 'Quien recibe los avisos del paciente';
  return `${who} no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables.`;
}
