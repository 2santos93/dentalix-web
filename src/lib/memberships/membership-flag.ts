import type { components } from '@/lib/api/schema';

// DX-206: la marca «Socio» de la cita, de «En clínica» y de la ficha. Fichero
// aparte y ligero: la agenda lo carga sin el resto de los planes.
export type MembershipFlag = components['schemas']['MembershipFlagDto'];

/** «Socio · al día» o «Socio · en mora»; `null` si no es socio. */
export function membershipChipText(flag: MembershipFlag | null | undefined): string | null {
  if (!flag) return null;
  return flag.status === 'PAST_DUE' ? 'Socio · en mora' : 'Socio · al día';
}
